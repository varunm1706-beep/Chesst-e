"""Build the versioned SQLite bank from small open datasets and a local UCI engine."""
import argparse
from collections import Counter, defaultdict
from contextlib import closing, contextmanager
import csv
from hashlib import file_digest, sha256
from io import TextIOWrapper
from itertools import islice, zip_longest
import json
from pathlib import Path
import random
import re
import sqlite3
from tempfile import NamedTemporaryFile

import chess
import chess.pgn
import chess.syzygy
import zstandard

from server.config import DATA, MODE_IDS, ROOT, SCORING
from .classification import classify
from .engine import Analysis
from .openings import build_openings, read_openings


def dump(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


@contextmanager
def open_text(path):
    with path.open("rb") as raw:
        if path.suffix == ".zst":
            with zstandard.ZstdDecompressor().stream_reader(raw) as reader:
                with TextIOWrapper(reader, encoding="utf-8-sig", errors="replace") as text:
                    yield text
        else:
            with TextIOWrapper(raw, encoding="utf-8-sig", errors="replace") as text:
                yield text


class RatedGameBuilder(chess.pgn.GameBuilder):
    def begin_game(self):
        self.body_result = None
        super().begin_game()

    def visit_result(self, result):
        self.body_result = result
        super().visit_result(result)

    def result(self):
        game = super().result()
        game.body_result = self.body_result
        return game


def load_games(paths, limit):
    games = {}
    for path in paths:
        with open_text(path) as stream:
            for _ in range(limit):
                game = chess.pgn.read_game(stream, Visitor=RatedGameBuilder)
                if game is None:
                    break
                h = game.headers
                site = h.get("Site", "")
                if (
                    game.errors or h.get("Result") not in ("1-0", "0-1")
                    or game.body_result != h.get("Result") or h.get("Termination") != "Normal" or "rated" not in h.get("Event", "").lower()
                    or "unrated" in h.get("Event", "").lower()
                    or not re.fullmatch(r"https?://lichess\.org/[A-Za-z0-9]{8}", site)
                    or not re.fullmatch(r"[1-9]\d*\+\d+", h.get("TimeControl", ""))
                    or not all(h.get(f"{side}Elo", "").isdigit() for side in ("White", "Black"))
                    or game.board().fen() != chess.STARTING_FEN
                ):
                    continue
                moves = list(game.mainline_moves())
                final = game.end().board()
                if not 16 <= len(moves) <= 78 or (final.is_game_over() and not final.is_checkmate()):
                    continue
                winner = "White" if h["Result"] == "1-0" else "Black"
                if final.is_checkmate() and winner != ("Black" if final.turn else "White"):
                    continue
                rating = int(h[f"{winner}Elo"])
                if not SCORING["range"]["elo"][0] <= rating <= SCORING["range"]["elo"][1]:
                    continue
                games[site] = (game, moves, winner, rating, final.is_checkmate())
    return list(games.values())


def build_elo(games, limit, seed):
    rng = random.Random(seed)
    bands = defaultdict(list)
    for item in games:
        bands[item[3] // 175].append(item)
    for group in bands.values():
        rng.shuffle(group)
    ratings = tuple(bands[key] for key in sorted(bands))
    taken = 0
    for row in zip_longest(*ratings):
        for entry in row:
            if entry is None:
                continue
            game, moves, winner, rating, mate = entry
            h = game.headers
            yield (h["Site"], {
                "fen": chess.STARTING_FEN, "moves": [move.uci() for move in moves],
                "winner": winner, "timeControl": h["TimeControl"],
            }, {
                "value": rating, "answer": rating,
                "whiteRating": int(h["WhiteElo"]), "blackRating": int(h["BlackElo"]),
                "whitePlayer": h["White"], "blackPlayer": h["Black"],
                "outcome": f"{winner} won by {'checkmate' if mate else 'resignation'}.",
                "source": {"name": "Lichess rated game", "url": h["Site"]},
                "explanation": "Ratings are the players’ Lichess ratings at the time of this game.",
            })
            taken += 1
            if taken == limit:
                return


def signed_eval(line, board):
    return line.white_eval(board.turn)


def real_positions(games, seed):
    rng = random.Random(seed)
    games = games.copy()
    rng.shuffle(games)
    for game, moves, *_ in games:
        # One middlegame per source before drawing from its neighbours.
        ply = rng.randint(14, min(len(moves) - 2, 54))
        board = game.board()
        for move in moves[:ply]:
            board.push(move)
        if board.is_valid() and not board.is_game_over(claim_draw=True):
            yield board, moves[ply], {"name": "Lichess rated game", "url": game.headers["Site"], "ply": ply}


def build_analysis(games, openings, engine, limit, scan, seed, depth, add):
    opening_moves = defaultdict(set)
    for opening in openings:
        for ply, uci in enumerate(opening.moves):
            opening_moves[opening.moves[:ply]].add(uci)

    # A book clue accepts every continuation listed from the exact opening line.
    ordered = sorted(opening_moves, key=lambda moves: (len(moves), moves))
    rng = random.Random(seed)
    paths = [moves for moves in ordered if 3 <= len(moves) <= 7 and 1 < len(opening_moves[moves]) <= 5]
    rng.shuffle(paths)
    for moves in paths[:min(3, limit // 5)]:
        board = chess.Board()
        for uci in moves:
            board.push_uci(uci)
        valid = sorted(opening_moves[moves])
        best = engine.lines(board, depth)[0]
        known = valid[0]
        after = engine.lines(board, depth, root=known)[0]
        kind = classify(board, after, best, None, valid)
        names = [board.san(chess.Move.from_uci(uci)) for uci in valid]
        public = {"fen": board.fen()}
        secret = {
            "explanation": kind.reason, "before": signed_eval(best, board),
            "after": signed_eval(after, board), "line": [known],
            "source": {"name": "Lichess Chess Openings", "url": "https://github.com/lichess-org/chess-openings"},
        }
        per_move = {
            uci: {"label": "Book", "after": signed_eval(engine.lines(board, depth, root=uci)[0], board)}
            for uci in valid
        }
        add("hunter", board.fen(), {**public, "target": "Book"}, {
            **secret, "value": valid, "answer": ", ".join(names), "moves": per_move,
        })
        add("judge", board.fen(), {**public, "played": known}, {
            **secret, "value": "Book", "answer": "Book", "alternative": [best.pv[0]] if known != best.pv[0] else [],
        })

    eval_bins = Counter()
    judge_classes = Counter({"Book": min(3, limit // 5)})
    for board, played, source in islice(real_positions(games, seed), scan):
        if add.full("evaluation", "hunter", "judge"):
            break
        fen = board.fen()
        lines = engine.lines(board, depth, count=2)
        best, second = lines[0], lines[1] if len(lines) > 1 else None
        if not best.pv:
            continue
        principal = chess.Move.from_uci(best.pv[0])
        best_san = board.san(principal)
        before = signed_eval(best, board)
        if not add.full("evaluation") and best.cp is not None and abs(best.cp) <= 900:
            bucket = min(3, (before["cp"] + 900) // 450)
            # Sample across decisive, moderate and close positions without forcing equal bins.
            if eval_bins[bucket] < max(1, (limit + 1) // 2):
                if add("evaluation", fen, {"fen": fen}, {
                    "value": before["cp"] / 100, "answer": before["cp"] / 100,
                    "before": before, "line": [best.pv[0]], "bestMove": best_san, "source": source,
                    "explanation": f"Stockfish’s first choice is {best_san}. Positive evaluations favour White.",
                }):
                    eval_bins[bucket] += 1

        if add.full("hunter", "judge"):
            continue
        candidates = [(best, classify(board, best, best, second))]
        if not add.full("judge") and played != principal:
            actual = engine.lines(board, depth, root=played.uci())[0]
            candidates.append((actual, classify(board, actual, best, second)))
        if not any(label for _, label in candidates):
            continue
        shallow = engine.lines(board, depth - 2, count=2)
        early = shallow[0]
        runner = shallow[1] if len(shallow) > 1 else None
        if early.pv[0] != best.pv[0]:
            continue
        for candidate, label in candidates:
            if not label:
                continue
            uci = candidate.pv[0]
            sampled = early if candidate == best else engine.lines(board, depth - 2, root=uci)[0]
            agreement = classify(board, sampled, early, runner)
            if not agreement or agreement.label != label.label:
                continue
            after = signed_eval(candidate, board)
            context = {
                "explanation": label.reason, "before": before, "after": after, "source": source,
                "bestMove": best_san,
            }
            if candidate == best and not add.full("hunter"):
                add("hunter", fen, {"fen": fen, "target": label.label}, {
                    **context, "value": [uci], "answer": best_san, "line": best.pv[:3],
                })
            if not add.full("judge") and judge_classes[label.label] < max(1, limit // 3):
                if add("judge", fen, {"fen": fen, "played": uci}, {
                    **context, "value": label.label, "answer": label.label,
                    "line": [uci], "alternative": best.pv[:3] if candidate != best else [],
                }):
                    judge_classes[label.label] += 1


def load_mates(path, scan, seed, per_distance):
    buckets = defaultdict(list)
    if path is None:
        return buckets
    rng = random.Random(seed)
    with open_text(path) as stream:
        for row in islice(csv.DictReader(stream), scan):
            match = re.search(r"\bmateIn([1-7])\b", row.get("Themes") or "")
            if not match:
                continue
            moves = (row.get("Moves") or "").split()
            count = len(moves) // 2
            if len(moves) % 2 or not 1 <= count <= 7 or int(match[1]) not in (count, min(5, count)):
                continue
            try:
                board = chess.Board(row["FEN"])
                if not board.is_valid():
                    continue
                board.push_uci(moves[0])
                final = board.copy()
                for move in moves[1:]:
                    final.push_uci(move)
                if not final.is_checkmate():
                    continue
            except (ValueError, TypeError):
                continue
            position = row.get("GameUrl") or ""
            if not re.fullmatch(r"https?://lichess\.org/(?:game/)?[A-Za-z0-9]{8}(?:/(?:white|black))?(?:#\d+)?", position):
                continue
            buckets[count].append((rng.random(), board, {
                "name": "Lichess puzzle", "url": f"https://lichess.org/training/{row['PuzzleId']}",
                "game": position,
            }))
    return {count: sorted(items, key=lambda item: item[0])[:per_distance] for count, items in buckets.items()}


def endgame_candidates(seed, count=600):
    """Legal simple endgames for distance gaps in the sampled puzzle export."""
    rng = random.Random(seed)
    for _ in range(count):
        white_king, black_king, major = rng.sample(list(chess.SQUARES), 3)
        board = chess.Board(None)
        board.turn = rng.choice((chess.WHITE, chess.BLACK))
        board.set_piece_at(white_king, chess.Piece(chess.KING, chess.WHITE))
        board.set_piece_at(black_king, chess.Piece(chess.KING, chess.BLACK))
        board.set_piece_at(major, chess.Piece(rng.choice((chess.QUEEN, chess.ROOK)), board.turn))
        if board.is_valid() and not board.is_game_over():
            yield board


def verified_mate(board, engine, depth, expected=None, tablebase=None):
    line = engine.lines(board, depth)[0]
    if line.mate is None or not 1 <= line.mate <= 7 or (expected and line.mate != expected):
        return None
    confirmed = engine.lines(board, depth + 2)[0]
    if confirmed.mate != line.mate or len(confirmed.pv) != 2 * line.mate - 1:
        return None
    final = board.copy()
    for uci in confirmed.pv:
        final.push_uci(uci)
    if not final.is_checkmate():
        return None
    if tablebase and len(board.piece_map()) <= 7:
        try:
            if tablebase.probe_wdl(board) != 2:
                return None
        except KeyError:
            pass  # The supplied local tablebase may not cover this material.
    return confirmed


def build_mates(path, engine, limit, scan, seed, depth, syzygy, add):
    buckets = load_mates(path, scan, seed, 50)
    used = Counter()
    tablebase = chess.syzygy.open_tablebase(syzygy) if syzygy else None

    def save(board, line, source):
        if add("mate", board.board_fen() + str(board.turn), {
            "fen": board.fen(), "matingSide": "White" if board.turn else "Black",
        }, {
            "value": line.mate, "answer": line.mate, "line": line.pv, "source": source,
            "explanation": "The line shows a shortest forced mate against Stockfish’s strongest defence.",
        }):
            used[line.mate] += 1

    try:
        reserve = min(limit, 7)
        for distance in range(7, 0, -1):
            if sum(used.values()) >= reserve:
                break
            for _, board, source in buckets.get(distance, []):
                line = verified_mate(board, engine, depth, distance, tablebase)
                if line:
                    save(board, line, source)
                    break
        for board in endgame_candidates(seed):
            if len(used) >= reserve or add.full("mate"):
                break
            line = verified_mate(board, engine, depth, tablebase=tablebase)
            if line and not used[line.mate]:
                save(board, line, {"name": "Constructed KQK/KRK endgame", "url": None})
        if tablebase and limit >= 12:
            seen_material = set()
            for board in endgame_candidates(seed + 2, 100):
                material = "KQvK" if board.queens else "KRvK"
                if material in seen_material or tablebase.get_wdl(board) != 2:
                    continue
                line = verified_mate(board, engine, depth, tablebase=tablebase)
                if line and line.mate >= 3:
                    save(board, line, {
                        "name": "Constructed KQK/KRK endgame", "url": None,
                        "tablebase": material,
                    })
                    seen_material.add(material)
                if len(seen_material) == 2:
                    break
        for row in zip_longest(*(buckets.get(distance, []) for distance in range(1, 8))):
            for candidate in row:
                if candidate is None or add.full("mate"):
                    continue
                _, board, source = candidate
                line = verified_mate(board, engine, depth, tablebase=tablebase)
                if line:
                    save(board, line, source)
            if add.full("mate"):
                break
        if not add.full("mate"):
            for board in endgame_candidates(seed + 1, 1600):
                if add.full("mate"):
                    break
                line = verified_mate(board, engine, depth, tablebase=tablebase)
                if line:
                    save(board, line, {"name": "Constructed KQK/KRK endgame", "url": None})
    finally:
        if tablebase:
            tablebase.close()
    print("Mate distances:", dict(sorted(used.items())), flush=True)


class Questions:
    def __init__(self, limit):
        self.limit = limit
        self.rows = {}
        self.counts = Counter()

    def full(self, *modes):
        return all(self.counts[mode] >= self.limit for mode in modes)

    def __call__(self, mode, key, public, answer):
        identifier = f"{mode}-{sha256(key.encode()).hexdigest()[:12]}"
        if identifier in self.rows or self.full(mode):
            return False
        board = chess.Board(public["fen"])
        if not board.is_valid():
            raise ValueError(f"Invalid board for {identifier}")
        self.rows[identifier] = (mode, {**public, "id": identifier, "mode": mode}, answer)
        self.counts[mode] += 1
        return True

    def write(self, output, metadata):
        entries = [(key, mode, dump(public), dump(answer))
                   for key, (mode, public, answer) in sorted(self.rows.items())]
        metadata["version"] = "v01-" + sha256(dump([entries, SCORING]).encode()).hexdigest()[:12]
        output.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=output.parent, prefix=f"{output.stem}-", suffix=".tmp", delete=False) as draft:
            temp = Path(draft.name)
        try:
            with closing(sqlite3.connect(temp)) as db, db:
                db.executescript("""
                    CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT);
                    CREATE TABLE questions (
                        id TEXT PRIMARY KEY, mode TEXT NOT NULL, public TEXT NOT NULL, answer TEXT NOT NULL
                    );
                    CREATE INDEX questions_mode ON questions(mode, id);
                """)
                db.executemany("INSERT INTO questions VALUES (?, ?, ?, ?)", entries)
                db.executemany("INSERT INTO metadata VALUES (?, ?)", sorted(metadata.items()))
            temp.replace(output)
        finally:
            temp.unlink(missing_ok=True)
        return metadata["version"]


def fingerprint(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def main():
    cache = ROOT / ".cache"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stockfish", required=True, type=Path)
    parser.add_argument("--games", required=True, type=Path, nargs="+")
    parser.add_argument("--puzzles", type=Path)
    parser.add_argument("--openings", type=Path, nargs="+", default=[cache / f"{letter}.tsv" for letter in "abcde"])
    parser.add_argument("--output", type=Path, default=DATA / "questions.sqlite3")
    parser.add_argument("--analysis-cache", type=Path, default=cache / "analysis.sqlite3")
    parser.add_argument("--syzygy", type=Path)
    parser.add_argument("--limit", type=int, default=24)
    parser.add_argument("--scan-games", type=int, default=6000)
    parser.add_argument("--scan-positions", type=int, default=420)
    parser.add_argument("--scan-puzzles", type=int, default=35000)
    parser.add_argument("--depth", type=int, default=16)
    parser.add_argument("--mate-depth", type=int, default=19)
    parser.add_argument("--seed", type=int, default=241)
    args = parser.parse_args()
    if min(args.limit, args.scan_games, args.scan_positions) < 1 or args.depth < 8:
        parser.error("Use positive limits and a search depth of at least 8.")
    games = load_games(args.games, args.scan_games)
    openings = list(read_openings(args.openings))
    print(f"Eligible rated games: {len(games)}. Indexed opening lines: {len(openings)}.", flush=True)
    if not games:
        parser.error("No eligible rated games in the input sample.")
    questions = Questions(args.limit)
    for row in build_elo(games, args.limit, args.seed):
        questions("elo", *row)
    for row in build_openings(openings, args.limit, args.seed):
        questions("opening", *row)
    print("Opening and Elo:", dict(questions.counts), flush=True)
    args.analysis_cache.parent.mkdir(parents=True, exist_ok=True)
    with Analysis(args.stockfish, args.analysis_cache) as engine:
        build_analysis(games, openings, engine, args.limit, args.scan_positions, args.seed, args.depth, questions)
        print("Analysis modes:", dict(questions.counts), flush=True)
        build_mates(args.puzzles, engine, args.limit, args.scan_puzzles, args.seed, args.mate_depth, args.syzygy, questions)
        tablebases = sorted(args.syzygy.glob("*.rtbw")) if args.syzygy else []
        metadata = {
            "tablebases": dump({path.name: fingerprint(path) for path in tablebases}),
            "engine": engine.name, "engineSha256": engine.fingerprint,
            "settings": dump({**engine.settings, "depth": args.depth, "mateDepth": args.mate_depth,
                              "mateConfirmationDepth": args.mate_depth + 2, "seed": args.seed}),
            "inputs": dump({path.name: fingerprint(path)
                            for path in [*args.games, *args.openings, *([args.puzzles] if args.puzzles else [])]}),
        }
    if any(not questions.counts[mode] for mode in MODE_IDS):
        parser.error(f"At least one mode is empty: {dict(questions.counts)}. No bank was written.")
    version = questions.write(args.output, metadata)
    print(f"{version}: " + ", ".join(f"{mode}={questions.counts[mode]}" for mode in MODE_IDS), flush=True)


if __name__ == "__main__":
    main()

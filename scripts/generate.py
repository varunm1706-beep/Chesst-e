"""Bounded processing of genuine Lichess games, puzzles and opening lines."""
import argparse
from contextlib import contextmanager
import csv
from hashlib import sha256
from io import TextIOWrapper
from itertools import islice
import json
import os
from pathlib import Path
import random
import re
import time

import chess
import chess.pgn
import zstandard

from server.config import ROOT, MODE_IDS, SCORING, TARGETS
from server.database import migrate, transaction
from .classification import classify, review_label, win_chance
from .engine import Analysis
from .mates import verified
from .openings import ALIASES, Book, position, read_openings


CACHE = ROOT / ".cache"
DEPTH = 16


def analysis():
    binary = os.getenv("CHESSTLE_STOCKFISH") or CACHE / "stockfish/stockfish/stockfish-windows-x86-64-avx2.exe"
    if not binary or not Path(binary).is_file():
        raise ValueError("Set CHESSTLE_STOCKFISH to the local Stockfish executable.")
    CACHE.mkdir(exist_ok=True)
    return Analysis(Path(binary), CACHE / "arcade-analysis.sqlite3")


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


def load_games(paths, limit, offset=0, deadline=None):
    for path in paths:
        with open_text(path) as stream:
            for index in range(limit+offset):
                if deadline and time.monotonic()>=deadline:
                    return
                game = chess.pgn.read_game(stream, Visitor=RatedGameBuilder)
                if game is None:
                    break
                if index < offset:
                    continue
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
                if any(not m for m in moves) or not 16 <= len(moves) <= 600 or (final.is_game_over() and not final.is_checkmate()):
                    continue
                winner = "White" if h["Result"] == "1-0" else "Black"
                if final.is_checkmate() and winner != ("Black" if final.turn else "White"):
                    continue
                rating = int(h[f"{winner}Elo"])
                if not SCORING["range"]["elo"][0] <= rating <= SCORING["range"]["elo"][1]:
                    continue
                if game.headers.get("Variant", "Standard") == "Standard":
                    yield game, [m.uci() for m in moves], winner, final.is_checkmate()



def label(board, lines, played, book):
    return classify(board, played, lines[0], lines[1] if len(lines) > 1 else None,
                    book.next.get(position(board), ()))


def rated(game, moves, winner, book, engine, side):
    if len(moves) < 35:
        return
    side = side or winner
    white, black = (int(game.headers[c + "Elo"]) for c in ("White", "Black"))
    value = white if side == "White" else black
    if not 600 <= value <= 3000:
        return
    board = game.board()
    for uci in moves[:-60]:
        board.push_uci(uci)
    public = dict(fen=board.fen(), moves=moves[-60:], winner=winner,
                  targetSide=side, timeControl=game.headers["TimeControl"])
    ratings = []
    for uci in public["moves"]:
        lines = engine.lines(board, DEPTH - 2, count=3)
        played = next((line for line in lines if line.pv[0] == uci), None)
        if not played:
            played = engine.lines(board, DEPTH - 2, root=uci)[0]
        kind = label(board, lines, played, book)
        if kind and kind.label in ("Brilliant", "Great", "Blunder"):
            deeper = engine.lines(board, DEPTH, count=3)
            candidate = engine.lines(board, DEPTH, root=uci)[0]
            confirmed = label(board, deeper, candidate, book)
            if confirmed != kind:
                kind = None
        ratings.append(review_label(kind, played, lines[0]))
        board.push_uci(uci)
    if not board.is_checkmate():
        return
    return public, dict(value=value, answer=value, whiteRating=white, blackRating=black,
                        ratings=ratings, explanation=f"{winner} won by checkmate. Ratings are from the original rated game."), dict(
        rating=value, side=side, winner=winner, quality=ratings.count("Best"), errors=ratings.count("Blunder"),
        spread=abs(white-black), length=len(ratings))


def phase(board):
    return "endgame" if sum(len(board.pieces(t,c)) * v for c in chess.COLORS
                            for t,v in ((2,3),(3,3),(4,5),(5,9))) <= 20 else "middlegame"


def eligible(board):
    return board.fullmove_number >= 20 and not board.is_check() and all(
        len(board.pieces(chess.KNIGHT,c)) + len(board.pieces(chess.BISHOP,c)) <= 2 for c in chess.COLORS)


def evaluate(board, engine):
    if not eligible(board):
        return
    early = engine.lines(board, DEPTH - 2)[0]
    lines = engine.lines(board, DEPTH, count=3)
    best = lines[0]
    if any(l.mate is not None or l.cp is None or abs(l.cp) >= 995 for l in (early, best)):
        return
    before = best.white_eval(board.turn)
    value = before["cp"] / 100
    san = board.san(chess.Move.from_uci(best.pv[0]))
    return dict(fen=board.fen()), dict(value=value, answer=value, before=before, line=best.pv[:6],
        explanation=f"Stockfish prefers {san} in this {phase(board)}. Positive scores favour White."), dict(
        tenths=round(value*10), volatility=abs(early.cp-best.cp), pv=[l.pv for l in lines])


def tactical(board, mode, engine, book, wanted, theme_filter=None):
    count = board.legal_moves.count()
    if count < 2:
        return
    # Score every legal root in Hunter. Judge can use the same evidence for all target types.
    low, high = (engine.lines(board, depth, count=count) for depth in (DEPTH-2, DEPTH))
    if len(low) != count or len(high) != count or low[0].pv[0] != high[0].pv[0]:
        return
    lookup = {l.pv[0]: l for l in low}
    best = high[0]
    reviews = {}
    stable = {}
    for line in high:
        uci = line.pv[0]
        earlier = lookup[uci]
        first = label(board, low, earlier, book)
        last = label(board, high, line, book)
        loss = win_chance(best) - win_chance(line)
        confident = bool(first and first == last and abs(win_chance(earlier)-win_chance(line)) < .07
                         and abs(win_chance(low[0])-win_chance(best)) < .06)
        notation = board.variation_san([chess.Move.from_uci(x) for x in line.pv[:4]])
        reason = last.reason if last else "Close to a classification boundary at this depth."
        if uci != best.pv[0]:
            best_san = board.san(chess.Move.from_uci(best.pv[0]))
            reason += f" Compare {notation} with {best_san}."
        else:
            reason += f" Follow {notation}."
        reviews[uci] = dict(label=review_label(last, line, best), after=line.white_eval(board.turn),
                            line=line.pv[:7], loss=round(loss,4), stable=confident,
                            reason=reason)
        if confident and last.label in TARGETS and len(line.pv) >= 2:
            stable.setdefault(last.label, []).append(uci)
    labels = [wanted] if wanted else list(stable)
    random.shuffle(labels)
    for target in labels:
        valid = stable.get(target)
        if not valid:
            continue
        if mode == "hunter" and (len(valid) > count / 2 or any(
                r["label"] == target and m not in valid for m,r in reviews.items())):
            continue
        def move_theme(uci):
            played = chess.Move.from_uci(uci)
            if target == "Brilliant":
                return "sacrifice"
            if board.gives_check(played):
                return "check"
            return "capture" if board.is_capture(played) else "quiet"

        move = next((uci for uci in valid if not theme_filter or move_theme(uci) == theme_filter), None)
        if not move:
            continue
        chosen = reviews[move]
        theme = move_theme(move)
        public = dict(fen=board.fen())
        secret = dict(before=best.white_eval(board.turn), after=chosen["after"], line=chosen["line"],
                      explanation=chosen["reason"], alternative=best.pv[:7] if best.pv[0] != move else [])
        if mode == "hunter":
            public["target"] = target
            secret.update(value=valid, answer=", ".join(board.san(chess.Move.from_uci(m)) for m in valid), moves=reviews)
        else:
            public["played"] = move
            secret.update(value=target, answer=target)
        return public, secret, dict(label=target, theme=theme, confidence="two-depth agreement",
            loss=chosen["loss"], alternatives=len(valid), multiPV=[dict(pv=l.pv[:7], **l.white_eval(board.turn)) for l in high[:3]],
            shallow=lookup[move].white_eval(board.turn), close=sum(r["loss"] < .08 for r in reviews.values()))


def difficulty(mode, b, m):
    branching = min(1, b.legal_moves.count()/45)
    if mode == "evaluation":
        score = .45*branching + min(.55, m["volatility"]/100)
    elif mode == "elo":
        score = .3*(60-m["length"])/25 + .3*min(1, m["spread"]/500) + .4*min(1, (m["quality"]+m["errors"]*3)/m["length"])
    elif mode == "mate":
        score = .65*(m["mate"]-3)/12 + .25*branching + .1*(1/len(m["solutions"]))
    elif mode == "hunter":
        score = .35*branching + .25*min(1, m["close"]/5) + .4/m["alternatives"]
    elif mode == "judge":
        score = .3*branching + .35*(1-min(1,m["loss"]*2)) + .35*min(1,m["close"]/5)
    else:
        score = .45*(not m["familiar"]) + .25*min(1,m["transpositions"]/3) + .30*min(1,b.ply()/16)
    m["complexity"] = round(score, 3)
    return "easy" if score < .34 else "hard" if score > .64 else "medium"


def practice_level(mode, complexity):
    # Rating games and short, proven mates occupy a narrower complexity range.
    easy, hard = {"elo": (.34, .46), "mate": (.27, .34)}.get(mode, (.34, .64))
    if complexity < easy:
        return "easy"
    return "hard" if complexity > hard else "medium"


def save(mode, candidate, provenance, engine, practice):
    public, secret, meta = candidate
    board = chess.Board(public["fen"])
    if not board.is_valid() or board.is_game_over(claim_draw=True):
        return False
    for line in (public.get("moves", []), secret.get("line", []), secret.get("alternative", [])):
        replay = chess.Board() if mode == "opening" and line is secret.get("line") else board.copy()
        for uci in line:
            if not replay.push_uci(uci):
                raise ValueError("Null moves are not legal.")
    for choice in secret.get("moves",{}).values():
        replay = board.copy()
        for uci in choice["line"]:
            if not replay.push_uci(uci):
                raise ValueError("Invalid continuation.")
    meta.update(provenance)
    meta.setdefault("side", "White" if board.turn else "Black")
    public["mode"] = mode
    public["orientation"] = meta["side"] if mode in ("elo", "mate", "hunter", "judge") else "White"
    meta.update(phase=phase(board), perspective="White", legal=board.legal_moves.count(),
                engine=engine.name if mode != "opening" else None, fingerprint=engine.fingerprint if mode != "opening" else None,
                depth={"opening":None, "mate":DEPTH+2, "elo":DEPTH-2}.get(mode, DEPTH), validated=True)
    if meta.get("proof")=="Gaviota DTM":
        meta.update(engine="Gaviota", depth=None, fingerprint=None)
    meta["difficulty"] = difficulty(mode,board,meta)
    if practice:
        meta["difficulty"] = practice_level(mode, meta["complexity"])
    key = position(board)
    if mode == "elo":
        key = provenance["source"]
    elif mode == "opening":
        key = "opening:" + key
    identifier = sha256(dump([mode,key,meta["side"],meta.get("label"),meta.get("visible"),public.get("played")]).encode()).hexdigest()
    fields = "side phase difficulty tenths rating mate label theme opening variation eco visible".split()
    with transaction(True) as db:
        if db.execute("""SELECT 1 FROM puzzle WHERE practice<>? AND
                        (position=? OR json_extract(evidence,'$.source')=?)""",
                      (practice,key,provenance["source"])).fetchone():
            return False
        return bool(db.execute("INSERT OR IGNORE INTO puzzle VALUES(" + ",".join("?" for _ in range(22)) + ")",
            (identifier,mode,dump(public),dump(secret),dump(meta),key,*(meta.get(f) for f in fields),
             1,practice,None,0)).rowcount)

def candidates(mode, filters, engine, scan, offset, deadline):
    if mode == "mate":
        # Local DTM tables also permit long mates beyond the reach of a shallow search.
        # Only real positions along rated mainlines enter the pool.
        if os.getenv("CHESSTLE_GAVIOTA"):
            games = Path(os.getenv("CHESSTLE_GAMES", CACHE/"rated-part.pgn.zst"))
            for game, moves, _, _ in load_games([games],scan,offset,deadline):
                if time.monotonic()>=deadline:
                    return
                board = game.board()
                for i,move in enumerate(moves,1):
                    board.push_uci(move)
                    if len(board.piece_map())>5 or board.is_game_over(claim_draw=True):
                        continue
                    side = "White" if board.turn else "Black"
                    if filters.get("side",side)!=side:
                        continue
                    try:
                        proof = verified(board,engine,DEPTH,filters.get("mate"))
                    except TimeoutError:
                        continue
                    if proof:
                        n, solutions, method = proof
                        yield (dict(fen=board.fen(),matingSide=side),
                            dict(value=n,answer=n,line=solutions[0],solutions=solutions,
                                 explanation=f"Even the longest defence ends in mate in {n}."),
                            dict(mate=n,solutions=solutions,proof=method,theme="endgame")), dict(
                            source=game.headers["Site"],history=moves[:i],ply=i)
                        break
        path = Path(os.getenv("CHESSTLE_PUZZLES", CACHE/"puzzles-part.csv.zst"))
        with open_text(path) as stream:
            for row in islice(csv.DictReader(stream), offset, offset+scan):
                if time.monotonic() >= deadline:
                    break
                target = filters.get("mate")
                if target and target <= 4 and f"mateIn{target}" not in row.get("Themes", "").split():
                    continue
                moves = (row.get("Moves") or "").split()
                if not moves or "mate" not in (row.get("Themes") or "").lower() or not row.get("PuzzleId"):
                    continue
                try:
                    board = chess.Board(row["FEN"])
                    if not board.is_valid() or not board.push_uci(moves[0]) or board.is_game_over(claim_draw=True):
                        continue
                except (KeyError, ValueError):
                    continue
                if filters.get("side") and (board.turn != (filters["side"] == "White")):
                    continue
                try:
                    proof = verified(board, engine, DEPTH, filters.get("mate"))
                except TimeoutError:
                    continue
                if proof:
                    n, solutions, method = proof
                    yield (dict(fen=board.fen(), matingSide="White" if board.turn else "Black"),
                        dict(answer=n, value=n, line=solutions[0], solutions=solutions,
                             explanation=f"Best defence delays checkmate to move {n}. Try another first move to compare."),
                        dict(mate=n, solutions=solutions, proof=method,
                             theme=row.get("Themes"))), dict(source=row["PuzzleId"], history=moves[:1], start=row["FEN"])
        return
    book = Book(read_openings(CACHE/f"{letter}.tsv" for letter in "abcde"))
    full_sample = CACHE / "rated-2013-01.pgn.zst"
    path = Path(os.getenv("CHESSTLE_GAMES", full_sample if full_sample.is_file() else CACHE/"rated-part.pgn.zst"))
    games = load_games([path],scan,offset,deadline)
    for game, moves, winner, mate in games:
        if time.monotonic() >= deadline:
            break
        origin = dict(source=game.headers["Site"], pgn=game.accept(chess.pgn.StringExporter(
            headers=False, variations=False, comments=False)), history=moves,
            whiteRating=int(game.headers["WhiteElo"]), blackRating=int(game.headers["BlackElo"]))
        if mode == "elo":
            if not mate:
                continue
            sides = [filters["side"]] if "side" in filters else [winner, "Black" if winner == "White" else "White"]
            if "rating" in filters:
                sides = [side for side in sides if abs(origin[side.lower()+"Rating"] - filters["rating"]) <= filters.get("range",0)]
            if not sides:
                continue
            item = rated(game,moves,winner,book,engine,sides[0])
        elif mode == "opening":
            item = book.scenario(moves,filters.get("visible",3))
        else:
            board = game.board()
            pool = []
            for uci in moves:
                if board.ply() >= 14 and not board.is_game_over(claim_draw=True) and (
                    not filters.get("side") or (board.turn == (filters["side"] == "White"))
                ) and (mode != "evaluation" or eligible(board) and (
                    not filters.get("phase") or filters["phase"] == phase(board)
                )):
                    pool.append(board.ply())
                board.push_uci(uci)
            if not pool:
                continue
            ply = random.choice(pool)
            while board.ply() > ply:
                board.pop()
            origin["ply"] = ply
            item = evaluate(board,engine) if mode == "evaluation" else tactical(board,mode,engine,book,filters.get("label"),filters.get("theme"))
        if item:
            meta = item[2]
            if mode == "opening":
                name = filters.get("opening", "").strip().casefold()
                names = [meta["opening"], *ALIASES.get(meta["opening"], [])]
                if not any(name in option.casefold() for option in names):
                    continue
                if filters.get("variation", "").casefold() not in meta["variation"].casefold():
                    continue
                if filters.get("eco") and filters["eco"].upper() != meta["eco"]:
                    continue
            if mode == "evaluation" and "evaluation" in filters:
                tolerance = 0 if filters.get("exact") else 1
                if abs(meta["tenths"] - round(filters["evaluation"] * 10)) > tolerance:
                    continue
            yield item, origin


def generate(mode, filters, limit=4, scan=400, seconds=65, practice=False, offset=0, enough=None):
    deadline = time.monotonic()+seconds
    saved = 0
    with analysis() as engine:
        engine.deadline = deadline
        try:
            for item, source in candidates(mode, filters, engine, scan, offset, deadline):
                if filters.get("difficulty"):
                    level = difficulty(mode, chess.Board(item[0]["fen"]), item[2])
                    if practice:
                        level = practice_level(mode, item[2]["complexity"])
                    if level != filters["difficulty"]:
                        continue
                if save(mode, item, source, engine, practice):
                    saved += 1
                    if saved >= limit or enough and enough():
                        break
        except TimeoutError:
            pass
    return saved


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=MODE_IDS)
    parser.add_argument("--practice", action="store_true")
    parser.add_argument("--limit", type=int, default=12)
    parser.add_argument("--scan", type=int, default=4000)
    parser.add_argument("--offset", type=int, default=0)
    parser.add_argument("--seconds", type=int, default=900)
    args = parser.parse_args()
    migrate()
    for mode in ([args.mode] if args.mode else MODE_IDS):
        print(mode, generate(mode, {}, args.limit, args.scan, args.seconds, args.practice, args.offset), "new puzzles", flush=True)

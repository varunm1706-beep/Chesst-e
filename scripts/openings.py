"""Generate missing-piece clues from indexed legal opening lines."""
from collections import defaultdict
import csv
from dataclasses import dataclass
from pathlib import Path
import random

import chess

COMMON = (
    "Sicilian Defense", "French Defense", "Caro-Kann Defense", "Scandinavian Defense",
    "Italian Game", "Ruy Lopez", "Scotch Game", "Four Knights Game", "Vienna Game",
    "King's Gambit", "Petrov's Defense", "Philidor Defense", "Pirc Defense",
    "Queen's Gambit Accepted", "Queen's Gambit Declined", "Slav Defense",
    "King's Indian Defense", "Queen's Indian Defense", "Nimzo-Indian Defense",
    "Gruenfeld Defense", "Dutch Defense", "London System", "Catalan Opening",
    "English Opening", "Bird Opening", "Nimzowitsch Defense", "Alekhine Defense",
    "Bishop's Opening", "Réti Opening", "Owen Defense", "Polish Opening",
    "Modern Defense", "Sokolsky Opening", "Benko Gambit", "Budapest Gambit",
    "Trompowsky Attack", "Danish Gambit", "Evans Gambit",
)

ALIASES = {
    "Ruy Lopez": ["Spanish Game", "Spanish Opening"],
    "Petrov's Defense": ["Russian Game", "Petroff Defense"],
    "Scandinavian Defense": ["Center Counter Defense"],
    "Polish Opening": ["Sokolsky Opening", "Orangutan Opening"],
    "Gruenfeld Defense": ["Grünfeld Defense"],
    "Polish Defense": [],
}


@dataclass(frozen=True)
class Opening:
    name: str
    eco: str
    moves: tuple[str, ...]


def read_openings(paths):
    for path in paths:
        with Path(path).open(encoding="utf-8-sig", newline="") as stream:
            for row in csv.DictReader(stream, delimiter="\t"):
                board = chess.Board()
                uci = []
                for token in row["pgn"].split():
                    if token.rstrip(".").isdigit():
                        continue
                    move = board.parse_san(token)
                    uci.append(move.uci())
                    board.push(move)
                yield Opening(row["name"], row["eco"], tuple(uci))


def clue(moves):
    board = chess.Board()
    original = {square: square for square in board.piece_map()}
    for uci in moves:
        move = chess.Move.from_uci(uci)
        origin = original.pop(move.from_square)
        if board.is_en_passant(move):
            taken = move.to_square + (-8 if board.turn else 8)
            original.pop(taken, None)
        if board.is_castling(move):
            rank_start = chess.square_rank(move.from_square) * 8
            edge, destination = (7, 5) if board.is_kingside_castling(move) else (0, 3)
            original[rank_start + destination] = original.pop(rank_start + edge)
        original[move.to_square] = None if move.promotion else origin
        board.push(move)
    return tuple(chess.square_name(square) for square in sorted(chess.Board().piece_map())
                 if original.get(square) != square)


def family(name):
    return name.partition(":")[0]


def build_openings(openings, limit, seed):
    groups = defaultdict(list)
    for opening in openings:
        groups[clue(opening.moves)].append(opening)

    eligible = []
    names = {opening.name for opening in openings}
    for position, matches in groups.items():
        families = {family(opening.name) for opening in matches}
        if len(families) != 1 or len(position) < 2:
            continue
        main = next(iter(families))
        # Use exact names where possible. A variant appears only as a clue for its family.
        representative = min(matches, key=lambda item: (len(item.moves), item.name, item.moves))
        if main in COMMON and len(representative.moves) <= 12:
            identifier = f"{main}:{','.join(position)}"
            eligible.append((main, representative, position, identifier))

    rng = random.Random(seed)
    eligible.sort(key=lambda row: (COMMON.index(row[0]), len(row[1].moves), row[3]))
    chosen = {}
    for row in eligible:
        chosen.setdefault(row[0], row)
    order = list(chosen.values())
    order.extend(row for row in eligible if row != chosen[row[0]])
    for main, opening, position, identifier in order[:limit]:
        distractors = [
            name for name in COMMON
            if name != main and name in names and name not in ALIASES.get(main, [])
        ]
        choices = [main, *rng.sample(distractors, 3)]
        rng.shuffle(choices)
        yield (identifier, {
            "fen": chess.STARTING_FEN, "missing": position,
            "options": [
                {"id": name, "name": name, "aliases": ALIASES.get(name, [])} for name in choices
            ],
        }, {
            "value": [main], "answer": main, "line": opening.moves,
            "source": {"name": "Lichess Chess Openings", "url": "https://github.com/lichess-org/chess-openings",
                       "eco": opening.eco},
            "explanation": f"The replay shows {opening.name} ({opening.eco}) from the Lichess opening index.",
            "aliases": ALIASES.get(main, []),
        })

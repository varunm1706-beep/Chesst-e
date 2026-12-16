"""Match legal positions, including transpositions, against the opening index."""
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



def position(board):
    return " ".join(board.fen().split()[:4])


def family(name):
    main = name.partition(":")[0]
    return next((canonical for canonical, aliases in ALIASES.items() if main in aliases), main)


class Book:
    def __init__(self, entries):
        self.lines = defaultdict(list)
        self.next = defaultdict(set)
        for opening in entries:
            board = chess.Board()
            for move in opening.moves:
                self.next[position(board)].add(move)
                board.push_uci(move)
            self.lines[position(board)].append(opening)

    def scenario(self, moves, visible):
        board = chess.Board()
        last = None
        for i, move in enumerate(moves[:32], 1):
            board.push_uci(move)
            key = position(board)
            if key in self.lines:
                last = (i, board.fen(), self.lines[key])
            elif key in self.next:
                last = None
            elif last and i == last[0] + visible:
                end, fen, matches = last
                families = {family(m.name) for m in matches}
                if len(families) != 1 or end < 3:
                    return
                entry = min(matches, key=lambda m: (list(m.moves) != moves[:end], len(m.name)))
                main = family(entry.name)
                aliases = sorted(set(ALIASES.get(main, []) + [m.name for m in matches]) - {main})
                choices = [main, *random.sample([n for n in COMMON if family(n) != main and family(n) == n], 3)]
                random.shuffle(choices)
                # Every option receives the same alias treatment before the reveal.
                options = [dict(id=n, name=n, aliases=ALIASES.get(n, [])) for n in choices]
                prefix = moves[:end]
                notation = chess.Board().variation_san([chess.Move.from_uci(m) for m in prefix])
                return (
                    dict(fen=fen, moves=moves[end:i], options=options),
                    dict(value=[main, *aliases], answer=main, aliases=aliases,
                         line=moves[:i], bookLength=end, eco=entry.eco, variation=entry.name,
                         explanation=f"{entry.name} ({entry.eco}) reaches the book position via {notation}. "
                                     f"The next {visible} half-moves left the opening index."),
                    dict(opening=main, variation=entry.name, eco=entry.eco, visible=visible,
                         transpositions=len(matches), familiar=main in COMMON[:18])
                )

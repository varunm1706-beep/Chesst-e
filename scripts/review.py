"""Build post-answer annotations without changing puzzle answers or scoring."""
import argparse
import json
from pathlib import Path
import sqlite3

import chess

from server.config import DATA
from .classification import classify, win_chance
from .engine import Analysis, Line


def review(board, engine, moves, reference=None):
    lines = engine.lines(board, 10, count=2)
    best = reference or lines[0]
    second = lines[1] if len(lines) > 1 else None
    for move in moves:
        line = next((item for item in lines if item.pv[0] == move), None)
        if not line:
            line = engine.lines(board, 10, root=move)[0]
        rating = classify(board, line, best, second)
        if rating:
            yield rating.label
        elif move == best.pv[0]:
            yield "Best"
        else:
            # Puzzle selection excludes borderline moves. Use midpoints for review.
            loss = win_chance(best) - win_chance(line)
            yield next(label for limit, label in (
                (.06, "Excellent"), (.1125, "Good"), (.215, "Inaccuracy"),
                (.385, "Mistake"), (2, "Blunder")
            ) if loss < limit)


def build(engine):
    ratings = {}
    with sqlite3.connect(DATA / "questions.sqlite3") as db:
        for public, answer in db.execute("SELECT public, answer FROM questions WHERE mode IN ('hunter','elo') ORDER BY id"):
            q, solution = json.loads(public), json.loads(answer)
            board = chess.Board(q["fen"])
            if q["mode"] == "hunter":
                moves = [m.uci() for m in board.legal_moves if m.uci() not in solution["value"]]
                # The curated engine line determines the answer even when a
                # faster review search prefers a different continuation.
                reference = None
                if q["target"] != "Book":
                    cp = solution["before"]["cp"] * (1 if board.turn else -1)
                    reference = Line(cp, None, solution["line"])
                ratings[q["id"]] = dict(zip(moves, review(board, engine, moves, reference)))
            else:
                labels = []
                for move in q["moves"]:
                    labels.extend(review(board, engine, [move]))
                    board.push_uci(move)
                ratings[q["id"]] = labels
    (DATA / "ratings.json").write_text(json.dumps(ratings, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stockfish", type=Path)
    with Analysis(parser.parse_args().stockfish, ".cache/review.sqlite3") as analysis:
        build(analysis)

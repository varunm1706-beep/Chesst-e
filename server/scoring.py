"""Validate submissions and apply the centrally configured scoring curves."""
import json
import re

import chess

from .config import CLASSES, DATA, SCORING

RATINGS_PATH = DATA / "ratings.json"
RATINGS = json.loads(RATINGS_PATH.read_text(encoding="utf-8")) if RATINGS_PATH.exists() else {}


def interpolate(points, difference):
    for (left, high), (right, low) in zip(points, points[1:]):
        if difference <= right:
            return round(high + (low - high) * (difference - left) / (right - left))
    return points[-1][1]


def grade(question, secret, guess):
    mode = question["mode"]
    expected = secret["value"]
    display_guess = guess
    if mode in SCORING["range"]:
        lowest, highest = SCORING["range"][mode]
        if (
            type(guess) not in (int, float)
            or not lowest <= guess <= highest
            or (mode != "evaluation" and int(guess) != guess)
        ):
            raise ValueError("Enter a valid guess within the displayed range.")
        points = interpolate(SCORING[mode], abs(guess - expected))
        correct = guess == expected
    elif mode == "hunter":
        if not isinstance(guess, str) or not re.fullmatch(r"[a-h][1-8][a-h][1-8][qrbn]?", guess):
            raise ValueError("Choose a legal move on the board.")
        try:
            board = chess.Board(question["fen"])
            move = board.parse_uci(guess)
        except ValueError:
            raise ValueError("That move is illegal in this position.") from None
        display_guess = board.san(move)
        correct = guess in expected
        points = SCORING["maxRound"] if correct else 0
    elif mode == "opening":
        if not isinstance(guess, str) or guess not in [option["id"] for option in question["options"]]:
            raise ValueError("Select an opening from the choices.")
        correct = guess in expected
        points = SCORING["maxRound"] if correct else 0
        display_guess = next(option["name"] for option in question["options"] if guess == option["id"])
    else:
        if not isinstance(guess, str) or guess not in CLASSES:
            raise ValueError("Select a move classification.")
        correct = guess == expected
        points = SCORING["maxRound"] if correct else (
            SCORING["similarPoints"] if guess in SCORING["similar"][expected] else 0
        )
    details = {key: value for key, value in secret.items() if key != "value"}
    if mode == "hunter":
        selected = details.pop("moves", {}).get(guess)
        if selected:
            details["after"] = selected["after"]
            details["playedClass"] = selected["label"]
        elif correct:
            details["playedClass"] = question["target"]
        elif label := RATINGS.get(question.get("id"), {}).get(guess):
            details["playedClass"] = label
    if mode == "elo" and question.get("id") in RATINGS:
        details["ratings"] = RATINGS[question["id"]]
    return {
        "mode": mode,
        "points": points,
        "correct": correct,
        "guess": display_guess,
        **details,
    }

"""Independent Chesstle move labels. Borderline samples are discarded."""
from dataclasses import dataclass
from math import tanh

import chess

MATERIAL = dict(zip((chess.PAWN, chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN), (1, 3, 3, 5, 9)))
BEST_GAP_CP = 38
GREAT_GAP = .23
LOSS_BANDS = (
    ("Excellent", .025, .055),
    ("Good", .065, .105),
    ("Inaccuracy", .12, .20),
    ("Mistake", .23, .36),
    ("Blunder", .41, 1.01),
)


@dataclass(frozen=True)
class Classification:
    label: str
    reason: str


def win_chance(line):
    if line.mate is not None:
        return float(line.mate > 0)
    return (1 + tanh(line.cp / 385)) / 2


def balance(board, side):
    return sum(value * (len(board.pieces(piece, side)) - len(board.pieces(piece, not side)))
               for piece, value in MATERIAL.items())


def sacrifice(board, line):
    if len(line.pv) < 4:
        return False
    after = board.copy(stack=False)
    side = board.turn
    before = balance(after, side)
    deltas = []
    for move in line.pv[:4]:
        after.push_uci(move)
        deltas.append(balance(after, side) - before)
    # Require a sustained concession and a reply that takes material.
    reply = board.copy(stack=False)
    reply.push_uci(line.pv[0])
    return reply.is_capture(chess.Move.from_uci(line.pv[1])) and deltas[1] <= -2 and deltas[3] <= -2


def classify(board, candidate, best, second, book_moves=()):
    move = candidate.pv[0]
    if board.legal_moves.count() == 1:
        return Classification("Forced", "Every other move is illegal in this position.")
    if move in book_moves:
        return Classification("Book", "This continuation appears in the Lichess opening index.")

    best_chance = win_chance(best)
    candidate_chance = win_chance(candidate)
    loss = best_chance - candidate_chance
    if move == best.pv[0]:
        if second is None or best.rank - second.rank < BEST_GAP_CP:
            return None
        gap = best_chance - win_chance(second)
        played = chess.Move.from_uci(move)
        recapture = bool(board.move_stack and board.peek().to_square == played.to_square and board.is_capture(played))
        concession = sacrifice(board, best)
        routine = recapture or board.legal_moves.count() <= 3 or best.mate == 1 or (board.is_capture(played) and not concession)
        critical = best_chance >= .45 and win_chance(second) < .85 and gap >= .12
        if critical and not routine and concession:
            return Classification("Brilliant", "The principal line gives up material and still leaves the mover at least level.")
        if critical and not routine and gap >= GREAT_GAP:
            return Classification("Great", "The runner-up gives away a large share of the mover’s winning chances.")
        return Classification("Best", "Stockfish ranks this clearly ahead of the other legal moves at the recorded depth.")

    resource = chess.Move.from_uci(best.pv[0])
    tactical = best.mate or board.gives_check(resource) or board.is_capture(resource)
    if tactical and best_chance >= .82 and .40 <= candidate_chance <= .64 and .25 <= loss < .41:
        return Classification("Miss", "The position offered a winning continuation, but this move lets the opponent back into the game.")
    for label, floor, ceiling in LOSS_BANDS:
        if floor <= loss < ceiling:
            reasons = {
                "Excellent": "The move preserves nearly all of the mover’s winning chances.",
                "Good": "The move remains playable, with a small improvement available.",
                "Inaccuracy": "The move gives up some of the advantage available in this position.",
                "Mistake": "The move gives away a substantial part of the mover’s winning chances.",
                "Blunder": "The move causes a decisive drop in the mover’s winning chances.",
            }
            return Classification(label, reasons[label])
    return None



def review_label(kind, candidate, best):
    """Use midpoint labels only for review. Never promote them to puzzle evidence."""
    if kind:
        return kind.label
    loss = win_chance(best) - win_chance(candidate)
    return next(name for threshold, name in (
        (.012, "Best"), (.06, "Excellent"), (.1125, "Good"), (.215, "Inaccuracy"),
        (.385, "Mistake"), (2, "Blunder")
    ) if loss < threshold)

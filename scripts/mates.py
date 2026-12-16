"""Exact bounded mate proofs. Exhaustion means unknown, never a refutation."""
import os
import time
from contextlib import nullcontext

import chess
import chess.gaviota


def tables():
    directory = os.getenv("CHESSTLE_GAVIOTA")
    return chess.gaviota.open_tablebase(directory) if directory else nullcontext(None)


class Proof:
    def __init__(self, side, table=None, budget=120000, deadline=None):
        self.side = side
        self.table = table
        self.budget = budget
        self.deadline = deadline

    def dtm(self, board):
        if self.table and len(board.piece_map()) <= 5 and not board.castling_rights:
            try:
                return self.table.probe_dtm(board)
            except KeyError:
                pass
        return None

    def wins(self, board, plies, pv=()):
        self.budget -= 1
        if self.budget < 0 or self.deadline and time.monotonic() >= self.deadline:
            raise TimeoutError("Mate proof budget exhausted.")
        attacking = board.turn == self.side
        if board.is_checkmate():
            return not attacking
        if plies <= 0 or board.is_insufficient_material() or board.is_stalemate() or board.is_fivefold_repetition() or board.is_seventyfive_moves():
            return False
        if not attacking and (board.halfmove_clock >= 99 and board.can_claim_fifty_moves()
                              or board.halfmove_clock >= 7 and board.can_claim_threefold_repetition()):
            return False
        dtm = self.dtm(board)
        if dtm is not None and board.halfmove_clock + plies < 100 and not board.is_repetition(2):
            return 0 < (dtm if attacking else -dtm) <= plies

        lead = pv[0] if pv else None
        moves = sorted(board.legal_moves, key=lambda m: (m.uci() == lead, attacking and board.gives_check(m),
                                                         board.is_capture(m)), reverse=True)
        for move in moves:
            if plies == 1 and not board.gives_check(move):
                continue
            board.push(move)
            try:
                success = self.wins(board, plies - 1, pv[1:] if move.uci() == lead else ())
            finally:
                board.pop()
            if success == attacking:
                return attacking
        return not attacking


def table_line(board, proof, distance):
    """Follow DTM-optimal play by both sides, including all root ties."""
    def choices(node, remaining):
        for move in node.legal_moves:
            child = node.copy()
            child.push(move)
            if remaining == 1:
                if child.is_checkmate():
                    yield move.uci(), child
                continue
            if child.is_game_over(claim_draw=True):
                continue
            expected = remaining-1 if child.turn == proof.side else 1-remaining
            if proof.dtm(child) == expected:
                yield move.uci(), child

    for first, node in choices(board, distance):
        line = [first]
        while len(line)<distance:
            next_move = next(choices(node,distance-len(line)),None)
            if not next_move:
                break
            uci,node = next_move
            line.append(uci)
        if node.is_checkmate() and len(line)==distance:
            yield line


def verified(board, engine, depth, target=None):
    with tables() as table:
        proof = Proof(board.turn,table)
        distance = proof.dtm(board)
        if distance is not None and board.halfmove_clock + abs(distance) < 100:
            n = (distance+1)//2
            if not 3 <= n <= 15 or target and n!=target:
                return
            lines = list(table_line(board,proof,distance))
            if lines:
                return n,lines,"Gaviota DTM"
            return
    low = engine.lines(board, depth)[0]
    if not low.mate or not 3 <= low.mate <= 15 or target and low.mate != target:
        return
    lines = engine.lines(board, depth + 2, count=min(3, board.legal_moves.count()))
    best = lines[0]
    plies = 2 * low.mate - 1
    if best.mate != low.mate or len(best.pv) != plies:
        return
    with tables() as table:
        proof = Proof(board.turn, table, deadline=engine.deadline)
        if proof.wins(board, plies - 2):
            return
        valid = []
        for line in lines:
            if line.mate != best.mate or len(line.pv) != plies:
                continue
            final = board.copy()
            for uci in line.pv:
                final.push_uci(uci)
            if not final.is_checkmate():
                continue
            child = board.copy()
            child.push_uci(line.pv[0])
            if proof.wins(child, plies - 1, line.pv[1:]):
                valid.append(line.pv)
        if valid:
            return low.mate, valid, "Stockfish and exhaustive proof"


def follow(board, moves, engine, depth):
    """Only called for an already graded ticket. Client supplies the played prefix, never a FEN."""
    if not isinstance(moves, list) or not 1 <= len(moves) <= 61 or len(moves) % 2 == 0:
        raise ValueError("Choose a move for the mating side.")
    for uci in moves:
        if not isinstance(uci, str) or board.is_game_over() or not board.parse_uci(uci):
            raise ValueError("Invalid continuation.")
        board.push_uci(uci)
    # Compare to the shortest win available immediately before this choice.
    move = board.pop()
    with tables() as table:
        exact = Proof(board.turn,table)
        initial = exact.dtm(board)
        child = board.copy()
        child.push(move)
        remaining = exact.dtm(child)
        if child.is_checkmate():
            return dict(status="Optimal · checkmate",line=moves)
        if remaining is not None and initial is not None and child.halfmove_clock + abs(remaining) < 100:
            if remaining < 0:
                for reply in child.legal_moves:
                    successor = child.copy()
                    successor.push(reply)
                    if exact.dtm(successor)==-remaining-1:
                        status = "Optimal continuation" if initial == 1-remaining else "Slower forced mate"
                        return dict(status=status,line=moves+[reply.uci()])
    before = engine.lines(board, depth)[0]
    board.push(move)
    if board.is_checkmate():
        return dict(status="Optimal · checkmate", line=moves)
    if board.is_game_over(claim_draw=True):
        return dict(status="Forced mate lost · game over", line=moves)
    low = engine.lines(board, depth)[0]
    high = engine.lines(board, depth + 2)[0]
    status = "Mate unconfirmed at this depth"
    with tables() as table:
        proof = Proof(not board.turn, table, deadline=engine.deadline)
        dtm = proof.dtm(board)
        if dtm is not None and dtm >= 0 or high.mate and high.mate > 0 and low.mate == high.mate:
            status = "Forced mate lost"
        elif low.mate == high.mate and high.mate and high.mate < 0:
            plies = -2 * high.mate
            if proof.wins(board, plies, high.pv) and not proof.wins(board, plies - 2):
                parent = board.copy()
                parent.pop()
                slower = proof.wins(parent, plies - 1, before.pv)
                status = "Slower forced mate" if slower else "Optimal continuation"
    return dict(status=status, line=moves + high.pv[:1])

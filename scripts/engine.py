"""Repeatable UCI analysis with an on-disk cache."""
from contextlib import AbstractContextManager
from dataclasses import dataclass
import hashlib
import json
import sqlite3

import chess
import chess.engine


@dataclass(frozen=True)
class Line:
    cp: int | None
    mate: int | None
    pv: list[str]

    @property
    def rank(self):
        if self.mate is None:
            return self.cp
        return 100_000 - self.mate if self.mate > 0 else -100_000 - self.mate

    def white_eval(self, turn):
        direction = 1 if turn == chess.WHITE else -1
        return {
            "cp": None if self.cp is None else self.cp * direction,
            "mate": None if self.mate is None else self.mate * direction,
        }


class Analysis(AbstractContextManager):
    def __init__(self, binary, cache, syzygy=None):
        with binary.open("rb") as stream:
            self.fingerprint = hashlib.file_digest(stream, "sha256").hexdigest()
        self.engine = chess.engine.SimpleEngine.popen_uci(str(binary))
        self.settings = {"Threads": 1, "Hash": 32}
        self.engine.configure({**self.settings, **({"SyzygyPath": str(syzygy)} if syzygy else {})})
        self.name = self.engine.id["name"]
        self.syzygy = str(syzygy or "")
        self.db = sqlite3.connect(cache)
        self.db.execute("CREATE TABLE IF NOT EXISTS analysis (key TEXT PRIMARY KEY, value TEXT)")

    def __exit__(self, *args):
        try:
            self.engine.quit()
        finally:
            self.db.close()

    def lines(self, board, depth, count=1, root=None):
        key = json.dumps([
            self.fingerprint, self.settings, self.syzygy, board.root().fen(),
            [move.uci() for move in board.move_stack], depth, count, root,
        ], sort_keys=True)
        cached = self.db.execute("SELECT value FROM analysis WHERE key=?", (key,)).fetchone()
        if cached:
            return [Line(**item) for item in json.loads(cached[0])]
        infos = self.engine.analyse(
            board, chess.engine.Limit(depth=depth), multipv=count, game=object(),
            root_moves=[chess.Move.from_uci(root)] if root else None,
        )
        result = []
        for info in infos:
            score = info["score"].pov(board.turn)
            result.append({
                "cp": score.score(), "mate": score.mate(),
                "pv": [move.uci() for move in info.get("pv", [])],
            })
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO analysis VALUES (?, ?)", (key, json.dumps(result)))
        return [Line(**item) for item in result]

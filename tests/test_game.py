"""Run only after generating the private bank. Never change the operator's database."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import chess

from scripts.generate import eligible
from server.config import MODE_IDS, TARGETS
from server.database import DB, migrate, transaction
from server.publishing import balanced, publish
from server.scoring import grade
from server.store import GameStore, puzzle, today


class CatalogTests(TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)/"challenges.sqlite3"
        migrate(self.path)
        with closing(sqlite3.connect(self.path, uri=True)) as db, db:
            db.execute("ATTACH DATABASE ? AS bank",(DB.resolve().as_uri()+"?mode=ro",))
            db.execute("INSERT INTO puzzle SELECT * FROM bank.puzzle")
        for name,fn in (("transaction",self.connect),("migrate",lambda:None)):
            mock = patch("server.store."+name,fn)
            mock.start()
            self.addCleanup(mock.stop)
        self.store = GameStore()

    def connect(self,write=False):
        return transaction(write,self.path)

    def test_public_projection_and_replays(self):
        with self.connect() as db:
            for mode in MODE_IDS:
                rows = db.execute("SELECT * FROM puzzle WHERE mode=?",(mode,)).fetchall()
                self.assertTrue(rows,mode)
                for row in rows:
                    public,secret = puzzle(db,row["id"])
                    board = chess.Board(public["fen"])
                    self.assertTrue(board.is_valid())
                    self.assertTrue(public.keys().isdisjoint({"value","answer","source","line","before","ratings","whiteRating","blackRating","eco","label","evidence"}))
                    answer = secret["value"]
                    exact = answer[0] if mode in ("opening","hunter") else answer
                    self.assertEqual(grade(public,secret,exact)["points"],100)
                    if mode=="evaluation":
                        self.assertTrue(eligible(board))
                        self.assertLess(abs(answer),10)
                        self.assertIsNone(secret["before"]["mate"])
                        self.assertEqual(secret["before"]["cp"]/100,answer)
                    elif mode=="elo":
                        self.assertTrue(35<=len(public["moves"])<=60)
                        self.assertEqual(len(public["moves"]),len(secret["ratings"]))
                        self.assertEqual(public["targetSide"],public["orientation"])
                        self.assertEqual(secret[public["targetSide"].lower()+"Rating"],answer)
                        for move in public["moves"]:
                            board.push_uci(move)
                        self.assertTrue(board.is_checkmate())
                    elif mode=="opening":
                        initial=chess.Board()
                        for uci in secret["line"][:secret["bookLength"]]:
                            initial.push_uci(uci)
                        self.assertEqual(board.fen(),initial.fen())
                        self.assertEqual(public["moves"],secret["line"][secret["bookLength"]:])
                    elif mode=="mate":
                        self.assertTrue(3<=answer<=15)
                        for line in secret["solutions"]:
                            clone=board.copy()
                            for move in line:
                                clone.push_uci(move)
                            self.assertEqual(len(line),2*answer-1)
                            self.assertTrue(clone.is_checkmate())
                    elif mode=="hunter":
                        self.assertIn(public["target"],TARGETS)
                        for m in board.legal_moves:
                            result = grade(public,secret,m.uci())
                            self.assertEqual(result["correct"],result["playedClass"]==public["target"])
                    else:
                        self.assertIn(answer,TARGETS)
                        self.assertEqual(public["played"],secret["line"][0])

    def test_daily_concurrency_and_versions(self):
        player = "local-player"
        first = self.store.daily(player)
        with self.connect(True) as db:
            slots = balanced(db,today())
            publish(db,today(),slots,"replacement")
        self.assertNotEqual(self.store.daily("new-player")["version"],first["version"])
        self.assertEqual(self.store.daily(player),first)
        for i,mode in enumerate(MODE_IDS):
            active = self.store.daily(player)
            qid = active["question"]["id"]
            with self.connect() as db:
                slots = json.loads(db.execute("SELECT slots FROM edition WHERE version=1").fetchone()[0])
                solution = puzzle(db,slots[mode])[1]["value"]
            guess = solution[0] if mode in ("hunter","opening") else solution
            with ThreadPoolExecutor(3) as pool:
                retries = list(pool.map(lambda _:self.store.daily(player,"answer",qid,guess),range(3)))
            for result in retries:
                self.assertEqual(len(result["results"]),i+1)
                self.assertEqual(result["results"][-1]["points"],100)
            advanced = self.store.daily(player,"next",qid)
            self.assertEqual(advanced,self.store.daily(player,"next",qid))
        self.assertTrue(advanced["complete"])
        self.assertEqual(advanced["stats"]["n"],1)
        self.assertIsNone(advanced["stats"]["percentile"])
        self.assertIsNone(advanced["stats"]["deviation"])

    def test_practice_never_repeats_a_deal(self):
        for mode in MODE_IDS:
            with self.connect() as db:
                count = db.execute("SELECT count(*) FROM puzzle WHERE practice AND validated AND mode=?", (mode,)).fetchone()[0]
            with patch("server.store.secrets.choice", side_effect=lambda levels: levels[0]):
                for _ in range(count):
                    self.store.practice(mode,mode)
                with self.assertRaises(LookupError):
                    self.store.practice(mode,mode)
            with self.connect() as db:
                unique = db.execute("SELECT count(DISTINCT practice_id) FROM play WHERE player=?", (mode,)).fetchone()[0]
                self.assertEqual(unique,count)

    def test_practice_deal_retries(self):
        for mode in MODE_IDS:
            q = self.store.practice("player",mode)
            with self.connect() as db:
                uid = db.execute("SELECT practice_id FROM play WHERE token=?",(q["id"],)).fetchone()[0]
                solution = puzzle(db,uid)[1]["value"]
            guess = solution[0] if mode in ("hunter","opening") else solution
            result = self.store.check_practice("player",q["id"],guess)
            self.assertEqual(result,self.store.check_practice("player",q["id"],guess))
            self.assertEqual(result["points"],100)

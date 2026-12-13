"""Check the bundled bank, legal replays, grading and daily progression."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from uuid import uuid4

import chess

from scripts.openings import clue
from server.config import MODE_IDS, SCORING
from server.scoring import grade
from server.store import Conflict, GameStore, utc_day


def answer_for(question, answer):
    return answer["value"][0] if question["mode"] in ("hunter", "opening") else answer["value"]


class QuestionBankTests(TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = TemporaryDirectory()
        cls.store = GameStore(attempts=Path(cls.temp.name) / "attempts.sqlite3")

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_all_questions_exact_answers_and_public_separation(self):
        for mode, ids in self.store.ids.items():
            self.assertGreaterEqual(len(ids), 20, mode)
            for question_id in ids:
                with self.subTest(question=question_id):
                    public, answer = self.store.question(question_id)
                    self.assertEqual(public["mode"], mode)
                    self.assertTrue(chess.Board(public["fen"]).is_valid())
                    self.assertTrue(public.keys().isdisjoint(("value", "answer", "source", "before", "line", "after")))
                    result = grade(public, answer, answer_for(public, answer))
                    self.assertEqual(result["points"], SCORING["maxRound"])
                    self.assertTrue(result["correct"])

    def test_evaluation_white_perspective_and_range(self):
        positive = negative = False
        for question_id in self.store.ids["evaluation"]:
            public, answer = self.store.question(question_id)
            expected = answer["before"]["cp"]
            self.assertIsNone(answer["before"]["mate"])
            self.assertEqual(expected / 100, answer["value"])
            self.assertTrue(chess.Board(public["fen"]).parse_uci(answer["line"][0]))
            positive |= expected > 0
            negative |= expected < 0
        self.assertTrue(positive and negative)

    def test_elo_game_replays_and_metadata(self):
        ratings = []
        for question_id in self.store.ids["elo"]:
            public, answer = self.store.question(question_id)
            self.assertNotIn("whiteRating", public)
            self.assertNotIn("blackRating", public)
            board = chess.Board(public["fen"])
            self.assertLessEqual(len(public["moves"]), 78)
            for uci in public["moves"]:
                board.push_uci(uci)
            self.assertIn(public["winner"], ("Black", "White"))
            self.assertTrue(public["timeControl"])
            self.assertTrue(answer["source"]["url"].startswith("http"))
            self.assertEqual(answer["value"], answer[f"{public['winner'].lower()}Rating"])
            self.assertIn("checkmate" if board.is_checkmate() else "resignation", answer["outcome"])
            ratings.append(answer["value"])
        self.assertGreater(max(ratings) - min(ratings), 500)

    def test_mating_side_and_complete_lines_cover_one_through_seven(self):
        distances = set()
        for question_id in self.store.ids["mate"]:
            public, answer = self.store.question(question_id)
            board = chess.Board(public["fen"])
            color = "White" if board.turn else "Black"
            self.assertEqual(color, public["matingSide"])
            distances.add(answer["value"])
            self.assertEqual(len(answer["line"]), answer["value"] * 2 - 1)
            for uci in answer["line"]:
                self.assertFalse(board.is_checkmate())
                board.push_uci(uci)
            self.assertTrue(board.is_checkmate())
        self.assertEqual(distances, set(range(1, 8)))

    def test_opening_patterns_and_credible_options(self):
        patterns = set()
        for question_id in self.store.ids["opening"]:
            public, answer = self.store.question(question_id)
            self.assertEqual(chess.STARTING_FEN, public["fen"])
            self.assertEqual(tuple(public["missing"]), clue(answer["line"]))
            self.assertNotIn(tuple(public["missing"]), patterns)
            patterns.add(tuple(public["missing"]))
            self.assertEqual(len({option["id"] for option in public["options"]}), 4)
            wrong = next(option["id"] for option in public["options"] if option["id"] not in answer["value"])
            self.assertEqual(grade(public, answer, wrong)["points"], 0)

    def test_review_ratings_cover_the_bank(self):
        for question_id in self.store.ids["elo"]:
            public, answer = self.store.question(question_id)
            ratings = grade(public, answer, answer["value"])["ratings"]
            self.assertEqual(len(ratings), len(public["moves"]))
            self.assertTrue(set(ratings) <= SCORING["similar"].keys())
        for question_id in self.store.ids["hunter"]:
            public, answer = self.store.question(question_id)
            for move in chess.Board(public["fen"]).legal_moves:
                result = grade(public, answer, move.uci())
                self.assertIn(result["playedClass"], SCORING["similar"])
                self.assertEqual(result["playedClass"] == public["target"], result["correct"])

    def test_move_labels_and_alternatives(self):
        labels = Counter()
        for question_id in self.store.ids["hunter"]:
            public, answer = self.store.question(question_id)
            with self.assertRaises(ValueError):
                grade(public, answer, "a1a1")
            for uci in answer["value"]:
                self.assertEqual(grade(public, answer, uci)["points"], 100)
        for question_id in self.store.ids["judge"]:
            public, answer = self.store.question(question_id)
            labels[answer["value"]] += 1
            self.assertIn(answer["value"], SCORING["similar"])
            for line in (answer["line"], answer["alternative"]):
                board = chess.Board(public["fen"])
                for move in line:
                    board.push_uci(move)
            self.assertEqual(public["played"], answer["line"][0])
        self.assertGreaterEqual(len(labels), 4)

    def test_scoring_curves_are_monotone(self):
        public, answer = self.store.question(self.store.ids["evaluation"][0])
        with self.assertRaises(ValueError):
            grade(public, answer, float("inf"))
        self.assertEqual(grade({"mode": "mate"}, {"value": 3}, 4)["points"], 65)
        errors = (0, 25, 100, 200, 400, 600, 700)
        points = [grade({"mode": "elo"}, {"value": 1600}, 1600 + error)["points"] for error in errors]
        self.assertEqual(points, sorted(points, reverse=True))
        self.assertEqual(points[-1], 0)

    def test_daily_persists_and_duplicate_requests_are_idempotent(self):
        player = str(uuid4())
        other = str(uuid4())
        self.assertEqual(self.store.daily(player)["question"], self.store.daily(other)["question"])
        self.assertEqual(len(self.store.daily_ids(utc_day())), len(MODE_IDS))
        for index, mode in enumerate(MODE_IDS):
            daily = self.store.daily(player)
            self.assertEqual(daily["round"], index)
            public = daily["question"]
            self.assertEqual(public["mode"], mode)
            id_ = public["id"]
            _, answer = self.store.question(id_)
            with self.assertRaises(Conflict):
                self.store.daily(player, "next", id_)
            with ThreadPoolExecutor(max_workers=2) as pool:
                futures = [pool.submit(self.store.daily, player, "answer", id_, answer_for(public, answer)) for _ in range(2)]
                for future in futures:
                    self.assertEqual(len(future.result()["results"]), index + 1)
            self.assertEqual(self.store.daily(player)["results"][index]["points"], 100)
            next_ = self.store.daily(player, "next", id_)
            self.assertEqual(next_, self.store.daily(player, "next", id_))
        daily = self.store.daily(player)
        self.assertTrue(daily["complete"])
        self.assertIsNone(daily["question"])
        self.assertEqual(sum(result["points"] for result in daily["results"]), 600)
        self.assertEqual(self.store.daily(other)["results"], [])

    def test_practice_uses_all_questions_before_repeating(self):
        seen = []
        for _ in self.store.ids["mate"]:
            question = self.store.practice("mate", seen)
            self.assertNotIn(question["id"], seen)
            self.assertFalse(question["cycleReset"])
            seen.insert(0, question["id"])
        next_ = self.store.practice("mate", seen)
        self.assertTrue(next_["cycleReset"])
        self.assertNotEqual(next_["id"], seen[0])

"""Read versioned public questions and maintain transactional daily attempts."""
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from hashlib import sha256
import json
import secrets
import sqlite3

from .config import DATA, MODE_IDS
from .scoring import grade


class Conflict(ValueError):
    pass


def utc_day():
    return datetime.now(timezone.utc).date().isoformat()


class GameStore:
    def __init__(self, bank=DATA / "questions.sqlite3", attempts=DATA / "attempts.sqlite3"):
        self.bank = bank
        self.attempts = attempts
        with self.questions() as db:
            self.meta = dict(db.execute("SELECT key, value FROM metadata"))
            self.ids = {
                mode: tuple(row[0] for row in db.execute(
                    "SELECT id FROM questions WHERE mode=? ORDER BY id", (mode,)
                ))
                for mode in MODE_IDS
            }
        if any(not ids for ids in self.ids.values()):
            raise RuntimeError("The bank needs at least one question in each mode.")
        with closing(sqlite3.connect(self.attempts)) as db, db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("""
                CREATE TABLE IF NOT EXISTS attempts (
                    player TEXT, day TEXT, version TEXT, round INTEGER, results TEXT,
                    PRIMARY KEY (player, day, version)
                )
            """)

    @contextmanager
    def questions(self):
        with closing(sqlite3.connect(self.bank.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            yield db

    def question(self, question_id):
        with self.questions() as db:
            record = db.execute(
                "SELECT public, answer FROM questions WHERE id=?", (question_id,)
            ).fetchone()
        if record is None:
            raise LookupError("This question is unavailable. Start another round.")
        return tuple(json.loads(item) for item in record)

    def practice(self, mode, exclude):
        if mode not in self.ids:
            raise ValueError("Choose one of the six game modes.")
        choices = [question for question in self.ids[mode] if question not in exclude]
        fallback = [question for question in self.ids[mode] if not exclude or question != exclude[0]]
        result = self.question(secrets.choice(choices or fallback or self.ids[mode]))[0]
        return {**result, "cycleReset": not choices}

    def check_practice(self, question_id, answer):
        return grade(*self.question(question_id), answer)

    def daily_ids(self, day):
        return tuple(
            ids[int.from_bytes(sha256(
                f"{self.meta['version']}:{mode}:{day}".encode()
            ).digest()[:8], "big") % len(ids)]
            for mode, ids in self.ids.items()
        )

    def overview(self, player):
        today = utc_day()
        with closing(sqlite3.connect(self.attempts)) as db:
            previous = db.execute("""
                SELECT day, results FROM attempts WHERE player=? AND day<? AND round=?
                ORDER BY day DESC LIMIT 1
            """, (player, today, len(MODE_IDS))).fetchone()
        last = None if previous is None else {
            "date": previous[0], "score": sum(result["points"] for result in json.loads(previous[1])),
        }
        return {**self.daily(player), "last": last}

    def daily(self, player, action=None, question_id=None, answer=None):
        today = utc_day()
        ids = self.daily_ids(today)
        key = (player, today, self.meta["version"])
        with closing(sqlite3.connect(self.attempts, timeout=10)) as db, db:
            if action:
                db.execute("BEGIN IMMEDIATE")
            prior = db.execute(
                "SELECT round, results FROM attempts WHERE player=? AND day=? AND version=?",
                key,
            ).fetchone()
            index, results = (prior[0], json.loads(prior[1])) if prior else (0, [])
            changed = False
            if action:
                # A duplicate request may arrive after the first request advanced the round.
                if question_id not in ids or ids.index(question_id) > index:
                    raise Conflict("The daily challenge has changed. Reload the current round.")
                if index < len(ids) and ids[index] == question_id:
                    if action == "answer" and len(results) == index:
                        results.append(grade(*self.question(question_id), answer))
                        changed = True
                    elif action == "next":
                        if len(results) == index:
                            raise Conflict("Submit your answer before continuing.")
                        index += 1
                        changed = True
                if changed:
                    db.execute("""
                        INSERT INTO attempts VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT (player, day, version) DO UPDATE
                        SET round=excluded.round, results=excluded.results
                    """, (*key, index, json.dumps(results, ensure_ascii=False)))
        complete = index == len(ids)
        return {
            "date": today,
            "round": index,
            "results": results,
            "complete": complete,
            "question": None if complete else self.question(ids[index])[0],
            "version": self.meta["version"],
        }

"""The private catalog, publications and attempts share one transaction boundary."""
from contextlib import closing, contextmanager
from datetime import datetime
import os
import sqlite3
from zoneinfo import ZoneInfo

from .config import DATA

ZONE = ZoneInfo(os.getenv("CHESSTLE_TIMEZONE", "UTC"))
DB = DATA / ("arcade-qa.sqlite3" if os.getenv("CHESSTLE_QA") == "1" else "arcade.sqlite3")


def today():
    return datetime.now(ZONE).date().isoformat()


class Conflict(ValueError):
    pass


@contextmanager
def transaction(write=False, path=DB):
    with closing(sqlite3.connect(path, timeout=10)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db


def migrate(path=DB):
    with closing(sqlite3.connect(path)) as db:
        db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS puzzle(
          id TEXT PRIMARY KEY, mode TEXT NOT NULL, public TEXT NOT NULL, secret TEXT NOT NULL,
          evidence TEXT NOT NULL, position TEXT NOT NULL, side TEXT, phase TEXT, difficulty TEXT,
          tenths INTEGER, rating INTEGER, mate INTEGER, label TEXT, theme TEXT, opening TEXT,
          variation TEXT, eco TEXT, visible INTEGER, validated INTEGER NOT NULL,
          practice INTEGER NOT NULL DEFAULT 0, last_used TEXT, uses INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS by_mode ON puzzle(mode,practice,validated,difficulty,last_used);
        CREATE INDEX IF NOT EXISTS by_source ON puzzle(json_extract(evidence,'$.source'));
        CREATE INDEX IF NOT EXISTS by_position ON puzzle(position);
        CREATE INDEX IF NOT EXISTS by_eval ON puzzle(mode,tenths,phase,side);
        CREATE INDEX IF NOT EXISTS by_rating ON puzzle(mode,rating,side);
        CREATE INDEX IF NOT EXISTS by_mate ON puzzle(mode,mate,side);
        CREATE INDEX IF NOT EXISTS by_label ON puzzle(mode,label,theme);
        CREATE INDEX IF NOT EXISTS by_opening ON puzzle(mode,eco,opening,variation,visible);
        CREATE TABLE IF NOT EXISTS edition(
          id INTEGER PRIMARY KEY, day TEXT NOT NULL, version INTEGER NOT NULL,
          slots TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(day,version)
        );
        CREATE TABLE IF NOT EXISTS retired(edition INTEGER PRIMARY KEY REFERENCES edition);
        CREATE TABLE IF NOT EXISTS promotion(day TEXT PRIMARY KEY, edition INTEGER REFERENCES edition);
        CREATE VIEW IF NOT EXISTS active AS
          SELECT e.* FROM edition e WHERE e.id NOT IN (SELECT edition FROM retired)
          AND e.version=(SELECT max(version) FROM edition WHERE day=e.day);
        CREATE TABLE IF NOT EXISTS draft(day TEXT PRIMARY KEY, slots TEXT NOT NULL, revision INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS play(
          token TEXT PRIMARY KEY, player TEXT NOT NULL, day TEXT, edition INTEGER REFERENCES edition,
          practice_id TEXT REFERENCES puzzle, step INTEGER DEFAULT 0, results TEXT DEFAULT '[]',
          score INTEGER CHECK(score BETWEEN 0 AND 600), created TEXT DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(player,day)
        );
        CREATE INDEX IF NOT EXISTS scores ON play(edition,score);
        CREATE INDEX IF NOT EXISTS deals ON play(player,practice_id,created);
        CREATE TABLE IF NOT EXISTS audit(
          id INTEGER PRIMARY KEY, stamp TEXT DEFAULT CURRENT_TIMESTAMP, action TEXT, detail TEXT
        );
        CREATE TABLE IF NOT EXISTS credential(id INTEGER PRIMARY KEY CHECK(id=1), digest TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS session(digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS searches(id INTEGER PRIMARY KEY, mode TEXT, puzzle TEXT, filters TEXT, rejected INTEGER DEFAULT 0);
        CREATE INDEX IF NOT EXISTS past ON searches(mode,id);
        """)


def audit(db, action, detail=""):
    db.execute("INSERT INTO audit(action,detail) VALUES(?,?)", (action, str(detail)))


if __name__ == "__main__":
    migrate()

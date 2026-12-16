"""Immutable daily editions and explicit, revision-checked publication."""
from datetime import date, timedelta
import json
import random

from .config import MODE_IDS
from .database import Conflict, ZONE, audit, today


def day_string(value):
    if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
        raise ValueError("Invalid calendar date.")
    return value


def current(db, day):
    return db.execute("SELECT * FROM active WHERE day=?", (day,)).fetchone()


def draft(db, day):
    row = db.execute("SELECT * FROM draft WHERE day=?", (day,)).fetchone()
    if row:
        return json.loads(row["slots"]), row["revision"]
    edition = current(db,day)
    return (json.loads(edition["slots"]) if edition else {}), 0


def participants(db, edition):
    return db.execute("SELECT count(*) FROM play WHERE edition=?", (edition["id"],)).fetchone()[0] if edition else 0


def validate(db, slots):
    if set(slots) != set(MODE_IDS):
        raise ValueError("Accept a validated puzzle for every mode first.")
    positions = set()
    levels = []
    for mode, uid in slots.items():
        puzzle = db.execute("SELECT * FROM puzzle WHERE id=? AND mode=? AND validated AND NOT practice", (uid,mode)).fetchone()
        if not puzzle or puzzle["position"] in positions:
            raise ValueError("Use distinct validated daily positions.")
        positions.add(puzzle["position"])
        levels.append({"easy":1, "medium":2, "hard":3}[puzzle["difficulty"]])
    return 10 <= sum(levels) <= 14 and len(set(levels)) >= 2


def publish(db, day, slots, action, override=False):
    if not validate(db, slots) and not override:
        raise ValueError("Difficulty mix outside the daily range. Adjust the draft or explicitly override.")
    prior = current(db,day)
    version = db.execute("SELECT coalesce(max(version),0)+1 FROM edition WHERE day=?", (day,)).fetchone()[0]
    reserved = db.execute("""SELECT p.position FROM active e, json_each(e.slots) item
                           JOIN puzzle p ON p.id=item.value WHERE e.day>=? AND e.day!=?""", (today(), day))
    protected = {r[0] for r in reserved}
    if any(db.execute("SELECT position FROM puzzle WHERE id=?",(uid,)).fetchone()[0] in protected for uid in slots.values()):
        raise Conflict("A position is already active or scheduled on another date. Choose a different candidate.")
    db.execute("INSERT INTO edition(day,version,slots) VALUES(?,?,?)", (day,version,json.dumps(slots)))
    db.executemany("UPDATE puzzle SET uses=uses+1,last_used=max(coalesce(last_used,''),?) WHERE id=?",
                   [(day,uid) for uid in slots.values()])
    audit(db, action, f"{day} v{version} · {participants(db, prior)} existing attempts · override {override}")
    return current(db,day)


def balanced(db, day):
    # Rotate easier and harder roles. Search combinations, avoiding shared positions.
    rng = random.Random(day)
    groups = []
    for mode in MODE_IDS:
        options = []
        for level in ("easy","medium","hard"):
            rows = db.execute("""SELECT id,position,difficulty,phase,uses,last_used,json_extract(evidence,'$.winner') winner,side
                FROM puzzle WHERE mode=? AND validated=1 AND practice=0 AND difficulty=?
                AND position NOT IN (SELECT p.position FROM active e, json_each(e.slots) item
                    JOIN puzzle p ON p.id=item.value WHERE e.day>=? AND e.day!=?)
                AND id NOT IN (SELECT puzzle FROM searches WHERE rejected=1)
                ORDER BY last_used,uses,id LIMIT 12""",(mode,level,today(),day)).fetchall()
            options.extend(rows)
        if not options:
            raise LookupError(f"No validated daily puzzles for {mode}. Ingest more games first.")
        rng.shuffle(options)
        preferred = "endgame" if date.fromisoformat(day).toordinal() % 3 == 0 else "middlegame"
        options.sort(key=lambda r: (bool(r["last_used"] and r["last_used"] >= (date.fromisoformat(day)-timedelta(days=7)).isoformat()),
                                    mode=="evaluation" and r["phase"] != preferred,
                                    mode=="elo" and r["side"] != r["winner"],r["uses"]))
        groups.append(options)
    best, penalty = None, float("inf")
    for _ in range(320):
        chosen = [rows[int(rng.random()**3 * len(rows))] for rows in groups]
        levels = [{"easy":1,"medium":2,"hard":3}[r["difficulty"]] for r in chosen]
        if len(set(levels)) < 2 or len({r["position"] for r in chosen}) < 6 or abs(sum(levels)-12)>2:
            continue
        cost = 3*abs(sum(levels)-12) + sum(rows.index(r) for rows,r in zip(groups,chosen))
        if cost < penalty:
            best, penalty = chosen,cost
    if not best:
        raise LookupError("No balanced set available. Add variety or publish a manual override.")
    return {mode:r["id"] for mode,r in zip(MODE_IDS,best)}


def snapshot(db, day):
    slots, revision = draft(db, day)
    edition = current(db, day)
    tomorrow = (date.fromisoformat(today()) + timedelta(days=1)).isoformat()
    history = [dict(r) for r in db.execute("""SELECT e.id,e.day,e.version,e.created,count(p.token) attempts,
        count(p.score) finished, round(avg(p.score),1) average,
        e.id IN (SELECT id FROM active) latest
        FROM edition e LEFT JOIN play p ON p.edition=e.id GROUP BY e.id ORDER BY e.day DESC,e.version DESC""")]
    try:
        status = "Balanced" if validate(db,slots) else "Needs difficulty override"
    except ValueError as exc:
        status = str(exc)
    promotion = db.execute("SELECT edition FROM promotion WHERE day=?",(day,)).fetchone()
    return dict(promoting=promotion[0] if promotion else None, today=today(), tomorrow=tomorrow, timezone=str(ZONE), day=day, slots=slots, revision=revision,
                version=edition["version"] if edition else 0, attempts=participants(db,edition),
                status=status, history=history, drafts=[dict(r) for r in db.execute("SELECT * FROM draft ORDER BY day DESC")],
                log=[dict(r) for r in db.execute("SELECT * FROM audit ORDER BY id DESC LIMIT 100")])


def manage(db, data):
    day = day_string(data.get("day",today()))
    action = data.get("action")
    if action == "overview":
        return snapshot(db,day)
    if day < today():
        raise ValueError("Historical editions are immutable. Restore to today or a future date.")
    slots, revision = draft(db,day)
    prior = current(db,day)
    if revision != data.get("revision") or data.get("version") != (prior["version"] if prior else 0):
        raise Conflict("This draft or publication changed. Refresh before continuing.")
    if action in ("accept","balance","restore","promote"):
        if action != "accept":
            db.execute("DELETE FROM promotion WHERE day=?", (day,))
        if action == "accept":
            row = db.execute("SELECT mode,id FROM puzzle WHERE id=? AND validated AND NOT practice",(data.get("id"),)).fetchone()
            if not row:
                raise ValueError("Candidate unavailable.")
            slots[row["mode"]] = row["id"]
        elif action == "balance":
            slots = balanced(db,day)
        else:
            if action == "promote":
                if day != today():
                    raise ValueError("Select today to promote tomorrow.")
                tomorrow = (date.fromisoformat(day)+timedelta(days=1)).isoformat()
                source = current(db,tomorrow)
            else:
                source = db.execute("SELECT * FROM edition WHERE id=?", (data.get("source"),)).fetchone()
            if not source:
                raise ValueError("No published edition to restore.")
            if action == "promote":
                db.execute("INSERT INTO promotion VALUES(?,?)", (day,source["id"]))
            slots = json.loads(source["slots"])
            audit(db,action,f"From edition {source['id']} to draft {day}")
        db.execute("INSERT OR REPLACE INTO draft VALUES(?,?,?)", (day,json.dumps(slots),revision+1))
        audit(db,"save draft",f"{day} r{revision+1} {action} {data.get('id','')}")
    elif action == "publish":
        if data.get("confirm") is not True or data.get("attempts") != participants(db, prior):
            raise Conflict("Refresh and confirm the current participation count before publishing.")
        if not revision:
            raise ValueError("Save a draft before publishing.")
        promoting = db.execute("SELECT edition FROM promotion WHERE day=?", (day,)).fetchone()
        if promoting:
            tomorrow = (date.fromisoformat(day)+timedelta(days=1)).isoformat()
            source = current(db,tomorrow)
            if not source or source["id"]!=promoting[0] or day!=today():
                raise Conflict("Tomorrow's edition changed. Recreate the promotion draft.")
            db.execute("INSERT INTO retired VALUES(?)", (source["id"],))
            db.execute("DELETE FROM promotion WHERE day=?", (day,))
            audit(db,"retire promoted schedule",source["id"])
        publish(db,day,slots,"publish" if day == today() else "schedule",data.get("override") is True)
        db.execute("DELETE FROM draft WHERE day=?", (day,))
    else:
        raise ValueError("Unknown publication action.")
    return snapshot(db,day)

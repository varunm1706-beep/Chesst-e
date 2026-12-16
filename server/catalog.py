"""Typed, allowlisted search. Expensive cache misses never hold the writer lock."""
import json
import math
import secrets
import logging
from queue import Full, Queue
from threading import BoundedSemaphore

from .config import MODE_IDS, TARGETS
from .database import audit, transaction
from scripts.generate import generate, practice_level
from scripts.openings import ALIASES

ENGINE = BoundedSemaphore(1)


practice_requests = Queue(maxsize=64)


def request_practice(mode):
    """Keep Stockfish work off the request thread and bound pending work."""
    try:
        practice_requests.put_nowait(mode)
    except Full:
        pass


def refresh_levels():
    with transaction(True) as db:
        for row in db.execute("""SELECT id,mode,difficulty,json_extract(evidence,'$.complexity') score
                FROM puzzle WHERE practice=1 AND mode IN ('mate','elo')""").fetchall():
            if row["score"] is None:
                continue
            level = practice_level(row["mode"], row["score"])
            if level != row["difficulty"]:
                db.execute("""UPDATE puzzle SET difficulty=?, evidence=json_set(evidence,'$.difficulty',?)
                    WHERE id=? AND practice=1""", (level, level, row["id"]))


def prepare_pools():
    """Seed missing modes first, then expand the independent practice catalog."""
    with transaction() as db:
        counts = {(row["practice"], row["mode"]): row["n"] for row in db.execute(
            "SELECT practice,mode,count(*) n FROM puzzle WHERE validated=1 GROUP BY practice,mode")}
    modes = list(MODE_IDS)
    secrets.SystemRandom().shuffle(modes)
    for practice, target in ((False, 1), (True, 1)):
        for mode in modes:
            size = counts.get((practice, mode), 0)
            if size >= target:
                continue
            # Different portions of the input reduce collisions with daily sources.
            offset = secrets.randbelow(1800) if practice else 0
            try:
                added = generate(mode, {}, limit=target-size, scan=1200, seconds=90,
                                 practice=practice, offset=offset)
                counts[practice, mode] = size + added
            except (OSError, ValueError, RuntimeError) as exc:
                print(f"Could not prepare {mode}: {exc}", flush=True)


    # Give a new installation an initial spread before demand catches up.
    for mode in modes:
        with transaction() as db:
            available = {r[0] for r in db.execute(
                "SELECT DISTINCT difficulty FROM puzzle WHERE practice=1 AND validated=1 AND mode=?", (mode,))}
        for level in ("easy", "medium", "hard"):
            if level not in available:
                try:
                    generate(mode, {"difficulty": level}, limit=1, scan=1200, seconds=60,
                             practice=True, offset=secrets.randbelow(3000))
                except (OSError, ValueError, RuntimeError):
                    logging.exception("Could not seed %s %s", level, mode)

    while True:
        mode = practice_requests.get()
        try:
            # A new random section of the source for every requested round.
            for _ in range(3):
                offset = secrets.randbelow(12000 if mode == "mate" else 4000)
                if generate(mode, {}, limit=1, scan=800, seconds=90, practice=True, offset=offset):
                    break
        except Exception:
            logging.exception("Practice generation failed for %s", mode)
        finally:
            practice_requests.task_done()


COMMON = {"difficulty"}
FIELDS = {
    "evaluation": {"evaluation","exact","side","phase"},
    "elo": {"rating","range","side"},
    "mate": {"mate","side"},
    "hunter": {"label","theme"},
    "judge": {"label","theme"},
    "opening": {"opening","variation","eco","visible"},
}
OPTIONS = dict(side=("White","Black"), difficulty=("easy","medium","hard"),
               phase=("middlegame","endgame"), label=TARGETS)
RANGES = dict(rating=(600,3000), range=(0,2400), mate=(3,15), visible=(1,8))


def filters_for(mode, filters):
    if mode not in MODE_IDS or not isinstance(filters,dict) or set(filters) - FIELDS[mode] - COMMON:
        raise ValueError("Invalid search fields.")
    for key,value in filters.items():
        if key == "evaluation":
            if type(value) not in (int,float) or not -9.9 <= value <= 9.9 or not math.isclose(round(value,1),value):
                raise ValueError("Use a numerical evaluation to one decimal place.")
        elif key == "exact":
            if type(value) is not bool:
                raise ValueError("Invalid exact match setting.")
        elif key in RANGES:
            lo,hi = RANGES[key]
            if type(value) is not int or not lo <= value <= hi:
                raise ValueError(f"{key} must be between {lo} and {hi}.")
        elif not isinstance(value,str) or not 0 < len(value) <= 120 or key in OPTIONS and value not in OPTIONS[key]:
            raise ValueError(f"Invalid {key}.")
    if "range" in filters and "rating" not in filters:
        raise ValueError("Enter a target rating with the range.")
    return filters


def matches(db, mode, filters, skip, nearest=False):
    terms = ["mode=?", "validated=1", "practice=0", "id NOT IN (SELECT puzzle FROM searches WHERE rejected=1)"]
    args = [mode]
    order = []
    tail = []
    for key,value in filters.items():
        if key in ("range","exact"):
            continue
        if key in ("evaluation","rating"):
            aim = round(value*10) if key == "evaluation" else value
            delta = int(not filters.get("exact")) if key == "evaluation" else filters.get("range",0)
            field = "tenths" if key == "evaluation" else "rating"
            if not nearest:
                terms.append(f"{field} BETWEEN ? AND ?")
                args.extend([aim-delta,aim+delta])
            order.append(f"abs({field}-?)")
            tail.append(aim)
        elif key == "opening":
            canonical = next((name for name, aliases in ALIASES.items()
                              if value.casefold() in [alias.casefold() for alias in aliases]), value)
            terms.append("instr(lower(opening),lower(?))>0")
            args.append(canonical.strip())
        elif key == "variation":
            terms.append("instr(lower(variation),lower(?))>0")
            args.append(value)
        else:
            terms.append(f"{key}=? COLLATE NOCASE")
            args.append(value)
    if skip:
        terms.append("id NOT IN (" + ",".join("?" for _ in skip) + ")")
        args.extend(skip)
    if mode == "elo" and not filters.get("side"):
        order.append("side!=json_extract(evidence,'$.winner')")
    query = "SELECT * FROM puzzle WHERE " + " AND ".join(terms) + " ORDER BY " + ",".join(order+["last_used","uses","id"]) + " LIMIT 8"
    return db.execute(query,args+tail).fetchall()


def preview(row, filters):
    result = dict(id=row["id"], question=json.loads(row["public"]), answer=json.loads(row["secret"]),
                  evidence=json.loads(row["evidence"]), uses=row["uses"], last=row["last_used"])
    if "evaluation" in filters:
        result.update(actual=row["tenths"]/10, delta=round(row["tenths"]/10-filters["evaluation"],1))
    return result


def search(data, check):
    mode = data.get("mode")
    filters = filters_for(mode,data.get("filters",{}))
    skip = data.get("skip",[])
    if not isinstance(skip,list) or len(skip)>100 or not all(isinstance(i,str) for i in skip):
        raise ValueError("Invalid candidate history.")
    with transaction(True) as db:
        check(db)
        if data.get("reject"):
            db.execute("UPDATE searches SET rejected=1 WHERE puzzle=?", (data["reject"],))
            audit(db,"reject",data["reject"])
        rows = matches(db,mode,filters,skip)
        offset = secrets.randbelow(3000)
    notice = ""
    if not rows and not data.get("recover"):
        if ENGINE.acquire(blocking=False):
            try:
                with transaction(True) as db:
                    check(db)
                    audit(db,"generate",mode)
                def enough():
                    with transaction() as db:
                        return bool(matches(db,mode,filters,skip))
                scan = 12000 if mode=="mate" else 4000
                generate(mode,filters,limit=500 if mode=="opening" else 100,scan=scan,
                         offset=offset, seconds=75, enough=enough)
            except FileNotFoundError:
                notice = "Install the local source samples and opening index."
            except (OSError, TimeoutError):
                notice = "Generation stopped. Check the local data and Stockfish configuration."
            finally:
                ENGINE.release()
        else:
            notice = "The engine is busy. Retry when the current analysis finishes."
    with transaction(True) as db:
        check(db)
        if data.get("recover"):
            rows = db.execute("SELECT * FROM puzzle WHERE id=? AND validated AND NOT practice AND mode=?",
                              (data["recover"],mode)).fetchall()
            filters = {}
        else:
            rows = matches(db,mode,filters,skip)
        alternatives = []
        if not rows and not data.get("recover"):
            relaxed = {}
            if mode == "elo" and "rating" in filters:
                relaxed = dict(rating=filters["rating"], range=2400)
            alternatives = matches(db,mode,relaxed,skip)
            if mode == "evaluation" and "evaluation" in filters:
                alternatives = matches(db, mode, {"evaluation": filters["evaluation"]}, skip, nearest=True)
            if alternatives:
                notice = notice or "No exact results. These validated alternatives are outside your filters."
        for row in rows:
            db.execute("INSERT INTO searches(mode,puzzle,filters) VALUES(?,?,?)", (mode,row["id"],json.dumps(filters)))
        history = [dict(r) for r in db.execute("SELECT * FROM searches WHERE mode=? ORDER BY id DESC LIMIT 50",(mode,))]
        audit(db,"preview",f"{mode} · {len(rows)} matches")
        return dict(candidates=[preview(row,filters) for row in rows], alternatives=[preview(row,filters) for row in alternatives], history=history,
                    notice=notice or ("" if rows else "No unused candidates found. Retry to scan another set of games or change the filters."))

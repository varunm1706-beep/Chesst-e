"""Opaque deals, server-side grading and edition-local statistics."""
import json
import math
import secrets
import time

import chess

from scripts.generate import DEPTH, analysis
from scripts.mates import follow
from .catalog import ENGINE
from .config import MODE_IDS
from .database import Conflict, ZONE, migrate, today, transaction
from .publishing import balanced, current, publish
from .scoring import grade


def distribution(db, edition, mine):
    counts = db.execute("""SELECT score,count(*) n FROM play WHERE edition=? AND step=6 AND score IS NOT NULL
                          GROUP BY score""",(edition,)).fetchall()
    n = sum(r["n"] for r in counts)
    bins = [0]*20
    for score, count in counts:
        bins[min(19,score//30)] += count
    average = sum(s*c for s,c in counts)/n
    def moment(power):
        return sum((s-average)**power*c for s,c in counts)/n
    sigma = math.sqrt(moment(2))
    # Suppress the overlay for sparse, skewed, heavy-tailed or poorly fitting populations.
    fit = False
    if n >= 40 and sigma > 0 and abs(moment(3)/sigma**3)<.75 and abs(moment(4)/sigma**4-3)<1:
        seen = 0
        fit = True
        for score,count in counts:
            cdf = .5*(1+math.erf((score-average)/(sigma*math.sqrt(2))))
            if max(abs(cdf-seen/n),abs(cdf-(seen+count)/n)) > 1.36/math.sqrt(n):
                fit = False
            seen += count
    rank = sum(c*(1 if s<mine else .5 if s==mine else 0) for s,c in counts)
    return dict(bins=bins,n=n,average=round(average,1),percentile=round(rank*100/n,1) if n>1 else None,
                deviation=sigma if fit else None)


def puzzle(db, uid):
    row = db.execute("SELECT public,secret FROM puzzle WHERE id=? AND validated=1",(uid,)).fetchone()
    if not row:
        raise LookupError("Puzzle unavailable.")
    return tuple(json.loads(x) for x in row)


def ticket(db, player, token):
    row = db.execute("SELECT * FROM play WHERE token=? AND player=?",(token,player)).fetchone()
    if not row:
        raise Conflict("This attempt is unavailable. Reload the round.")
    return row


def edition_for(db, play):
    return db.execute("SELECT * FROM edition WHERE id=?", (play["edition"],)).fetchone()


def public_round(db, play, edition):
    index = play["step"]
    done = index == len(MODE_IDS)
    question = None
    if not done:
        question = puzzle(db,json.loads(edition["slots"])[MODE_IDS[index]])[0]
        question["id"] = f"{play['token']}.{index}"
    return dict(date=play["day"], version=str(edition["version"]), timezone=str(ZONE), round=index,
                complete=done, results=json.loads(play["results"]),question=question,
                stats=distribution(db,edition["id"],play["score"]) if done else None)


class GameStore:
    def __init__(self):
        migrate()

    def overview(self, player):
        day = today()
        with transaction() as db:
            prior = db.execute("SELECT day date,score FROM play WHERE player=? AND day<? AND score IS NOT NULL ORDER BY day DESC LIMIT 1",
                               (player,day)).fetchone()
            play = db.execute("SELECT * FROM play WHERE player=? AND day=?",(player,day)).fetchone()
            data = public_round(db,play,edition_for(db,play)) if play else dict(
                date=day, timezone=str(ZONE), complete=False, results=[], round=0)
            ready = bool(play or current(db,day))
            if not ready:
                try:
                    balanced(db,day)
                    ready = True
                except LookupError:
                    pass
            return dict(**data,ready=ready,last=dict(prior) if prior else None)

    def daily(self, player, action=None, question_id="", answer=None):
        day = today()
        with transaction(True) as db:
            if action:
                token,_,step = question_id.partition(".")
                play = ticket(db,player,token)
                if not play["edition"] or step not in "012345" or len(step)!=1:
                    raise Conflict("Invalid round.")
            else:
                play = db.execute("SELECT * FROM play WHERE player=? AND day=?", (player,day)).fetchone()
                if not play:
                    edition = current(db,day)
                    if not edition:
                        edition = publish(db,day,balanced(db,day),"automatic selection")
                    token = secrets.token_urlsafe(24)
                    db.execute("INSERT INTO play(token,player,day,edition) VALUES(?,?,?,?)",
                               (token,player,day,edition["id"]))
                    play = ticket(db,player,token)
            edition = edition_for(db,play)
            index = play["step"]
            if action and int(step)>index:
                raise Conflict("Reload the current round.")
            if action and int(step)==index:
                results = json.loads(play["results"])
                if action == "answer" and len(results)==index:
                    uid = json.loads(edition["slots"])[MODE_IDS[index]]
                    results.append(grade(*puzzle(db,uid),answer))
                if action == "next":
                    if len(results)<=index:
                        raise Conflict("Submit a guess first.")
                    index += 1
                score = sum(r["points"] for r in results) if index==len(MODE_IDS) else None
                db.execute("UPDATE play SET step=?, results=?, score=? WHERE token=?",
                           (index,json.dumps(results),score,token))
                play = ticket(db,player,token)
            return public_round(db,play,edition)

    def practice(self, player, mode):
        if mode not in MODE_IDS:
            raise ValueError("Select a mode.")
        with transaction(True) as db:
            # Give each available level equal odds even when one has many more positions.
            rows = db.execute("""SELECT p.id,p.difficulty FROM puzzle p
                WHERE p.mode=? AND p.practice=1 AND p.validated=1 AND p.difficulty IS NOT NULL
                AND NOT EXISTS (SELECT 1 FROM play WHERE player=? AND practice_id=p.id)""",
                (mode, player))
            levels = {}
            for candidate in rows:
                levels.setdefault(candidate["difficulty"], []).append(candidate["id"])
            if not levels:
                raise LookupError("Preparing a new position. Please retry in a moment.")
            options = levels[secrets.choice(sorted(levels))]
            uid = options[secrets.randbelow(len(options))]
            token = secrets.token_urlsafe(24)
            db.execute("INSERT INTO play(token,player,practice_id) VALUES(?,?,?)",(token,player,uid))
            return dict(**puzzle(db,uid)[0],id=token)

    def check_practice(self, player, token, guess):
        with transaction(True) as db:
            deal = ticket(db,player,token)
            if not deal["practice_id"]:
                raise Conflict("Invalid practice deal.")
            if deal["step"]:
                return json.loads(deal["results"])[0]
            result = grade(*puzzle(db,deal["practice_id"]),guess)
            db.execute("UPDATE play SET step=1,results=? WHERE token=?", (json.dumps([result]),token))
            return result

    def explore(self, player, question_id, moves):
        token,_,index = question_id.partition(".")
        with transaction() as db:
            play = ticket(db,player,token)
            uid = play["practice_id"]
            if not uid:
                if index != str(MODE_IDS.index("mate")) or len(json.loads(play["results"])) <= int(index):
                    raise Conflict("Submit the mate distance first.")
                uid = json.loads(edition_for(db,play)["slots"])["mate"]
            elif not play["step"]:
                raise Conflict("Submit the mate distance first.")
            q,secret = puzzle(db,uid)
            if q["mode"] != "mate":
                raise Conflict("Select a mate puzzle.")
        if isinstance(moves,list) and len(moves)%2:
            for line in secret["solutions"]:
                if line[:len(moves)] == moves:
                    return dict(status="Optimal continuation",line=line[:len(moves)+1])
        if not ENGINE.acquire(blocking=False):
            raise Conflict("The engine is busy. Try again shortly.")
        try:
            with analysis() as engine:
                engine.deadline = time.monotonic()+20
                return follow(chess.Board(q["fen"]),moves,engine,DEPTH)
        except TimeoutError:
            raise Conflict("Analysis was inconclusive within the time limit. Try a different line.") from None
        finally:
            ENGINE.release()

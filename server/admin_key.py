"""Owner-only, interactive bootstrap. No key material is accepted on the command line."""
import argparse
import hashlib
import secrets
import sys
import time

from .database import audit, migrate, transaction


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def authenticate(db, key):
    row = db.execute("SELECT digest FROM credential").fetchone()
    if not row or not isinstance(key, str) or not secrets.compare_digest(row[0], digest(key)):
        audit(db, "login denied")
        return None
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    db.execute("DELETE FROM session WHERE expires<=?", (now,))
    db.execute("INSERT INTO session VALUES(?,?)", (digest(token), now + 3600))
    audit(db, "login")
    return token


def authorized(db, token):
    return db.execute("SELECT 1 FROM session WHERE digest=? AND expires>?",
                      (digest(token), time.time())).fetchone() is not None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("init", "rotate", "revoke"))
    action = parser.parse_args().action
    if action != "revoke" and not sys.stdout.isatty():
        parser.error("Use a private interactive terminal without output redirection.")
    migrate()
    with transaction(True) as db:
        exists = db.execute("SELECT 1 FROM credential").fetchone()
        if exists and action == "init":
            parser.error("Already initialized. Use rotate to issue a replacement.")
        if not exists and action != "init":
            parser.error("Run init first.")
        db.execute("DELETE FROM session")
        if action != "revoke":
            key = secrets.token_urlsafe(32)
            db.execute("INSERT OR REPLACE INTO credential VALUES(1,?)", (digest(key),))
        audit(db, action)
    if action != "revoke":
        print("Save this once in your password manager.\n" + key)


if __name__ == "__main__":
    main()

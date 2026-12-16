"""Read-only catalog coverage report for operators after offline ingestion."""
from server.database import transaction


if __name__ == "__main__":
    with transaction() as db:
        for row in db.execute("""
            SELECT mode,practice,difficulty,phase,side,label,mate,count(*) AS available
            FROM puzzle WHERE validated=1
            GROUP BY mode,practice,difficulty,phase,side,label,mate
            ORDER BY mode,practice,difficulty,phase,side,label,mate
        """):
            print(dict(row))

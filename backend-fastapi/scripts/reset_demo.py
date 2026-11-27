"""Nightly reset of the public portfolio demo (docs/DEMO.md).

Drops everything (the `public` and `horarios` schemas), re-creates the schema
with `alembic upgrade head` (which re-loads the shipped catalogs) and runs
`scripts/seed_demo.py`, so the demo starts every day from the same invented
data with dates around the new today.

Refuses to run unless DEMO_MODE=true is set in its environment, and refuses a
database that has users but not the demo Jefe (never wipe a real one). Run from
backend-fastapi/:

    DEMO_MODE=true DATABASE_URL=postgresql+psycopg://... python scripts/reset_demo.py
"""

import os
import subprocess
import sys
from pathlib import Path

from sqlalchemy import create_engine, inspect, text

sys.path.insert(0, str(Path(__file__).resolve().parent))

from seed_demo import EMAIL_MARCADOR, exigir_modo_demo

BACKEND = Path(__file__).resolve().parents[1]


def es_base_demo(url: str) -> bool:
    """True for an empty database or one holding the demo Jefe."""
    with create_engine(url).connect() as con:
        if not inspect(con).has_table("Usuarios"):
            return True
        if con.execute(text('select count(*) from "Usuarios"')).scalar_one() == 0:
            return True
        return (
            con.execute(
                text('select 1 from "Usuarios" where lower("Email") = :e'),
                {"e": EMAIL_MARCADOR},
            ).first()
            is not None
        )


def vaciar(url: str) -> None:
    with create_engine(url).begin() as con:
        con.execute(text("drop schema if exists horarios cascade"))
        con.execute(text("drop schema if exists public cascade"))
        con.execute(text("create schema public"))


def main() -> None:
    exigir_modo_demo("reset_demo")
    url = os.environ.get("DATABASE_URL", "")
    if not url:
        sys.exit("reset_demo: set DATABASE_URL")
    if not es_base_demo(url):
        sys.exit(
            "reset_demo: refusing: this database has users but is not a demo database"
        )
    vaciar(url)
    for paso in (["-m", "alembic", "upgrade", "head"], ["scripts/seed_demo.py"]):
        subprocess.run([sys.executable, *paso], cwd=BACKEND, check=True)
    print("reset_demo: done")


if __name__ == "__main__":
    main()

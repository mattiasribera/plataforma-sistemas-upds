"""Store each técnico's own running ticket number on public."Atenciones".

Upgrade (alembic/sql/0063_numero_tecnico/numero_tecnico.sql):
- adds "Atenciones"."NumeroTecnico" and backfills it per técnico in creation order
  ("CreatedAt", then "Id"), so a técnico's 124th ticket is 124;
- adds public."ContadoresTecnico" with each técnico's last number, seeded from the
  backfill, and a BEFORE INSERT trigger that takes the next one on every insert
  path. Numbers are never renumbered nor reused after a delete;
- makes the column NOT NULL and unique per ("UsuarioId", "NumeroTecnico").

Downgrade (down_numero_tecnico.sql) drops the trigger, function, constraint,
column and counter table.

Revision ID: 0063_numero_tecnico
Revises: 0062_horarios_por_modulo
Create Date: 2026-11-12
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0063_numero_tecnico"
down_revision: str | None = "0062_horarios_por_modulo"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0063_numero_tecnico"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053-0062: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("numero_tecnico.sql")


def downgrade() -> None:
    _run_sql("down_numero_tecnico.sql")

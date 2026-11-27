"""Developer flag on public."Usuarios" ("EsDeveloper").

Upgrade (alembic/sql/0064_usuario_developer/usuario_developer.sql):
- adds "Usuarios"."EsDeveloper" (default false);
- redefines horarios.fn_nivel_de so an active developer with a real role (never
  Invitado) gets every module at its nivel_maximo. The role is not changed, so
  the person still shows as Técnico; the frontend offers a switch between the
  plain view of their role and the full one.

Nobody gets the flag here: it is set by hand per person.

Downgrade (down_usuario_developer.sql) restores the 0042 resolver and drops the
column.

Revision ID: 0064_usuario_developer
Revises: 0063_numero_tecnico
Create Date: 2026-11-13
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0064_usuario_developer"
down_revision: str | None = "0063_numero_tecnico"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0064_usuario_developer"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053-0063: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("usuario_developer.sql")


def downgrade() -> None:
    _run_sql("down_usuario_developer.sql")

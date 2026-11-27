"""QA "Ver como": a developer's request can run as another role.

Upgrade (alembic/sql/0066_ver_como/ver_como.sql):
- adds horarios.fn_ver_como(): the transaction-local `app.rol_override` (set by
  FastAPI from the X-Ver-Como header), honoured only for an active developer;
- fn_rol_actual returns that rol first;
- fn_nivel_modulo resolves the session's level without the user while simulating
  (no developer flag, no exceptions, no CanViewDashboard layer), so every
  fn_puede_* predicate answers as a plain user of the simulated role.

Downgrade (down_ver_como.sql) restores fn_rol_actual (0021) and fn_nivel_modulo
(0042) and drops fn_ver_como.

Revision ID: 0066_ver_como
Revises: 0065_auditoria_developer
Create Date: 2026-11-13
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0066_ver_como"
down_revision: str | None = "0065_auditoria_developer"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0066_ver_como"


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
    _run_sql("ver_como.sql")


def downgrade() -> None:
    _run_sql("down_ver_como.sql")

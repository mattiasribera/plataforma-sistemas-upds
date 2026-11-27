"""Mark developer actions in the audit trail ("AuditoriaCambios"."EsDeveloper").

Upgrade (alembic/sql/0065_auditoria_developer/auditoria_developer.sql) adds the
column and marks the rows already written by today's developers. The audit
screen always lists marked rows, tagged as developer actions.

Downgrade drops the column.

Revision ID: 0065_auditoria_developer
Revises: 0064_usuario_developer
Create Date: 2026-11-13
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0065_auditoria_developer"
down_revision: str | None = "0064_usuario_developer"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0065_auditoria_developer"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053-0064: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("auditoria_developer.sql")


def downgrade() -> None:
    _run_sql("down_auditoria_developer.sql")

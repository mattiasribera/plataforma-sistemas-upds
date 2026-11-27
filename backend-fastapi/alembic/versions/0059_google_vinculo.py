"""Google account linking and the Invitado waiting flow (feature google-vincular-espera).

- public."Usuarios".GoogleSub (varchar 255, unique, nullable): the immutable Google account id
  (ID token `sub`) linked to the account; GoogleEmail (varchar 320): the Google email, shown only;
- avisos_tipo_check accepts `cuenta_en_espera` (an unknown Google account signed in as Invitado).
  The 0057 definition is kept in alembic/sql/0059_google_vinculo/avisos_tipo_check_0057.sql and
  restored by the downgrade.

The downgrade deletes the `cuenta_en_espera` avisos and drops both columns (links are lost).

Revision ID: 0059_google_vinculo
Revises: 0058_software_catalogo
Create Date: 2026-10-15
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0059_google_vinculo"
down_revision: str | None = "0058_software_catalogo"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0059_google_vinculo"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053-0058: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("google_vinculo.sql")


def downgrade() -> None:
    _run_sql("down_google_vinculo.sql")
    _run_sql("avisos_tipo_check_0057.sql")

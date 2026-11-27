"""Remove the Novedades feature (never used: 0 rows in prod, dev and the old Soporte prod).

Upgrade (alembic/sql/0060_quitar_novedades/quitar_novedades.sql):
- refuses to run when horarios.novedades or the legacy public."Novedades" holds
  rows, so nothing posted after the 2026-10-22 counts is lost silently;
- drops the legacy public."Novedades" (0016/0020) when present: the cutover
  script (app/services/migracion_soporte.py) no longer counts it;
- drops trg_novedades_aviso and fn_trg_aviso_novedad (0040), deletes the
  `novedad` avisos and removes that tipo from avisos_tipo_check;
- deletes the `novedades` permission module (0042): user overrides, role
  defaults and the modulos row;
- drops horarios.novedades (0025). Its photo folder `novedades` was never used.

Downgrade recreates both tables, the trigger, the module with the role
defaults seeded by 0042 and the 0059 avisos_tipo_check
(avisos_tipo_check_0059.sql). Deleted avisos and per-user overrides of the
module are not restored.

Revision ID: 0060_quitar_novedades
Revises: 0059_google_vinculo
Create Date: 2026-10-22
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0060_quitar_novedades"
down_revision: str | None = "0059_google_vinculo"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0060_quitar_novedades"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053-0059: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("quitar_novedades.sql")


def downgrade() -> None:
    _run_sql("avisos_tipo_check_0059.sql")
    _run_sql("down_quitar_novedades.sql")

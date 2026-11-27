"""Aviso `lab_sin_apertura` (feature lab-sin-apertura, B1).

- horarios.ambientes.alerta_sin_apertura (boolean, default false): per-lab opt-in;
- avisos_tipo_check accepts `lab_sin_apertura`. The 0051 definition is kept in
  alembic/sql/0055_lab_sin_apertura/avisos_tipo_check_0051.sql and restored by
  the downgrade;
- horarios.labs_sin_apertura_avisados(ambiente_id, fecha, turno): one warning per
  lab, La Paz date and turno;
- horarios.fn_avisar_labs_sin_apertura(p_momento): read-time check run from
  GET /avisos and /avisos/conteo (15-minute grace period).

The downgrade deletes the `lab_sin_apertura` avisos before restoring the check.

Revision ID: 0055_lab_sin_apertura
Revises: 0054_actas_devolucion
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0055_lab_sin_apertura"
down_revision: str | None = "0054_actas_devolucion"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0055_lab_sin_apertura"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053/0054: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("lab_sin_apertura.sql")


def downgrade() -> None:
    _run_sql("down_lab_sin_apertura.sql")
    _run_sql("avisos_tipo_check_0051.sql")

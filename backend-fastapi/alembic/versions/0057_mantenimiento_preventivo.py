"""Preventive maintenance plans (feature mantenimiento-preventivo, B5).

- horarios.mantenimiento_planes: a laboratorio or an office activo, a frequency in
  days and the denormalised `ultimo_en` (max realizado_en of its registros);
- horarios.mantenimiento_registros: each time it was done (manual or from a resolved
  lab `preventivo` ticket through trg_atenciones_mantenimiento);
- fn_mantenimiento_proximo / fn_mantenimiento_semaforo: due date and semáforo;
- avisos_tipo_check accepts `mantenimiento_vencido`. The 0055 definition is kept in
  alembic/sql/0057_mantenimiento_preventivo/avisos_tipo_check_0055.sql and restored
  by the downgrade;
- horarios.mantenimiento_avisados(plan_id, proximo) + fn_avisar_mantenimiento_vencido:
  read-time warning once per plan and due date (GET /avisos, /avisos/conteo).

The downgrade deletes the `mantenimiento_vencido` avisos before restoring the check.

Revision ID: 0057_mantenimiento_preventivo
Revises: 0056_guias_vinculadas
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0057_mantenimiento_preventivo"
down_revision: str | None = "0056_guias_vinculadas"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0057_mantenimiento_preventivo"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053-0056: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("mantenimiento_preventivo.sql")


def downgrade() -> None:
    _run_sql("down_mantenimiento_preventivo.sql")
    _run_sql("avisos_tipo_check_0055.sql")

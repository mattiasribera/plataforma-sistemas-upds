"""Key técnico/jefe schedules (public."Horarios") by academic module, not calendar month.

Upgrade (alembic/sql/0062_horarios_por_modulo/horarios_por_modulo.sql):
- creates public."PeriodosModulo" (Nombre, FechaInicio, FechaFin) with a CHECK on
  the dates and an exclusion constraint so module ranges never overlap;
- seeds the 13 modules of the Calendario Académico 2026 - Presencial (and the first
  2027 module);
- adds "Horarios"."PeriodoId" and backfills each (Mes, Anio) to the first module
  that starts in that month. It refuses to run when a row finds no module, so no
  schedule is lost;
- replaces the month key uq_Horarios_usuario_mes_anio_dia (0004) with
  uq_Horarios_usuario_periodo_dia and drops "Mes" and "Anio".

Downgrade (down_horarios_por_modulo.sql) puts back "Mes"/"Anio" from the month the
row's module starts in, the old unique key, and drops "PeriodoId" and the table.
It is lossy by design when two modules with schedules start in the same month, so it
refuses to run in that case instead of dropping rows.

Revision ID: 0062_horarios_por_modulo
Revises: 0061_semestral_editar_desde_hoy
Create Date: 2026-10-29
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0062_horarios_por_modulo"
down_revision: str | None = "0061_semestral_editar_desde_hoy"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0062_horarios_por_modulo"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053-0061: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("horarios_por_modulo.sql")


def downgrade() -> None:
    _run_sql("down_horarios_por_modulo.sql")

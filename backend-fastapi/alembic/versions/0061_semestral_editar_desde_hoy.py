"""Schema `horarios`: a running semestral is modified from today on.

Ports upstream ASIGNACION script 53 (08b9267): when rpc_guardar_asignacion edits
a semestral that already started, the past is not touched. If its class changes
(docente, materia, carrera, grupo or horarios) the original ends yesterday and a
new asignacion runs from today to fecha_fin; observacion / fecha_fin alone update
the same one; an ended semestral cannot be modified. SQL lives in
alembic/sql/0061_semestral_editar_desde_hoy; the downgrade restores the 0022
definition (asignaciones already split stay split).

Revision ID: 0061_semestral_editar_desde_hoy
Revises: 0060_quitar_novedades
Create Date: 2026-10-22
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0061_semestral_editar_desde_hoy"
down_revision: str | None = "0060_quitar_novedades"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0061_semestral_editar_desde_hoy"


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
    _run_sql("01_rpc_guardar_asignacion.sql")


def downgrade() -> None:
    _run_sql("down_01_rpc_guardar_asignacion.sql")

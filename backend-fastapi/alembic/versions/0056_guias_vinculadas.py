"""Guides linked to PC fallas and Soporte categories (feature guias-vinculadas, B3).

- horarios.guias.fallas_ids (bigint[], ids checked by the API against fallas_pc,
  max 20) and categorias_soporte (text[] within CATEGORIAS_VALIDAS, max 8);
- horarios.atenciones.guia_id and public."Atenciones"."GuiaId": the guide applied,
  FK to horarios.guias ON DELETE SET NULL.

No existing function or CHECK is replaced, so the downgrade only drops what it adds.

Revision ID: 0056_guias_vinculadas
Revises: 0055_lab_sin_apertura
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0056_guias_vinculadas"
down_revision: str | None = "0055_lab_sin_apertura"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0056_guias_vinculadas"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053/0054/0055: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("guias_vinculadas.sql")


def downgrade() -> None:
    _run_sql("down_guias_vinculadas.sql")

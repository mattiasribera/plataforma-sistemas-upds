"""Software dashboard over catalogue ids in lab tickets (feature software-catalogo, B4).

- horarios.fn_dashboard_software(p_desde, p_hasta): adapted from the upstream
  supabase scripts 49/50; counts `detalles.software_ids` of programas tickets (by
  `detalles.accion`) and of docente `instalar_programa` pedidos, one job per lote,
  plus the preventivo/correctivo totals. Guard: `equipo` editar OR `software` editar.

Nothing is replaced, so the downgrade only drops the new function.

Revision ID: 0058_software_catalogo
Revises: 0057_mantenimiento_preventivo
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0058_software_catalogo"
down_revision: str | None = "0057_mantenimiento_preventivo"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0058_software_catalogo"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053-0057: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("software_catalogo.sql")


def downgrade() -> None:
    _run_sql("down_software_catalogo.sql")

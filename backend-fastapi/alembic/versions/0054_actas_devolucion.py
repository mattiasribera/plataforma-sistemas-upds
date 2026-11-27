"""Return / withdrawal actas (feature actas-devolucion).

- horarios.actas.tipo (`entrega` | `devolucion`, default `entrega`): one shared
  ACTA-YYYY-NNN sequence for both.
- horarios.actas_items.estado_destino (`en_deposito` | `baja`, asset lines only;
  required for devolución, NULL for entrega: rule enforced by the API because the
  tipo lives in horarios.actas) and estado_anterior (snapshot on emit).
- activos_historial.origen accepts `acta_devolucion`; fn_trg_activos_historial
  takes it from the transaction-local acta context. The 0052 body is kept
  verbatim in alembic/sql/0054_actas_devolucion/fn_trg_activos_historial_0052.sql
  and restored by the downgrade.

The downgrade refuses while devolución actas or their history rows exist.

Revision ID: 0054_actas_devolucion
Revises: 0053_checklist_autoguardado
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0054_actas_devolucion"
down_revision: str | None = "0053_checklist_autoguardado"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0054_actas_devolucion"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048/0053: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("actas_devolucion.sql")
    _run_sql("fn_trg_activos_historial.sql")


def downgrade() -> None:
    _run_sql("down_actas_devolucion.sql")
    _run_sql("fn_trg_activos_historial_0052.sql")

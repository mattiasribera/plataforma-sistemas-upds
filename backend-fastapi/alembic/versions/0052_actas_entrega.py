"""Schema `horarios`: actas de entrega (delivery records) and inventory adjustments.

- fn_trg_insumo_minimo_aviso (AFTER UPDATE OF stock_minimo on insumos): raising
  the mínimo above the current stock sends the 'stock_bajo' aviso once, with
  the same re-arm semantics as a movement crossing; lowering never notifies.
- actas: numero ACTA-YYYY-NNN (NULL for a borrador, assigned on emit, kept
  when anulada), área, receptor, emisor, estado borrador/emitida/anulada with
  consistency checks, signature path/type; actas_correlativos (per La Paz
  year counter); actas_items (asset XOR insumo, snapshots filled on emit, the
  salida created on emit); insumos_movimientos.acta_id (SET NULL).
- fn_trg_acta_item_borrador_unico: an asset is in at most one borrador
  (asset row locked FOR UPDATE, LS409 -> 409).
- fn_trg_insumo_movimiento_inmutable is replaced so acta_id may only be
  nulled, like the other links; the 0051 body is restored on downgrade from
  orig_fn_trg_insumo_movimiento_inmutable.sql (pg_get_functiondef dump).
- activos_historial.acta_id (SET NULL) and origen acta_emision/acta_anulacion:
  fn_trg_activos_historial is replaced so the rows written while the
  transaction-local app.acta_id/app.acta_origen are set carry the acta; the
  0050 body is restored on downgrade from orig_fn_trg_activos_historial.sql
  and acta rows fall back to origen 'manual'.

Revision ID: 0052_actas_entrega
Revises: 0051_insumos
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0052_actas_entrega"
down_revision: str | None = "0051_insumos"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0052_actas_entrega"


def _run_sql(nombre: str) -> None:
    # Raw psycopg cursor, same as 0048: no placeholder parsing of "%" or ":".
    sql = (SQL_DIR / nombre).read_text(encoding="utf-8")
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql("actas.sql")


def downgrade() -> None:
    _run_sql("down_actas.sql")
    _run_sql("orig_fn_trg_insumo_movimiento_inmutable.sql")
    _run_sql("orig_fn_trg_activos_historial.sql")

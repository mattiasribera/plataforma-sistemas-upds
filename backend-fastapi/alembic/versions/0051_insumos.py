"""Schema `horarios`: insumos (consumables) with a movements ledger and stock alerts.

- insumos: catalogue (codigo unique and trimmed, nombre, tipo toner/cable/
  repuesto/periferico/otro, unidad unidad/metro/rollo/caja/paquete,
  stock_minimo >= 0, compatible_con, notas, activo for a soft hide).
- insumos_movimientos: immutable ledger. entrada/salida with cantidad > 0,
  ajuste signed (<> 0) with a required motivo; optional links to an área, an
  office asset (0050) and a Soporte ticket (SET NULL); usuario_id from
  app.usuario_id, por = fn_usuario_actual().
- v_insumos_stock: stock = entradas - salidas + ajustes; bajo_minimo when an
  active insumo with stock_minimo > 0 is below it.
- fn_trg_insumo_movimiento (BEFORE INSERT) locks the insumo row FOR UPDATE, so
  concurrent salidas serialize, and refuses a salida above the stock with
  SQLSTATE 'LS409' (409 in the API). Only an ajuste can take it below zero.
- fn_trg_insumo_stock_bajo (AFTER INSERT): a crossing from >= mínimo to
  < mínimo sends one 'stock_bajo' aviso to the admins (fn_avisar); a restock
  re-arms it. avisos_tipo_check widened.
- fn_trg_insumo_movimiento_inmutable: UPDATE may only null the link columns
  (ON DELETE SET NULL); DELETE only with app.purga_insumos = '1' (maintenance).

No existing function body is replaced; the downgrade deletes the 'stock_bajo'
avisos and restores the 0048 avisos_tipo_check list.

Revision ID: 0051_insumos
Revises: 0050_activos_oficina
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0051_insumos"
down_revision: str | None = "0050_activos_oficina"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0051_insumos"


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
    _run_sql("insumos.sql")


def downgrade() -> None:
    _run_sql("down_insumos.sql")

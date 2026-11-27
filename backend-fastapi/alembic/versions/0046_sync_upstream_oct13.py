"""Upstream sync 2026-10-13 (franconex/ASIGNACION_DE-HORARIOS, scripts 42-52).

Feature doc: odd/tasks/sync-upstream-2026-10-13.md. Every part lives in
alembic/sql/0046_sync_upstream_oct13/ and runs in order; the downgrade runs
the `down_*` files in reverse order.

- S3 (script 48): horarios.software gains tipo (programa | iso), categoria,
  version and notas; the licencia CHECK becomes the union of ours (gratuita,
  mixta, paga) and upstream's (educativa, suscripcion, comercial, sin_licencia,
  por_verificar). The real catalogue (81 programs, 44 ISOs) and the 332 lab
  installs are seeded idempotently (existing names are never rewritten).
  Downgrade: removes the seeded rows that are still exactly as seeded and not
  referenced by a PC state, then fails loudly if any row still uses a new
  licencia value, instead of rewriting data. Not ported: laboratorio_software,
  fn_trg_ticket_software (dropped upstream in 51) and fn_dashboard_software.
- S1 (script 42): horarios.fn_cedidos_por_reubicacion(p_desde) lists every
  relocated class day as a ceded lab (who leaves, where to, who comes).
- S1 (script 44): a shift-close photo lasts 30 days (fn_trg_reporte_foto);
  existing photos are extended. The downgrade restores the previous body
  verbatim (*_0045.sql files, pg_get_functiondef dumps) but keeps the
  extended expiry dates.
- S2 (scripts 45-47, net state after 47): periodos_competencia,
  fn_unidad_ticket (open/close lab = 1 ticket per lote), fn_ranking_competencia
  (tickets, not points), fn_inicio_periodo_actual, fn_competencia_actual,
  fn_cerrar_periodo, fn_deshacer_ultimo_periodo (seeing: `desempeno` ver;
  closing/undoing: `equipo` editar). fn_dashboard_operacion is OUR 0045 body
  (escaladas, devueltos) plus upstream's deltas; the downgrade restores the
  0045 body verbatim (fn_dashboard_operacion_0045.sql).

Revision ID: 0046_sync_upstream_oct13
Revises: 0045_puente_lab_soporte
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0046_sync_upstream_oct13"
down_revision: str | None = "0045_puente_lab_soporte"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0046_sync_upstream_oct13"

UPGRADE: tuple[str, ...] = (
    "s3_software.sql",
    "s3_software_seed_data.sql",
    "s3_software_seed.sql",
    "s1_cedidos.sql",
    "s1_fotos_30_dias.sql",
    "s2_competencia.sql",
    "s2_dashboard_operacion.sql",
)
# Already in reverse order of UPGRADE.
DOWNGRADE: tuple[str, ...] = (
    "fn_dashboard_operacion_0045.sql",
    "down_s2_competencia.sql",
    "fn_trg_reporte_foto_0045.sql",
    "down_s1_cedidos.sql",
    "s3_software_seed_data.sql",
    "down_s3_software.sql",
)


def _run_sql(sql: str) -> None:
    # Raw psycopg cursor, same as 0021/0022/0045: no placeholder parsing of "%" or ":".
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def _run_file(name: str) -> None:
    _run_sql((SQL_DIR / name).read_text(encoding="utf-8"))


def upgrade() -> None:
    for name in UPGRADE:
        _run_file(name)


def downgrade() -> None:
    for name in DOWNGRADE:
        _run_file(name)

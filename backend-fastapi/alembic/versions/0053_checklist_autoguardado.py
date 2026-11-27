"""Autosaved draft of the open/close lab checklist (feature checklist-autoguardado).

- horarios.lab_checklists.estado (`borrador` | `confirmado`, default `confirmado`
  so existing rows and the full-form path are unchanged); `atencion_id` is NULL
  only while a draft; a draft needs its lab and author; one draft per (lab, La Paz
  day, turno, tipo, author).
- fn_trg_lab_checklist_ticket: a draft (no ticket yet) keeps its own lab, tipo and
  turno and takes today's La Paz day; with a ticket it behaves as in 0038. The
  previous body is kept verbatim in
  alembic/sql/0053_checklist_autoguardado/fn_trg_lab_checklist_ticket_0052.sql and
  restored by the downgrade.
- Unique index on horarios.atenciones (detalles->>'respuesta_id') for tickets born
  from a checklist answer: confirming twice never creates a second ticket.

The downgrade drops the drafts (they only exist with this revision).

Revision ID: 0053_checklist_autoguardado
Revises: 0052_actas_entrega
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0053_checklist_autoguardado"
down_revision: str | None = "0052_actas_entrega"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0053_checklist_autoguardado"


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
    _run_sql("checklist_autoguardado.sql")
    _run_sql("fn_trg_lab_checklist_ticket.sql")


def downgrade() -> None:
    _run_sql("fn_trg_lab_checklist_ticket_0052.sql")
    _run_sql("down_checklist_autoguardado.sql")

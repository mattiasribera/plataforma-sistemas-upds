"""Schema `horarios`: "abrir lab" and "cerrar lab" ticket tipos.

Ported from franconex/ASIGNACION_DE-HORARIOS@3c77e6e (script
40_ticket_abrir_cerrar_lab.sql): `atenciones.tipo` also accepts
'apertura_lab' and 'cierre_lab'. The client creates one ticket per active PC
of the lab, joined by the same `lote`, like the other multi-PC tickets.

Upstream script 39 (real PCs and capacity of LAB-01..LAB-10) is catalog data
and is not loaded here; see odd/tasks/upstream-sync-2026-10-10.md.

Revision ID: 0030_horarios_ticket_abrir_lab
Revises: 0029_horarios_migracion_origen
Create Date: 2026-10-10
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0030_horarios_ticket_abrir_lab"
down_revision: str | None = "0029_horarios_migracion_origen"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TIPOS = (
    "'docente', 'programas', 'preventivo', 'correctivo', 'personal', 'cambio_estado'"
)

UPGRADE = f"""
ALTER TABLE horarios.atenciones DROP CONSTRAINT atenciones_tipo_check;
ALTER TABLE horarios.atenciones ADD CONSTRAINT atenciones_tipo_check
  CHECK (tipo IN ({_TIPOS}, 'apertura_lab', 'cierre_lab'));
"""

# Downgrade drops the lab tickets first: the old check cannot hold them.
DOWNGRADE = f"""
DELETE FROM horarios.atenciones WHERE tipo IN ('apertura_lab', 'cierre_lab');
ALTER TABLE horarios.atenciones DROP CONSTRAINT atenciones_tipo_check;
ALTER TABLE horarios.atenciones ADD CONSTRAINT atenciones_tipo_check
  CHECK (tipo IN ({_TIPOS}));
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

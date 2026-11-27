"""Schema `horarios`: an asignación links its docente to the materia.

Ported from franconex/ASIGNACION_DE-HORARIOS@f6f0223 (script
37_docente_materias_automatico.sql): trigger trg_asignacion_docente_materia
adds (docente_id, materia_id) to docente_materias after each insert, or update
of docente/materia, on asignaciones (also for bulk loads). The Angular
asignación form keeps its own vincularDocente call, which also links the
facultad.

Revision ID: 0033_horarios_docente_materia
Revises: 0032_horarios_catalogos_reales
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0033_horarios_docente_materia"
down_revision: str | None = "0032_horarios_catalogos_reales"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
CREATE FUNCTION horarios.fn_trg_asignacion_docente_materia() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  insert into horarios.docente_materias (docente_id, materia_id)
  values (new.docente_id, new.materia_id)
  on conflict do nothing;
  return new;
end $$;

CREATE TRIGGER trg_asignacion_docente_materia
  AFTER INSERT OR UPDATE OF docente_id, materia_id ON horarios.asignaciones
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_asignacion_docente_materia();
"""

DOWNGRADE = r"""
DROP TRIGGER trg_asignacion_docente_materia ON horarios.asignaciones;
DROP FUNCTION horarios.fn_trg_asignacion_docente_materia();
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

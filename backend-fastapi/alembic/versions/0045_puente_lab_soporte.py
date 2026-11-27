"""Lab -> Soporte escalation bridge (feature soporte-pendientes, T5).

- avisos.tipo gains 'escalado_soporte' (the técnico a lab ticket was escalated to)
  and 'devuelto_lab' (Soporte sent it back: its auxiliar and the encargados).
- fn_trg_atencion_escalada (BEFORE UPDATE on horarios.atenciones): while a
  pending public."Atenciones" row links the lab ticket (AtencionLabId), it can
  not be closed (estado -> resuelto, or a new solucion) from the lab screens;
  only the Soporte resolver closes it, setting the transaction-local flag
  `app.cierre_soporte = '1'`. Raises SQLSTATE 'LS409' (the API maps it to 409).
- fn_dashboard_operacion: escalated lab tickets are not the auxiliar's
  `resueltos`; they are counted as `escaladas` (per auxiliar and in kpis).
  The previous body is kept verbatim in
  alembic/sql/0045_puente_lab_soporte/fn_dashboard_operacion_0044.sql and is
  restored by the downgrade.

Revision ID: 0045_puente_lab_soporte
Revises: 0044_soporte_pendientes
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0045_puente_lab_soporte"
down_revision: str | None = "0044_soporte_pendientes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0045_puente_lab_soporte"

UPGRADE = r"""
ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN
  ('atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento',
   'escalado_soporte', 'devuelto_lab'));

CREATE FUNCTION horarios.fn_trg_atencion_escalada() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  if coalesce(current_setting('app.cierre_soporte', true), '') = '1' then
    return new;
  end if;
  if (new.estado = 'resuelto' and old.estado is distinct from 'resuelto')
     or (new.solucion is not null and new.solucion is distinct from old.solucion) then
    if exists (select 1 from public."Atenciones" s
                where s."AtencionLabId" = new.id and s."Estado" = 'pendiente') then
      raise exception 'Escalado a Soporte: se cierra desde Pendientes de Soporte.'
        using errcode = 'LS409';
    end if;
  end if;
  return new;
end $$;

CREATE TRIGGER trg_atenciones_escalada
  BEFORE UPDATE OF estado, solucion ON horarios.atenciones
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_atencion_escalada();
"""

DOWNGRADE = r"""
DROP TRIGGER trg_atenciones_escalada ON horarios.atenciones;
DROP FUNCTION horarios.fn_trg_atencion_escalada();

DELETE FROM horarios.avisos WHERE tipo IN ('escalado_soporte', 'devuelto_lab');
ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN
  ('atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento'));
"""


def _run_sql(sql: str) -> None:
    # Raw psycopg cursor, same as 0021/0022: no placeholder parsing of "%" or ":".
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql(UPGRADE)
    _run_sql((SQL_DIR / "fn_dashboard_operacion.sql").read_text(encoding="utf-8"))


def downgrade() -> None:
    _run_sql(
        (SQL_DIR / "fn_dashboard_operacion_0044.sql").read_text(encoding="utf-8")
    )
    _run_sql(DOWNGRADE)

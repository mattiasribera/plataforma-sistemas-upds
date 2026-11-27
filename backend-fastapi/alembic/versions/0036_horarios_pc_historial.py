"""Schema `horarios`: full state history of the lab PCs (ficha de PC, P1).

`ambiente_pcs` only keeps the last state change (estado_por/en/detalle). This
adds `pc_estado_historial`, one row per state change, written by the AFTER
trigger trg_ambiente_pcs_historial, so every path is captured without touching
the RPCs:

- rpc_cambiar_estado_pcs (croquis, "Cambiar estado") -> origen 'manual', linked
  to the 'cambio_estado' ticket it inserted in the same transaction (if any);
- rpc_registrar_reparaciones (correctivo ticket) -> origen 'ticket', linked to
  the correctivo ticket;
- rpc_resolver_baja (approved request, it calls rpc_cambiar_estado_pcs) and any
  baja that closes a pending request -> origen 'baja', linked to the request;
- INSERT (new PC, fn_generar_pcs) -> origen 'alta' with no previous state;
- anything else (direct SQL by the owner, trigger bypassed) -> origen 'sistema'.
The ticket is found by `creado_en = now()`: the RPCs insert it in the same
transaction, right before the update, and now() is the transaction start.

Backfill (origen 'migrado'): past correctivo tickets with estado_anterior ->
estado_final, past 'cambio_estado' tickets (their description is
'<etiqueta>: <Antes> → <Después>'), then one row per PC with its current state
from estado_por/en/detalle (or the baja fields), skipped when the newest
backfilled transition already ends in that state.

Revision ID: 0036_horarios_pc_historial
Revises: 0035_horarios_fuera_de_turno
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0036_horarios_pc_historial"
down_revision: str | None = "0035_horarios_fuera_de_turno"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
CREATE TABLE horarios.pc_estado_historial (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pc_id bigint NOT NULL
        REFERENCES horarios.ambiente_pcs(id) ON DELETE CASCADE,
    estado_anterior text,
    estado_nuevo text NOT NULL,
    detalle text,
    por uuid REFERENCES horarios.perfiles(id) ON DELETE SET NULL,
    en timestamptz NOT NULL DEFAULT now(),
    origen text NOT NULL,
    atencion_id bigint REFERENCES horarios.atenciones(id) ON DELETE SET NULL,
    solicitud_baja_id bigint
        REFERENCES horarios.solicitudes_baja(id) ON DELETE SET NULL,
    CONSTRAINT pc_estado_historial_estados_check CHECK (
        estado_nuevo IN ('operativa', 'inactiva', 'mantenimiento', 'baja')
        AND (estado_anterior IS NULL
             OR estado_anterior IN ('operativa', 'inactiva', 'mantenimiento', 'baja'))),
    CONSTRAINT pc_estado_historial_origen_check CHECK (
        origen IN ('alta', 'manual', 'ticket', 'baja', 'sistema', 'migrado')),
    CONSTRAINT pc_estado_historial_detalle_check CHECK (
        detalle IS NULL OR char_length(detalle) <= 1000)
);
COMMENT ON TABLE horarios.pc_estado_historial IS
  'Every state change of a lab PC (trigger trg_ambiente_pcs_historial).';
CREATE INDEX pc_estado_historial_pc_idx
  ON horarios.pc_estado_historial (pc_id, en DESC, id DESC);
CREATE INDEX pc_estado_historial_por_idx ON horarios.pc_estado_historial (por);
CREATE INDEX pc_estado_historial_atencion_idx
  ON horarios.pc_estado_historial (atencion_id);
CREATE INDEX pc_estado_historial_solicitud_idx
  ON horarios.pc_estado_historial (solicitud_baja_id);

CREATE FUNCTION horarios.fn_trg_pc_estado_historial() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_origen    text;
  v_atencion  bigint;
  v_tipo      text;
  v_solicitud bigint;
  v_detalle   text;
  v_por       uuid := horarios.fn_usuario_actual();
begin
  if tg_op = 'INSERT' then
    v_origen := 'alta';
    v_detalle := new.motivo_baja;
  else
    if new.estado is not distinct from old.estado then
      return null;
    end if;
    -- The RPCs insert their ticket in this same transaction, before the update.
    select a.id, a.tipo into v_atencion, v_tipo
      from horarios.atenciones a
     where a.pc_id = new.id
       and a.tipo in ('correctivo', 'cambio_estado')
       and a.creado_en = now()
     order by a.id desc
     limit 1;
    if new.estado = 'baja' then
      select s.id into v_solicitud
        from horarios.solicitudes_baja s
       where s.pc_id = new.id and s.estado = 'pendiente';
    end if;
    v_origen := case
      when v_solicitud is not null then 'baja'
      when v_tipo = 'correctivo' then 'ticket'
      when current_setting('app.cambio_estado_pc', true) = '1' then 'manual'
      else 'sistema'
    end;
    if new.estado_en is distinct from old.estado_en then
      v_detalle := coalesce(new.estado_detalle, new.motivo_baja);
      v_por := coalesce(v_por, new.estado_por);
    else
      v_detalle := new.motivo_baja;
    end if;
  end if;
  insert into horarios.pc_estado_historial
         (pc_id, estado_anterior, estado_nuevo, detalle, por, origen,
          atencion_id, solicitud_baja_id)
  values (new.id, case when tg_op = 'UPDATE' then old.estado end, new.estado,
          left(v_detalle, 1000), v_por, v_origen, v_atencion, v_solicitud);
  return null;
end $$;

CREATE TRIGGER trg_ambiente_pcs_historial
  AFTER INSERT OR UPDATE OF estado ON horarios.ambiente_pcs
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_pc_estado_historial();

-- Backfill 1: correctivo tickets that carry a transition.
INSERT INTO horarios.pc_estado_historial
       (pc_id, estado_anterior, estado_nuevo, detalle, por, en, origen, atencion_id)
SELECT a.pc_id, a.estado_anterior, a.estado_final,
       left(coalesce(nullif(a.solucion, ''), a.detalles ->> 'diagnostico',
                     a.descripcion), 1000),
       coalesce(a.resuelto_por, a.auxiliar_id), a.creado_en, 'migrado', a.id
  FROM horarios.atenciones a
 WHERE a.tipo = 'correctivo' AND a.pc_id IS NOT NULL
   AND a.estado_anterior IS NOT NULL AND a.estado_final IS NOT NULL
   AND a.estado_anterior <> a.estado_final;

-- Backfill 2: 'cambio_estado' tickets ('<etiqueta>: <Antes> → <Después>').
WITH t(texto, estado) AS (
  VALUES ('Activa', 'operativa'), ('Inactiva', 'inactiva'),
         ('Mantenimiento', 'mantenimiento'), ('De baja', 'baja')
), c AS (
  SELECT a.*, regexp_match(a.descripcion,
           ': (Activa|Inactiva|Mantenimiento|De baja) → '
           '(Activa|Inactiva|Mantenimiento|De baja)$') AS m
    FROM horarios.atenciones a
   WHERE a.tipo = 'cambio_estado' AND a.pc_id IS NOT NULL
)
INSERT INTO horarios.pc_estado_historial
       (pc_id, estado_anterior, estado_nuevo, detalle, por, en, origen, atencion_id)
SELECT c.pc_id, ta.estado, td.estado, left(c.solucion, 1000),
       coalesce(c.resuelto_por, c.auxiliar_id), c.creado_en, 'migrado', c.id
  FROM c
  JOIN t ta ON ta.texto = c.m[1]
  JOIN t td ON td.texto = c.m[2]
 WHERE c.m IS NOT NULL AND ta.estado <> td.estado;

-- Backfill 3: the current state of every PC, unless already its last transition.
INSERT INTO horarios.pc_estado_historial
       (pc_id, estado_anterior, estado_nuevo, detalle, por, en, origen)
SELECT p.id, NULL, p.estado,
       left(coalesce(p.estado_detalle, p.motivo_baja), 1000),
       coalesce(p.estado_por, p.baja_por),
       coalesce(p.estado_en, p.baja_en, p.creado_en), 'migrado'
  FROM horarios.ambiente_pcs p
 WHERE coalesce((SELECT h.estado_nuevo FROM horarios.pc_estado_historial h
                  WHERE h.pc_id = p.id ORDER BY h.en DESC, h.id DESC LIMIT 1), '')
       <> p.estado;
"""

DOWNGRADE = r"""
DROP TRIGGER IF EXISTS trg_ambiente_pcs_historial ON horarios.ambiente_pcs;
DROP FUNCTION IF EXISTS horarios.fn_trg_pc_estado_historial();
DROP TABLE IF EXISTS horarios.pc_estado_historial;
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

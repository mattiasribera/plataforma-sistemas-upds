"""Schema `horarios`: expirations tracking (vencimientos) with bell warnings.

- vencimientos: what expires (licencia, certificado, garantia, contrato,
  dominio, otro): nombre, proveedor, fecha_vencimiento, renovacion_automatica,
  costo + moneda (default BOB), responsable_id (Usuarios.Id), optional lab
  (ambiente_id), notas, archivado; creado/actualizado por (perfil) y en.
  Audited by the generic catalogue trigger (fn_trg_auditar_catalogo, 0041).
- vencimientos_renovaciones: history of renewals (fecha_anterior ->
  fecha_nueva, costo, nota, por, en). An item with renewals cannot be deleted
  (archive it instead): the API refuses and the FK restricts.
- fn_dias_para_vencer(fecha): days left, La Paz date (negative = expired).
  fn_tramo_vencimiento(dias): vencido / en_7 / en_15 / en_30 / mas_adelante.
- Warnings: no scheduler. fn_avisar_vencimientos() runs when the bell reads
  `/avisos` (and `/avisos/conteo`): for the session user, when they reach
  vencimientos >= ver, it inserts one aviso (tipo `vencimiento`) per active
  item in the 30/15/7-day or expired window they were not warned about yet.
  vencimientos_avisados remembers (item, fecha_vencimiento, umbral, perfil),
  so each threshold warns once per item and expiry date; a renewal (new
  fecha) starts a new cycle. Only the tightest window applies (an item
  created 5 days ahead warns once, at 7). Each aviso links to
  `/vencimientos?id=<item>`; the API uses that link to mark an item's warnings
  read (every user) when it is renewed, archived, deleted or its date changes,
  and clears its vencimientos_avisados rows so the next cycle warns again.
- Permission module `vencimientos` (orden 19, next to usuarios): admin (Jefe)
  editar, every other role sin_acceso; per-user exceptions as usual.

Revision ID: 0043_horarios_vencimientos
Revises: 0042_horarios_permisos
Create Date: 2026-10-12
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0043_horarios_vencimientos"
down_revision: str | None = "0042_horarios_permisos"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
CREATE TABLE horarios.vencimientos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN
    ('licencia', 'certificado', 'garantia', 'contrato', 'dominio', 'otro')),
  nombre text NOT NULL CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 150),
  proveedor text CHECK (proveedor IS NULL OR char_length(proveedor) <= 150),
  fecha_vencimiento date NOT NULL,
  renovacion_automatica boolean NOT NULL DEFAULT false,
  costo numeric(12, 2) CHECK (costo IS NULL OR costo >= 0),
  moneda text NOT NULL DEFAULT 'BOB' CHECK (moneda ~ '^[A-Z]{3}$'),
  responsable_id integer REFERENCES public."Usuarios" ("Id") ON DELETE SET NULL,
  ambiente_id bigint REFERENCES horarios.ambientes (id) ON DELETE SET NULL,
  notas text CHECK (notas IS NULL OR char_length(notas) <= 2000),
  archivado boolean NOT NULL DEFAULT false,
  creado_por uuid DEFAULT horarios.fn_usuario_actual()
    REFERENCES horarios.perfiles (id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_por uuid REFERENCES horarios.perfiles (id) ON DELETE SET NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE horarios.vencimientos IS
  'Licences, certificates, warranties, contracts, domains... that expire (module vencimientos).';
CREATE INDEX vencimientos_fecha_idx ON horarios.vencimientos (archivado, fecha_vencimiento);

CREATE TABLE horarios.vencimientos_renovaciones (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vencimiento_id bigint NOT NULL REFERENCES horarios.vencimientos (id) ON DELETE RESTRICT,
  fecha_anterior date NOT NULL,
  fecha_nueva date NOT NULL CHECK (fecha_nueva > fecha_anterior),
  costo numeric(12, 2) CHECK (costo IS NULL OR costo >= 0),
  nota text CHECK (nota IS NULL OR char_length(nota) <= 500),
  renovado_por uuid DEFAULT horarios.fn_usuario_actual()
    REFERENCES horarios.perfiles (id) ON DELETE SET NULL,
  renovado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vencimientos_renovaciones_item_idx
  ON horarios.vencimientos_renovaciones (vencimiento_id, renovado_en DESC);

CREATE TABLE horarios.vencimientos_avisados (
  vencimiento_id bigint NOT NULL REFERENCES horarios.vencimientos (id) ON DELETE CASCADE,
  fecha_vencimiento date NOT NULL,
  umbral smallint NOT NULL CHECK (umbral IN (0, 7, 15, 30)),
  destinatario_id uuid NOT NULL REFERENCES horarios.perfiles (id) ON DELETE CASCADE,
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (vencimiento_id, fecha_vencimiento, umbral, destinatario_id)
);
COMMENT ON TABLE horarios.vencimientos_avisados IS
  'Which expiry warning (umbral 30/15/7 days, 0 = expired) each perfil already got.';

CREATE FUNCTION horarios.fn_trg_vencimiento_actualizado() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  new.actualizado_en := now();
  new.actualizado_por := horarios.fn_usuario_actual();
  return new;
end $$;

CREATE TRIGGER trg_vencimientos_actualizado BEFORE UPDATE ON horarios.vencimientos
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_vencimiento_actualizado();
CREATE TRIGGER trg_auditar_vencimientos
  AFTER INSERT OR UPDATE OR DELETE ON horarios.vencimientos
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_auditar_catalogo('id', '');

CREATE FUNCTION horarios.fn_dias_para_vencer(p_fecha date) RETURNS integer
    LANGUAGE sql STABLE
    AS $$
  select p_fecha - (now() at time zone 'America/La_Paz')::date;
$$;

CREATE FUNCTION horarios.fn_tramo_vencimiento(p_dias integer) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select case when p_dias < 0 then 'vencido'
              when p_dias <= 7 then 'en_7'
              when p_dias <= 15 then 'en_15'
              when p_dias <= 30 then 'en_30'
              else 'mas_adelante' end;
$$;

ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN
  ('atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento'));

-- Warn the session user about items entering a window; idempotent, cheap.
CREATE FUNCTION horarios.fn_avisar_vencimientos() RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_perfil uuid := horarios.fn_usuario_actual();
  v_total integer;
begin
  if v_perfil is null or not horarios.fn_puede('vencimientos', 'ver') then
    return 0;
  end if;
  with pendientes as (
    select v.id, v.nombre, v.proveedor, v.fecha_vencimiento, d.dias,
           case when d.dias < 0 then 0 when d.dias <= 7 then 7
                when d.dias <= 15 then 15 else 30 end as umbral
      from horarios.vencimientos v,
           lateral (select horarios.fn_dias_para_vencer(v.fecha_vencimiento) as dias) d
     where not v.archivado and d.dias <= 30
  ), nuevos as (
    insert into horarios.vencimientos_avisados
      (vencimiento_id, fecha_vencimiento, umbral, destinatario_id)
    select p.id, p.fecha_vencimiento, p.umbral, v_perfil from pendientes p
    on conflict do nothing
    returning vencimiento_id
  )
  insert into horarios.avisos (destinatario_id, tipo, titulo, enlace)
  select v_perfil, 'vencimiento',
         left(case when p.dias < 0 then 'Vencido el ' || to_char(p.fecha_vencimiento, 'DD/MM/YYYY')
                   when p.dias = 0 then 'Vence hoy'
                   when p.dias = 1 then 'Vence mañana'
                   else 'Vence en ' || p.dias || ' días ('
                        || to_char(p.fecha_vencimiento, 'DD/MM/YYYY') || ')' end
              || ': ' || p.nombre || coalesce(' — ' || p.proveedor, ''), 200),
         '/vencimientos?id=' || p.id
    from pendientes p join nuevos n on n.vencimiento_id = p.id;
  get diagnostics v_total = row_count;
  return v_total;
end $$;
"""

DOWNGRADE = r"""
DROP FUNCTION horarios.fn_avisar_vencimientos();
DELETE FROM horarios.avisos WHERE tipo = 'vencimiento';
ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN
  ('atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad'));
DROP FUNCTION horarios.fn_tramo_vencimiento(integer);
DROP FUNCTION horarios.fn_dias_para_vencer(date);
DROP TABLE horarios.vencimientos_avisados;
DROP TABLE horarios.vencimientos_renovaciones;
DROP TABLE horarios.vencimientos;
DROP FUNCTION horarios.fn_trg_vencimiento_actualizado();
DELETE FROM horarios.auditoria_catalogos WHERE tabla = 'vencimientos';
DELETE FROM horarios.permisos_usuario WHERE modulo = 'vencimientos';
DELETE FROM horarios.permisos_rol WHERE modulo = 'vencimientos';
DELETE FROM horarios.modulos WHERE codigo = 'vencimientos';
"""

MODULO = r"""
INSERT INTO horarios.modulos (codigo, etiqueta, nivel_maximo, orden)
VALUES ('vencimientos', 'Vencimientos', 'editar', 19);
INSERT INTO horarios.permisos_rol (rol, modulo, nivel) VALUES
  ('admin', 'vencimientos', 'editar'),
  ('encargado', 'vencimientos', 'sin_acceso'),
  ('auxiliar', 'vencimientos', 'sin_acceso'),
  ('tecnico', 'vencimientos', 'sin_acceso'),
  ('decano', 'vencimientos', 'sin_acceso');
"""


def upgrade() -> None:
    op.execute(MODULO)
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

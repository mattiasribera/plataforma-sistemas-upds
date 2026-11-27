"""Schema `horarios`: office assets (activos) with history; modules inventario/actas.

- activos: one office IT asset (pc, laptop, impresora, multifuncional, proyector,
  monitor, red, ups, otro) tied to a Soporte área (public."Areas"): unique
  codigo_activo (trimmed, 1..40), unique numero_serie when set, marca/modelo,
  responsable/ubicacion (free text), estado (operativo, mantenimiento,
  en_deposito, baja), fecha_compra/garantia_hasta, ip (inet), mac (same check
  as ambiente_pcs, 0037), notas, created_at/updated_at. The BEFORE trigger
  trims codigo/serie and moves updated_at (fn_set_actualizado_en writes
  actualizado_en, so it does not fit).
- activos_historial: modelled on pc_estado_historial (0036). The AFTER trigger
  writes `alta` on INSERT and one row per changed field among estado, area
  (valor_* = Areas.Id as text; detalle snapshots the names) and responsable.
  Attribution: `por` = fn_usuario_actual() (perfil), `usuario_id` = the
  Usuarios.Id in app.usuario_id, so Soporte técnicos are attributed even
  without a perfil. origen: the transaction setting app.origen_activo
  ('importacion' for the CSV import) wins; else `alta` on insert, `manual` with
  a session user and `sistema` without one (direct SQL).
- public."Atenciones"."ActivoId" and horarios.vencimientos.activo_id: optional
  links to an asset, SET NULL when the asset is deleted (the API only deletes
  unreferenced assets). fn_avisar_vencimientos is unchanged: linked warranty
  rows warn like any other item.
- Permission modules `inventario` (orden 20) and `actas` (orden 21, used by a
  later change), both capped at editar: admin (Jefe) and tecnico editar,
  encargado/auxiliar/decano sin_acceso; invitado and the dashboard layer get
  no rows (a missing row is sin_acceso).

No existing function body is replaced.

Revision ID: 0050_activos_oficina
Revises: 0049_drop_legacy_ia
Create Date: 2026-10-14
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0050_activos_oficina"
down_revision: str | None = "0049_drop_legacy_ia"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MODULOS = r"""
INSERT INTO horarios.modulos (codigo, etiqueta, nivel_maximo, orden) VALUES
  ('inventario', 'Inventario', 'editar', 20),
  ('actas', 'Actas de entrega', 'editar', 21);
INSERT INTO horarios.permisos_rol (rol, modulo, nivel)
SELECT r.rol, m.modulo, r.nivel
  FROM (VALUES ('inventario'), ('actas')) AS m(modulo)
 CROSS JOIN (VALUES
    ('admin', 'editar'),
    ('tecnico', 'editar'),
    ('encargado', 'sin_acceso'),
    ('auxiliar', 'sin_acceso'),
    ('decano', 'sin_acceso')) AS r(rol, nivel);
"""

UPGRADE = r"""
CREATE TABLE horarios.activos (
  id bigserial PRIMARY KEY,
  codigo_activo text NOT NULL,
  tipo text NOT NULL,
  marca text,
  modelo text,
  numero_serie text,
  area_id integer NOT NULL REFERENCES public."Areas" ("Id"),
  responsable text,
  ubicacion text,
  estado text NOT NULL DEFAULT 'operativo',
  fecha_compra date,
  garantia_hasta date,
  ip inet,
  mac text,
  notas text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activos_codigo_activo_key UNIQUE (codigo_activo),
  CONSTRAINT activos_tipo_check CHECK (tipo IN
    ('pc', 'laptop', 'impresora', 'multifuncional', 'proyector', 'monitor', 'red', 'ups', 'otro')),
  CONSTRAINT activos_estado_check CHECK (estado IN
    ('operativo', 'mantenimiento', 'en_deposito', 'baja')),
  CONSTRAINT activos_textos_check CHECK (
        char_length(btrim(codigo_activo)) BETWEEN 1 AND 40
    AND (marca IS NULL OR char_length(marca) <= 60)
    AND (modelo IS NULL OR char_length(modelo) <= 60)
    AND (numero_serie IS NULL OR char_length(numero_serie) BETWEEN 1 AND 60)
    AND (responsable IS NULL OR char_length(responsable) <= 120)
    AND (ubicacion IS NULL OR char_length(ubicacion) <= 120)
    AND (notas IS NULL OR char_length(notas) <= 500)),
  CONSTRAINT activos_garantia_check CHECK (
    garantia_hasta IS NULL OR fecha_compra IS NULL OR garantia_hasta >= fecha_compra),
  CONSTRAINT activos_mac_check CHECK (
    mac IS NULL OR mac ~ '^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$')
);
COMMENT ON TABLE horarios.activos IS
  'Office IT assets outside the labs (module inventario); history in activos_historial.';
CREATE UNIQUE INDEX activos_numero_serie_uk
  ON horarios.activos (numero_serie) WHERE numero_serie IS NOT NULL;
CREATE INDEX activos_area_idx ON horarios.activos (area_id);
CREATE INDEX activos_estado_idx ON horarios.activos (estado);
CREATE INDEX activos_tipo_idx ON horarios.activos (tipo);

CREATE TABLE horarios.activos_historial (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  activo_id bigint NOT NULL REFERENCES horarios.activos (id) ON DELETE CASCADE,
  campo text NOT NULL,
  valor_anterior text,
  valor_nuevo text,
  detalle text,
  por uuid DEFAULT horarios.fn_usuario_actual()
    REFERENCES horarios.perfiles (id) ON DELETE SET NULL,
  usuario_id integer REFERENCES public."Usuarios" ("Id") ON DELETE SET NULL,
  en timestamptz NOT NULL DEFAULT now(),
  origen text NOT NULL,
  CONSTRAINT activos_historial_campo_check CHECK (
    campo IN ('estado', 'area', 'responsable', 'alta')),
  CONSTRAINT activos_historial_origen_check CHECK (
    origen IN ('alta', 'manual', 'importacion', 'sistema')),
  CONSTRAINT activos_historial_detalle_check CHECK (
    detalle IS NULL OR char_length(detalle) <= 500)
);
COMMENT ON TABLE horarios.activos_historial IS
  'Alta and every estado/area/responsable change of an office asset (trigger trg_activos_historial).';
CREATE INDEX activos_historial_activo_idx
  ON horarios.activos_historial (activo_id, en DESC, id DESC);
CREATE INDEX activos_historial_por_idx ON horarios.activos_historial (por);
CREATE INDEX activos_historial_usuario_idx ON horarios.activos_historial (usuario_id);

CREATE FUNCTION horarios.fn_trg_activo_normalizar() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  new.codigo_activo := btrim(new.codigo_activo);
  new.numero_serie := nullif(btrim(new.numero_serie), '');
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;

CREATE TRIGGER trg_activos_normalizar BEFORE INSERT OR UPDATE ON horarios.activos
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_activo_normalizar();

CREATE FUNCTION horarios.fn_trg_activos_historial() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_por     uuid := horarios.fn_usuario_actual();
  v_uid     integer;
  v_fijado  text := nullif(current_setting('app.origen_activo', true), '');
  v_origen  text;
  v_antes   text;
  v_despues text;
begin
  select u."Id" into v_uid
    from public."Usuarios" u
   where u."Id" = (select case when s ~ '^[0-9]{1,9}$' then s::integer end
                     from (select current_setting('app.usuario_id', true) as s) v);
  if v_fijado not in ('importacion', 'manual', 'sistema') then
    v_fijado := null;
  end if;
  if tg_op = 'INSERT' then
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, por, usuario_id, origen)
    values (new.id, 'alta', null, new.estado, v_por, v_uid,
            case when v_fijado = 'importacion' then 'importacion' else 'alta' end);
    return null;
  end if;
  v_origen := coalesce(v_fijado, case when v_uid is not null or v_por is not null
                                      then 'manual' else 'sistema' end);
  if new.estado is distinct from old.estado then
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, por, usuario_id, origen)
    values (new.id, 'estado', old.estado, new.estado, v_por, v_uid, v_origen);
  end if;
  if new.area_id is distinct from old.area_id then
    select a."Nombre" into v_antes from public."Areas" a where a."Id" = old.area_id;
    select a."Nombre" into v_despues from public."Areas" a where a."Id" = new.area_id;
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, detalle, por, usuario_id, origen)
    values (new.id, 'area', old.area_id::text, new.area_id::text,
            left(coalesce(v_antes, '#' || old.area_id) || ' → '
                 || coalesce(v_despues, '#' || new.area_id), 500),
            v_por, v_uid, v_origen);
  end if;
  if new.responsable is distinct from old.responsable then
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, por, usuario_id, origen)
    values (new.id, 'responsable', old.responsable, new.responsable, v_por, v_uid, v_origen);
  end if;
  return null;
end $$;

CREATE TRIGGER trg_activos_historial
  AFTER INSERT OR UPDATE OF estado, area_id, responsable ON horarios.activos
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_activos_historial();

ALTER TABLE public."Atenciones"
  ADD COLUMN "ActivoId" bigint
    CONSTRAINT "FK_Atenciones_Activos_ActivoId"
    REFERENCES horarios.activos (id) ON DELETE SET NULL;
CREATE INDEX "IX_Atenciones_ActivoId" ON public."Atenciones" ("ActivoId");

ALTER TABLE horarios.vencimientos
  ADD COLUMN activo_id bigint
    CONSTRAINT vencimientos_activo_id_fkey
    REFERENCES horarios.activos (id) ON DELETE SET NULL;
CREATE INDEX vencimientos_activo_idx ON horarios.vencimientos (activo_id);
"""

DOWNGRADE = r"""
DROP INDEX horarios.vencimientos_activo_idx;
ALTER TABLE horarios.vencimientos DROP COLUMN activo_id;
DROP INDEX public."IX_Atenciones_ActivoId";
ALTER TABLE public."Atenciones" DROP COLUMN "ActivoId";
DROP TABLE horarios.activos_historial;
DROP TABLE horarios.activos;
DROP FUNCTION horarios.fn_trg_activos_historial();
DROP FUNCTION horarios.fn_trg_activo_normalizar();
DELETE FROM horarios.permisos_usuario WHERE modulo IN ('inventario', 'actas');
DELETE FROM horarios.permisos_rol WHERE modulo IN ('inventario', 'actas');
DELETE FROM horarios.modulos WHERE codigo IN ('inventario', 'actas');
"""


def upgrade() -> None:
    op.execute(MODULOS)
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

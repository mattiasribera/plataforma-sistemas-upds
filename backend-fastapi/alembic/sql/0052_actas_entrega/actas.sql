-- 0052 upgrade: actas de entrega and the inventory adjustments they need.

-- X1: raising stock_minimo above the current stock warns the admins once, from
-- any editing path (API, maintenance). Same aviso and re-arm semantics as a
-- movement crossing (fn_trg_insumo_stock_bajo, 0051): only when the insumo was
-- not already in alert (old mínimo 0, inactive, or stock >= old mínimo).
-- Lowering the mínimo never notifies.
CREATE FUNCTION horarios.fn_trg_insumo_minimo_aviso() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_stock integer;
begin
  if not new.activo then
    return null;
  end if;
  v_stock := horarios.fn_stock_insumo(new.id);
  if v_stock < new.stock_minimo
     and (old.stock_minimo = 0 or not old.activo or v_stock >= old.stock_minimo) then
    perform horarios.fn_avisar(
      horarios.fn_perfiles_con_rol('{admin}'),
      'stock_bajo',
      'Stock bajo: ' || new.nombre || ' (' || new.codigo || '), quedan '
        || horarios.fn_insumo_unidad(v_stock, new.unidad)
        || ' (mínimo ' || new.stock_minimo || ')',
      '/inventario/insumos?bajo_minimo=1',
      null);
  end if;
  return null;
end $$;

CREATE TRIGGER trg_insumos_minimo_aviso
  AFTER UPDATE OF stock_minimo ON horarios.insumos
  FOR EACH ROW WHEN (new.stock_minimo > old.stock_minimo)
  EXECUTE FUNCTION horarios.fn_trg_insumo_minimo_aviso();

-- X2: actas de entrega. A borrador has no number; emitting assigns
-- ACTA-YYYY-NNN from actas_correlativos (one row per La Paz year, updated with
-- INSERT … ON CONFLICT DO UPDATE inside the emit transaction, so the row lock
-- serializes concurrent emits and a failed emit consumes no number).
CREATE TABLE horarios.actas (
  id bigserial PRIMARY KEY,
  numero text,
  anio integer,
  area_id integer NOT NULL REFERENCES public."Areas" ("Id"),
  receptor_nombre text NOT NULL,
  receptor_ci text,
  receptor_cargo text,
  ubicacion_destino text,
  emisor_id integer NOT NULL REFERENCES public."Usuarios" ("Id"),
  observaciones text,
  estado text NOT NULL DEFAULT 'borrador',
  emitida_en timestamptz,
  emitida_por integer REFERENCES public."Usuarios" ("Id"),
  anulada_en timestamptz,
  anulada_por integer REFERENCES public."Usuarios" ("Id"),
  motivo_anulacion text,
  firma_path text,
  firma_tipo text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT actas_numero_key UNIQUE (numero),
  CONSTRAINT actas_estado_check CHECK (estado IN ('borrador', 'emitida', 'anulada')),
  CONSTRAINT actas_numero_formato_check CHECK (
    numero IS NULL OR numero ~ '^ACTA-[0-9]{4}-[0-9]{3,}$'),
  CONSTRAINT actas_firma_check CHECK (
    (firma_tipo IS NULL OR firma_tipo IN ('dibujada', 'foto'))
    AND ((firma_path IS NULL) = (firma_tipo IS NULL))),
  CONSTRAINT actas_textos_check CHECK (
        char_length(btrim(receptor_nombre)) BETWEEN 2 AND 120
    AND (receptor_ci IS NULL OR char_length(receptor_ci) <= 20)
    AND (receptor_cargo IS NULL OR char_length(receptor_cargo) <= 120)
    AND (ubicacion_destino IS NULL OR char_length(ubicacion_destino) <= 120)
    AND (observaciones IS NULL OR char_length(observaciones) <= 1000)
    AND (motivo_anulacion IS NULL OR char_length(motivo_anulacion) BETWEEN 3 AND 300)),
  CONSTRAINT actas_borrador_check CHECK (
    estado <> 'borrador'
    OR (numero IS NULL AND anio IS NULL AND emitida_en IS NULL AND anulada_en IS NULL)),
  CONSTRAINT actas_emitida_check CHECK (
    estado = 'borrador'
    OR (numero IS NOT NULL AND anio IS NOT NULL AND emitida_en IS NOT NULL)),
  CONSTRAINT actas_anulada_check CHECK (
    CASE WHEN estado = 'anulada'
         THEN anulada_en IS NOT NULL AND motivo_anulacion IS NOT NULL
         ELSE anulada_en IS NULL AND anulada_por IS NULL AND motivo_anulacion IS NULL END)
);
COMMENT ON TABLE horarios.actas IS
  'Actas de entrega (module actas): assets and insumos handed to an área; numbered on emit.';
CREATE INDEX actas_estado_idx ON horarios.actas (estado);
CREATE INDEX actas_area_idx ON horarios.actas (area_id);
CREATE INDEX actas_creado_idx ON horarios.actas (created_at);

CREATE TABLE horarios.actas_correlativos (
  anio integer PRIMARY KEY,
  ultimo integer NOT NULL,
  CONSTRAINT actas_correlativos_ultimo_check CHECK (ultimo > 0)
);
COMMENT ON TABLE horarios.actas_correlativos IS
  'Last acta number per La Paz year (ACTA-YYYY-NNN).';

CREATE TABLE horarios.actas_items (
  id bigserial PRIMARY KEY,
  acta_id bigint NOT NULL REFERENCES horarios.actas (id) ON DELETE CASCADE,
  activo_id bigint REFERENCES horarios.activos (id) ON DELETE RESTRICT,
  insumo_id bigint REFERENCES horarios.insumos (id) ON DELETE RESTRICT,
  cantidad integer NOT NULL,
  area_anterior_id integer,
  responsable_anterior text,
  ubicacion_anterior text,
  movimiento_id bigint REFERENCES horarios.insumos_movimientos (id) ON DELETE SET NULL,
  CONSTRAINT actas_items_uno_check CHECK ((activo_id IS NULL) <> (insumo_id IS NULL)),
  CONSTRAINT actas_items_cantidad_check CHECK (
    CASE WHEN activo_id IS NOT NULL THEN cantidad = 1 ELSE cantidad > 0 END)
);
COMMENT ON TABLE horarios.actas_items IS
  'Lines of an acta: one asset (cantidad 1, snapshot of área/responsable/ubicación on emit) or an insumo amount (salida on emit).';
CREATE UNIQUE INDEX actas_items_activo_uk
  ON horarios.actas_items (acta_id, activo_id) WHERE activo_id IS NOT NULL;
CREATE UNIQUE INDEX actas_items_insumo_uk
  ON horarios.actas_items (acta_id, insumo_id) WHERE insumo_id IS NOT NULL;
CREATE INDEX actas_items_activo_idx ON horarios.actas_items (activo_id);
CREATE INDEX actas_items_insumo_idx ON horarios.actas_items (insumo_id);
CREATE INDEX actas_items_movimiento_idx ON horarios.actas_items (movimiento_id);

ALTER TABLE horarios.insumos_movimientos
  ADD COLUMN acta_id bigint REFERENCES horarios.actas (id) ON DELETE SET NULL;
CREATE INDEX insumos_movimientos_acta_idx ON horarios.insumos_movimientos (acta_id);

CREATE FUNCTION horarios.fn_trg_acta_normalizar() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  new.receptor_nombre := btrim(new.receptor_nombre);
  new.receptor_ci := nullif(btrim(new.receptor_ci), '');
  new.receptor_cargo := nullif(btrim(new.receptor_cargo), '');
  new.ubicacion_destino := nullif(btrim(new.ubicacion_destino), '');
  new.observaciones := nullif(btrim(new.observaciones), '');
  new.motivo_anulacion := nullif(btrim(new.motivo_anulacion), '');
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;

CREATE TRIGGER trg_actas_normalizar BEFORE INSERT OR UPDATE ON horarios.actas
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_acta_normalizar();

-- An asset is in at most one borrador at a time. The asset row is locked
-- FOR UPDATE first, so two transactions drafting the same asset serialize;
-- the following query runs with a fresh snapshot (READ COMMITTED, volatile
-- plpgsql) and sees the other draft once it committed. A partial unique index
-- cannot express it: the estado lives in horarios.actas. LS409 -> 409.
CREATE FUNCTION horarios.fn_trg_acta_item_borrador_unico() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_codigo text;
  v_otra   bigint;
begin
  if new.activo_id is null
     or not exists (select 1 from horarios.actas a
                     where a.id = new.acta_id and a.estado = 'borrador') then
    return new;
  end if;
  select ac.codigo_activo into v_codigo
    from horarios.activos ac where ac.id = new.activo_id for update;
  if not found then
    return new;  -- the foreign key reports it
  end if;
  select i.acta_id into v_otra
    from horarios.actas_items i
    join horarios.actas a on a.id = i.acta_id
   where i.activo_id = new.activo_id
     and a.estado = 'borrador'
     and i.acta_id <> new.acta_id
   limit 1;
  if found then
    raise exception 'El activo % ya está en otro borrador de acta (#%).', v_codigo, v_otra
      using errcode = 'LS409';
  end if;
  return new;
end $$;

CREATE TRIGGER trg_actas_items_borrador_unico
  BEFORE INSERT OR UPDATE OF activo_id, acta_id ON horarios.actas_items
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_acta_item_borrador_unico();

-- The ledger stays immutable; acta_id (0052) follows the other links: set at
-- insert, may only be nulled (ON DELETE SET NULL). Original body (0051) in
-- orig_fn_trg_insumo_movimiento_inmutable.sql, restored by the downgrade.
CREATE OR REPLACE FUNCTION horarios.fn_trg_insumo_movimiento_inmutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  if tg_op = 'DELETE' then
    if current_setting('app.purga_insumos', true) = '1' then
      return old;
    end if;
    raise exception 'Los movimientos de insumos no se eliminan: registra un ajuste.';
  end if;
  if (new.id, new.insumo_id, new.tipo_movimiento, new.cantidad, new.motivo, new.referencia,
      new.created_at)
       is distinct from
     (old.id, old.insumo_id, old.tipo_movimiento, old.cantidad, old.motivo, old.referencia,
      old.created_at)
     or (new.area_id is distinct from old.area_id and new.area_id is not null)
     or (new.activo_id is distinct from old.activo_id and new.activo_id is not null)
     or (new.atencion_id is distinct from old.atencion_id and new.atencion_id is not null)
     or (new.acta_id is distinct from old.acta_id and new.acta_id is not null)
     or (new.usuario_id is distinct from old.usuario_id and new.usuario_id is not null)
     or (new.por is distinct from old.por and new.por is not null) then
    raise exception 'Los movimientos de insumos no se modifican: registra un ajuste.';
  end if;
  return new;
end $$;

-- X6: the asset history records the acta that moved the asset. The emit/annul
-- service sets the transaction-local app.acta_id + app.acta_origen
-- ('acta_emision' / 'acta_anulacion') around its asset updates; when both are
-- valid the rows carry them, otherwise the 0050 behaviour is unchanged.
-- Tracked fields stay estado/área/responsable (ubicación is not tracked).
-- Original body (0050) in orig_fn_trg_activos_historial.sql, restored by the
-- downgrade.
ALTER TABLE horarios.activos_historial
  ADD COLUMN acta_id bigint
    CONSTRAINT activos_historial_acta_id_fkey
    REFERENCES horarios.actas (id) ON DELETE SET NULL;
CREATE INDEX activos_historial_acta_idx ON horarios.activos_historial (acta_id);
ALTER TABLE horarios.activos_historial DROP CONSTRAINT activos_historial_origen_check;
ALTER TABLE horarios.activos_historial ADD CONSTRAINT activos_historial_origen_check CHECK (
  origen IN ('alta', 'manual', 'importacion', 'sistema', 'acta_emision', 'acta_anulacion'));

CREATE OR REPLACE FUNCTION horarios.fn_trg_activos_historial() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_por     uuid := horarios.fn_usuario_actual();
  v_uid     integer;
  v_fijado  text := nullif(current_setting('app.origen_activo', true), '');
  v_acta    bigint;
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
  if current_setting('app.acta_origen', true) in ('acta_emision', 'acta_anulacion') then
    select t.id into v_acta
      from horarios.actas t
     where t.id = (select case when s ~ '^[0-9]{1,18}$' then s::bigint end
                     from (select current_setting('app.acta_id', true) as s) v);
  end if;
  v_origen := case when v_acta is not null then current_setting('app.acta_origen', true)
                   else coalesce(v_fijado, case when v_uid is not null or v_por is not null
                                                then 'manual' else 'sistema' end) end;
  if new.estado is distinct from old.estado then
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, por, usuario_id, origen, acta_id)
    values (new.id, 'estado', old.estado, new.estado, v_por, v_uid, v_origen, v_acta);
  end if;
  if new.area_id is distinct from old.area_id then
    select a."Nombre" into v_antes from public."Areas" a where a."Id" = old.area_id;
    select a."Nombre" into v_despues from public."Areas" a where a."Id" = new.area_id;
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, detalle, por, usuario_id, origen, acta_id)
    values (new.id, 'area', old.area_id::text, new.area_id::text,
            left(coalesce(v_antes, '#' || old.area_id) || ' → '
                 || coalesce(v_despues, '#' || new.area_id), 500),
            v_por, v_uid, v_origen, v_acta);
  end if;
  if new.responsable is distinct from old.responsable then
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, por, usuario_id, origen, acta_id)
    values (new.id, 'responsable', old.responsable, new.responsable, v_por, v_uid, v_origen, v_acta);
  end if;
  return null;
end $$;

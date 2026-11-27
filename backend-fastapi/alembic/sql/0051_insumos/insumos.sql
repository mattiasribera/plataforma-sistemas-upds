-- 0051 upgrade: insumos catalogue, movements ledger, stock view, low-stock aviso.

ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN
  ('atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento',
   'escalado_soporte', 'devuelto_lab', 'suplencia_solicitada', 'suplencia_resuelta',
   'stock_bajo'));

CREATE TABLE horarios.insumos (
  id bigserial PRIMARY KEY,
  codigo text NOT NULL,
  nombre text NOT NULL,
  tipo text NOT NULL,
  unidad text NOT NULL DEFAULT 'unidad',
  stock_minimo integer NOT NULL DEFAULT 0,
  compatible_con text,
  notas text,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT insumos_codigo_key UNIQUE (codigo),
  CONSTRAINT insumos_tipo_check CHECK (tipo IN
    ('toner', 'cable', 'repuesto', 'periferico', 'otro')),
  CONSTRAINT insumos_unidad_check CHECK (unidad IN
    ('unidad', 'metro', 'rollo', 'caja', 'paquete')),
  CONSTRAINT insumos_stock_minimo_check CHECK (stock_minimo >= 0),
  CONSTRAINT insumos_textos_check CHECK (
        char_length(btrim(codigo)) BETWEEN 1 AND 40
    AND char_length(btrim(nombre)) BETWEEN 2 AND 120
    AND (compatible_con IS NULL OR char_length(compatible_con) <= 200)
    AND (notas IS NULL OR char_length(notas) <= 500))
);
COMMENT ON TABLE horarios.insumos IS
  'Consumables and spare parts (module inventario); stock derived from insumos_movimientos.';
CREATE INDEX insumos_tipo_idx ON horarios.insumos (tipo);

CREATE TABLE horarios.insumos_movimientos (
  id bigserial PRIMARY KEY,
  insumo_id bigint NOT NULL REFERENCES horarios.insumos (id) ON DELETE RESTRICT,
  tipo_movimiento text NOT NULL,
  cantidad integer NOT NULL,
  area_id integer REFERENCES public."Areas" ("Id") ON DELETE SET NULL,
  activo_id bigint REFERENCES horarios.activos (id) ON DELETE SET NULL,
  atencion_id integer REFERENCES public."Atenciones" ("Id") ON DELETE SET NULL,
  motivo text,
  referencia text,
  usuario_id integer REFERENCES public."Usuarios" ("Id") ON DELETE SET NULL,
  por uuid DEFAULT horarios.fn_usuario_actual()
    REFERENCES horarios.perfiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT insumos_movimientos_tipo_check CHECK (tipo_movimiento IN
    ('entrada', 'salida', 'ajuste')),
  CONSTRAINT insumos_movimientos_cantidad_check CHECK (
    CASE WHEN tipo_movimiento = 'ajuste' THEN cantidad <> 0 ELSE cantidad > 0 END),
  CONSTRAINT insumos_movimientos_motivo_check CHECK (
    tipo_movimiento <> 'ajuste' OR motivo IS NOT NULL),
  CONSTRAINT insumos_movimientos_textos_check CHECK (
        (motivo IS NULL OR char_length(motivo) <= 300)
    AND (referencia IS NULL OR char_length(referencia) <= 120))
);
COMMENT ON TABLE horarios.insumos_movimientos IS
  'Immutable ledger of insumos: entrada/salida (cantidad > 0) and signed ajuste (motivo required).';
CREATE INDEX insumos_movimientos_insumo_idx
  ON horarios.insumos_movimientos (insumo_id, created_at DESC, id DESC);
CREATE INDEX insumos_movimientos_atencion_idx ON horarios.insumos_movimientos (atencion_id);
CREATE INDEX insumos_movimientos_activo_idx ON horarios.insumos_movimientos (activo_id);
CREATE INDEX insumos_movimientos_area_idx ON horarios.insumos_movimientos (area_id);
CREATE INDEX insumos_movimientos_creado_idx ON horarios.insumos_movimientos (created_at);

-- Signed contribution of one movement to the stock.
CREATE FUNCTION horarios.fn_insumo_delta(p_tipo text, p_cantidad integer) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
  select case when p_tipo = 'salida' then -p_cantidad else p_cantidad end;
$$;

CREATE FUNCTION horarios.fn_stock_insumo(p_insumo bigint) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(sum(horarios.fn_insumo_delta(m.tipo_movimiento, m.cantidad)), 0)::integer
    from horarios.insumos_movimientos m
   where m.insumo_id = p_insumo;
$$;

-- "2 unidades", "1 metro": the unit word for an amount.
CREATE FUNCTION horarios.fn_insumo_unidad(p_cantidad integer, p_unidad text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select p_cantidad || ' ' || case when abs(p_cantidad) = 1 then p_unidad
                                   when p_unidad = 'unidad' then 'unidades'
                                   else p_unidad || 's' end;
$$;

CREATE VIEW horarios.v_insumos_stock AS
  select i.id, i.codigo, i.nombre, i.tipo, i.unidad, i.stock_minimo, i.compatible_con,
         i.notas, i.activo, i.created_at, i.updated_at,
         coalesce(s.stock, 0)::integer as stock,
         (i.activo and i.stock_minimo > 0 and coalesce(s.stock, 0) < i.stock_minimo)
           as bajo_minimo
    from horarios.insumos i
    left join (select m.insumo_id,
                      sum(horarios.fn_insumo_delta(m.tipo_movimiento, m.cantidad)) as stock
                 from horarios.insumos_movimientos m
                group by m.insumo_id) s on s.insumo_id = i.id;
COMMENT ON VIEW horarios.v_insumos_stock IS
  'Insumos with their stock (entradas - salidas + signed ajustes) and the bajo_minimo flag.';

CREATE FUNCTION horarios.fn_trg_insumo_normalizar() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  new.codigo := btrim(new.codigo);
  new.nombre := btrim(new.nombre);
  new.compatible_con := nullif(btrim(new.compatible_con), '');
  new.notas := nullif(btrim(new.notas), '');
  if tg_op = 'UPDATE' then
    new.created_at := old.created_at;
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;

CREATE TRIGGER trg_insumos_normalizar BEFORE INSERT OR UPDATE ON horarios.insumos
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_insumo_normalizar();

-- BEFORE INSERT: lock the insumo (concurrent movements of one insumo serialize
-- here), attribute the row and refuse a salida above the stock (LS409 -> 409).
CREATE FUNCTION horarios.fn_trg_insumo_movimiento() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_unidad text;
  v_stock  integer;
begin
  select i.unidad into v_unidad from horarios.insumos i where i.id = new.insumo_id for update;
  if not found then
    return new;  -- the foreign key reports it
  end if;
  new.motivo := nullif(btrim(new.motivo), '');
  new.referencia := nullif(btrim(new.referencia), '');
  new.created_at := clock_timestamp();
  if new.usuario_id is null then
    select u."Id" into new.usuario_id
      from public."Usuarios" u
     where u."Id" = (select case when s ~ '^[0-9]{1,9}$' then s::integer end
                       from (select current_setting('app.usuario_id', true) as s) v);
  end if;
  if new.tipo_movimiento = 'salida' then
    v_stock := horarios.fn_stock_insumo(new.insumo_id);
    if new.cantidad > v_stock then
      raise exception 'Stock insuficiente: quedan %',
            horarios.fn_insumo_unidad(greatest(v_stock, 0), v_unidad)
        using errcode = 'LS409';
    end if;
  end if;
  return new;
end $$;

CREATE TRIGGER trg_insumos_movimientos_insert BEFORE INSERT ON horarios.insumos_movimientos
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_insumo_movimiento();

-- AFTER INSERT: a movement that takes an active insumo from >= mínimo to
-- < mínimo warns every active admin once (the author included: it is a state
-- alert, not a notice of someone else's action). A restock re-arms it.
CREATE FUNCTION horarios.fn_trg_insumo_stock_bajo() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_ins     record;
  v_despues integer;
  v_antes   integer;
begin
  select i.codigo, i.nombre, i.unidad, i.stock_minimo, i.activo into v_ins
    from horarios.insumos i where i.id = new.insumo_id;
  if not v_ins.activo or v_ins.stock_minimo = 0 then
    return null;
  end if;
  v_despues := horarios.fn_stock_insumo(new.insumo_id);
  v_antes := v_despues - horarios.fn_insumo_delta(new.tipo_movimiento, new.cantidad);
  if v_antes >= v_ins.stock_minimo and v_despues < v_ins.stock_minimo then
    perform horarios.fn_avisar(
      horarios.fn_perfiles_con_rol('{admin}'),
      'stock_bajo',
      'Stock bajo: ' || v_ins.nombre || ' (' || v_ins.codigo || '), quedan '
        || horarios.fn_insumo_unidad(v_despues, v_ins.unidad)
        || ' (mínimo ' || v_ins.stock_minimo || ')',
      '/inventario/insumos?bajo_minimo=1',
      null);
  end if;
  return null;
end $$;

CREATE TRIGGER trg_insumos_movimientos_stock_bajo
  AFTER INSERT ON horarios.insumos_movimientos
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_insumo_stock_bajo();

-- The ledger is immutable: an UPDATE may only null the link columns (what the
-- ON DELETE SET NULL cascades do); a DELETE needs the transaction setting
-- app.purga_insumos = '1' (maintenance only, the API never deletes movements).
CREATE FUNCTION horarios.fn_trg_insumo_movimiento_inmutable() RETURNS trigger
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
     or (new.usuario_id is distinct from old.usuario_id and new.usuario_id is not null)
     or (new.por is distinct from old.por and new.por is not null) then
    raise exception 'Los movimientos de insumos no se modifican: registra un ajuste.';
  end if;
  return new;
end $$;

CREATE TRIGGER trg_insumos_movimientos_inmutable
  BEFORE UPDATE OR DELETE ON horarios.insumos_movimientos
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_insumo_movimiento_inmutable();

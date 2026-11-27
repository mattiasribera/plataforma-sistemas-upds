-- 0057: preventive maintenance plans (feature mantenimiento-preventivo, B5).

-- Next due date: La Paz date of the last registro (or of the plan's creation when it was
-- never done) plus the frequency. Days left come from fn_dias_para_vencer (La Paz today).
CREATE FUNCTION horarios.fn_mantenimiento_proximo(
    p_ultimo_en timestamptz, p_creado_en timestamptz, p_frecuencia_dias integer)
    RETURNS date
    LANGUAGE sql
    IMMUTABLE
    AS $$
  select (coalesce(p_ultimo_en, p_creado_en) at time zone 'America/La_Paz')::date
         + p_frecuencia_dias;
$$;

-- Semáforo by days left: verde > 7, amarillo 0..7 (due today included), rojo < 0 (vencido).
CREATE FUNCTION horarios.fn_mantenimiento_semaforo(p_dias integer)
    RETURNS text
    LANGUAGE sql
    IMMUTABLE
    AS $$
  select case when p_dias < 0 then 'rojo' when p_dias <= 7 then 'amarillo' else 'verde' end;
$$;

CREATE TABLE horarios.mantenimiento_planes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  objetivo text NOT NULL CHECK (objetivo IN ('laboratorio', 'activo')),
  ambiente_id bigint REFERENCES horarios.ambientes(id) ON DELETE CASCADE,
  activo_id bigint REFERENCES horarios.activos(id) ON DELETE CASCADE,
  titulo text NOT NULL,
  descripcion text,
  frecuencia_dias integer NOT NULL CHECK (frecuencia_dias BETWEEN 1 AND 730),
  activo boolean NOT NULL DEFAULT true,
  ultimo_en timestamptz,
  creado_por integer REFERENCES "Usuarios"("Id") ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mantenimiento_planes_destino_check CHECK (
    (objetivo = 'laboratorio' AND ambiente_id IS NOT NULL AND activo_id IS NULL)
    OR (objetivo = 'activo' AND activo_id IS NOT NULL AND ambiente_id IS NULL)),
  CONSTRAINT mantenimiento_planes_textos_check CHECK (
    char_length(btrim(titulo)) BETWEEN 2 AND 120
    AND (descripcion IS NULL OR char_length(descripcion) <= 500))
);
CREATE INDEX mantenimiento_planes_ambiente_idx ON horarios.mantenimiento_planes (ambiente_id)
  WHERE ambiente_id IS NOT NULL;
CREATE INDEX mantenimiento_planes_activo_idx ON horarios.mantenimiento_planes (activo_id)
  WHERE activo_id IS NOT NULL;
COMMENT ON COLUMN horarios.mantenimiento_planes.ultimo_en IS
  'max(realizado_en) of its registros, kept by trg_mantenimiento_registros_ultimo.';

CREATE FUNCTION horarios.fn_trg_mantenimiento_plan_actualizado()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := now();
  return new;
end $$;

CREATE TRIGGER trg_mantenimiento_planes_actualizado
  BEFORE UPDATE OF objetivo, ambiente_id, activo_id, titulo, descripcion, frecuencia_dias, activo
  ON horarios.mantenimiento_planes
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_mantenimiento_plan_actualizado();

CREATE TABLE horarios.mantenimiento_registros (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  plan_id bigint NOT NULL REFERENCES horarios.mantenimiento_planes(id) ON DELETE CASCADE,
  realizado_en timestamptz NOT NULL DEFAULT now(),
  notas text CHECK (notas IS NULL OR char_length(notas) <= 500),
  usuario_id integer REFERENCES "Usuarios"("Id") ON DELETE SET NULL,
  atencion_id bigint REFERENCES horarios.atenciones(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mantenimiento_registros_atencion_key UNIQUE (plan_id, atencion_id)
);
CREATE INDEX mantenimiento_registros_plan_idx
  ON horarios.mantenimiento_registros (plan_id, realizado_en DESC, id DESC);
CREATE INDEX mantenimiento_registros_atencion_idx
  ON horarios.mantenimiento_registros (atencion_id) WHERE atencion_id IS NOT NULL;

-- Keeps the plan's ultimo_en = max(realizado_en). When it changes, the plan's unread
-- `mantenimiento_vencido` avisos are marked read (the due date moved).
CREATE FUNCTION horarios.fn_trg_mantenimiento_ultimo()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_plan bigint := case when tg_op = 'DELETE' then old.plan_id else new.plan_id end;
  v_cambio integer;
begin
  update horarios.mantenimiento_planes p
     set ultimo_en = (select max(r.realizado_en) from horarios.mantenimiento_registros r
                       where r.plan_id = v_plan)
   where p.id = v_plan
     and p.ultimo_en is distinct from (select max(r.realizado_en)
                                          from horarios.mantenimiento_registros r
                                         where r.plan_id = v_plan);
  get diagnostics v_cambio = row_count;
  if v_cambio > 0 then
    update horarios.avisos set leido = true
     where tipo = 'mantenimiento_vencido' and enlace = '/mantenimiento?plan=' || v_plan
       and not leido;
  end if;
  return null;
end $$;

CREATE TRIGGER trg_mantenimiento_registros_ultimo
  AFTER INSERT OR DELETE OR UPDATE OF realizado_en, plan_id ON horarios.mantenimiento_registros
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_mantenimiento_ultimo();

-- Auto-registration: a lab `preventivo` ticket created already resuelto, or moved to
-- resuelto, records one registro per ACTIVE `laboratorio` plan of its ambiente. A DB
-- trigger covers every write path (Mi turno, lab list, batch reparaciones). Idempotent per
-- (plan, atencion) by the unique key, and per (plan, lote): a multi-PC lote counts once.
CREATE FUNCTION horarios.fn_trg_mantenimiento_preventivo()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  if new.tipo <> 'preventivo' or new.estado <> 'resuelto' or new.ambiente_id is null then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.estado = 'resuelto' then
    return null;
  end if;
  insert into horarios.mantenimiento_registros (plan_id, realizado_en, usuario_id, atencion_id)
  select p.id,
         coalesce(new.resuelto_en, now()),
         coalesce(
           (select pf.usuario_id from horarios.perfiles pf
             where pf.id = coalesce(new.resuelto_por, new.auxiliar_id)),
           (select case when s ~ '^[0-9]{1,9}$' then s::integer end
              from (select current_setting('app.usuario_id', true) as s) v)),
         new.id
    from horarios.mantenimiento_planes p
   where p.objetivo = 'laboratorio' and p.activo and p.ambiente_id = new.ambiente_id
     and not exists (
           select 1 from horarios.mantenimiento_registros r
             join horarios.atenciones a on a.id = r.atencion_id
            where r.plan_id = p.id and new.lote is not null and a.lote = new.lote)
  on conflict (plan_id, atencion_id) do nothing;
  return null;
end $$;

CREATE TRIGGER trg_atenciones_mantenimiento
  AFTER INSERT OR UPDATE OF estado ON horarios.atenciones
  FOR EACH ROW WHEN (new.tipo = 'preventivo' AND new.estado = 'resuelto')
  EXECUTE FUNCTION horarios.fn_trg_mantenimiento_preventivo();

ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo = ANY (ARRAY[
  'atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento',
  'escalado_soporte', 'devuelto_lab', 'suplencia_solicitada', 'suplencia_resuelta',
  'stock_bajo', 'lab_sin_apertura', 'mantenimiento_vencido']));

-- One warning per plan and due date: a new registro moves the date and re-arms it.
CREATE TABLE horarios.mantenimiento_avisados (
  plan_id bigint NOT NULL REFERENCES horarios.mantenimiento_planes(id) ON DELETE CASCADE,
  proximo date NOT NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (plan_id, proximo)
);

-- Read-time check (no scheduler), run on every GET /avisos and /avisos/conteo: each active
-- plan whose due date (La Paz) is already past warns once. Recipients: lab plans → the
-- encargados and the Jefes (admin); asset plans → the Jefes and the plan's creator.
-- Returns the avisos inserted. Exits at once while no plan is active.
CREATE FUNCTION horarios.fn_avisar_mantenimiento_vencido(p_momento timestamptz DEFAULT now())
    RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_hoy date := (p_momento at time zone 'America/La_Paz')::date;
  v_plan record;
  v_destinatarios uuid[];
  v_total integer := 0;
begin
  if not exists (select 1 from horarios.mantenimiento_planes where activo) then
    return 0;
  end if;
  for v_plan in
    with vencidos as (
      select p.id, p.objetivo, p.titulo, p.creado_por,
             horarios.fn_mantenimiento_proximo(p.ultimo_en, p.created_at, p.frecuencia_dias)
               as proximo,
             coalesce(am.codigo, ac.codigo_activo) as codigo
        from horarios.mantenimiento_planes p
        left join horarios.ambientes am on am.id = p.ambiente_id
        left join horarios.activos ac on ac.id = p.activo_id
       where p.activo
    ), nuevos as (
      insert into horarios.mantenimiento_avisados (plan_id, proximo)
      select v.id, v.proximo from vencidos v where v.proximo < v_hoy
      on conflict do nothing
      returning plan_id
    )
    select v.* from nuevos n join vencidos v on v.id = n.plan_id
  loop
    if v_plan.objetivo = 'laboratorio' then
      v_destinatarios := horarios.fn_perfiles_con_rol('{encargado,admin}');
    else
      v_destinatarios := horarios.fn_perfiles_con_rol('{admin}')
        || array(select pf.id from horarios.perfiles pf
                  where pf.usuario_id = v_plan.creado_por and pf.activo);
    end if;
    perform horarios.fn_avisar(
      v_destinatarios, 'mantenimiento_vencido',
      'Mantenimiento vencido: ' || v_plan.titulo || ' (' || v_plan.codigo || ')',
      '/mantenimiento?plan=' || v_plan.id, null);
    v_total := v_total + cardinality(array(select distinct d from unnest(v_destinatarios) d
                                            where d is not null));
  end loop;
  return v_total;
end $$;

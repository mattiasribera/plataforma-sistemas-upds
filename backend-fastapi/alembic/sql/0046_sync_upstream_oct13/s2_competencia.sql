-- S2 (upstream scripts 45-47, net state after 47): competition of auxiliares
-- by period. Each meeting closes the running period, stores the full ranking
-- and a new one starts at 0; tickets are never deleted. Ranking unit: the
-- ticket (registered + collaborated), except that opening / closing a lab
-- counts once per lote (fn_unidad_ticket), as in Desempeño.
-- Permissions (our 19 modules, no new one): seeing the competition needs
-- `desempeno` ver, closing / undoing a period needs `equipo` editar (both are
-- the Jefe and the Encargado by default, like upstream's
-- fn_puede_gestionar_auxiliares). Upstream's puntos_tipo / points were
-- dropped upstream in 47 and are not ported.
CREATE TABLE horarios.periodos_competencia (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  desde       timestamptz NOT NULL,
  hasta       timestamptz NOT NULL,
  nota        text CHECK (nota IS NULL OR char_length(nota) <= 300),
  cerrado_por uuid REFERENCES horarios.perfiles (id) ON DELETE SET NULL,
  ranking     jsonb NOT NULL,
  creado_en   timestamptz NOT NULL DEFAULT now(),
  CHECK (hasta > desde)
);

-- Counting unit: the ticket, except opening / closing a lab, counted per lote
CREATE FUNCTION horarios.fn_unidad_ticket(p_tipo text, p_lote uuid, p_id bigint)
RETURNS text
LANGUAGE sql IMMUTABLE
AS $$
  select case when p_tipo in ('apertura_lab', 'cierre_lab') then coalesce(p_lote::text, p_id::text)
              else p_id::text end;
$$;

-- Ranking of every auxiliar (and encargado) between two moments
CREATE FUNCTION horarios.fn_ranking_competencia(p_desde timestamptz, p_hasta timestamptz)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path TO 'horarios'
AS $$
  with t as (
    select distinct on (horarios.fn_unidad_ticket(a.tipo, a.lote, a.id)) a.tipo, a.auxiliar_id, a.colaboradores
      from horarios.atenciones a
     where a.creado_en >= p_desde and a.creado_en < p_hasta
     order by horarios.fn_unidad_ticket(a.tipo, a.lote, a.id), a.id
  ),
  reg as (select auxiliar_id as pid, tipo, count(*)::int as n from t where auxiliar_id is not null group by 1, 2),
  col as (select c as pid, count(*)::int as n from t, unnest(t.colaboradores) c where c is distinct from t.auxiliar_id group by 1),
  gente as (
    select p.id, p.nombre_completo from horarios.perfiles p
     where (p.rol in ('auxiliar', 'encargado') and p.activo)
        or p.id in (select pid from reg union select pid from col)
  ),
  fila as (
    select g.id, g.nombre_completo,
           coalesce((select sum(r.n) from reg r where r.pid = g.id), 0) as registrados,
           coalesce((select c.n from col c where c.pid = g.id), 0) as colaboraciones,
           coalesce((select jsonb_object_agg(r.tipo, r.n) from reg r where r.pid = g.id), '{}'::jsonb) as por_tipo,
           (select count(*) from horarios.reportes_turno rt
             where rt.auxiliar_id = g.id and rt.creado_en >= p_desde and rt.creado_en < p_hasta) as cierres,
           (select count(*) from horarios.reportes_turno rt
             where rt.auxiliar_id = g.id and rt.creado_en >= p_desde and rt.creado_en < p_hasta
               and coalesce(rt.minutos_retraso, 0) > 0) as retrasos
      from gente g
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'nombre', nombre_completo, 'tickets', registrados + colaboraciones,
           'registrados', registrados, 'colaboraciones', colaboraciones,
           'por_tipo', por_tipo, 'cierres', cierres, 'retrasos', retrasos)
         order by registrados + colaboraciones desc, registrados desc, nombre_completo), '[]'::jsonb)
    from fila;
$$;

-- Start of the running period: the end of the last closed one (or the first ticket)
CREATE FUNCTION horarios.fn_inicio_periodo_actual()
RETURNS timestamptz
LANGUAGE sql STABLE
SET search_path TO 'horarios'
AS $$
  select coalesce((select max(hasta) from horarios.periodos_competencia),
                  (select min(creado_en) from horarios.atenciones),
                  now());
$$;

-- Running period: since when, and its live ranking
CREATE FUNCTION horarios.fn_competencia_actual()
RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path TO 'horarios'
AS $$
declare
  v_desde timestamptz := horarios.fn_inicio_periodo_actual();
begin
  if not horarios.fn_puede('desempeno', 'ver') then
    raise exception 'Solo el administrador o el encargado pueden ver la competencia.' using errcode = '42501';
  end if;
  return jsonb_build_object('desde', v_desde, 'ranking', horarios.fn_ranking_competencia(v_desde, now()));
end $$;

-- Close the running period (meeting day): store the ranking, a new one starts
CREATE FUNCTION horarios.fn_cerrar_periodo(p_nota text DEFAULT NULL)
RETURNS bigint
LANGUAGE plpgsql
SET search_path TO 'horarios'
AS $$
declare
  v_desde timestamptz;
  v_id bigint;
begin
  if not horarios.fn_puede('equipo', 'editar') then
    raise exception 'Solo el administrador o el encargado pueden cerrar el periodo.' using errcode = '42501';
  end if;
  lock table horarios.periodos_competencia in exclusive mode;
  v_desde := horarios.fn_inicio_periodo_actual();
  if v_desde >= now() then
    raise exception 'El periodo en curso todavía no tiene tickets.';
  end if;
  insert into horarios.periodos_competencia (desde, hasta, nota, cerrado_por, ranking)
  values (v_desde, now(), nullif(btrim(p_nota), ''), horarios.fn_usuario_actual(),
          horarios.fn_ranking_competencia(v_desde, now()))
  returning id into v_id;
  return v_id;
end $$;

-- Undo the last close (closed by mistake): it merges back into the running period
CREATE FUNCTION horarios.fn_deshacer_ultimo_periodo()
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'horarios'
AS $$
begin
  if not horarios.fn_puede('equipo', 'editar') then
    raise exception 'Solo el administrador o el encargado pueden deshacer un cierre.' using errcode = '42501';
  end if;
  delete from horarios.periodos_competencia
   where id = (select id from horarios.periodos_competencia order by hasta desc, id desc limit 1);
  if not found then
    raise exception 'No hay periodos cerrados.';
  end if;
end $$;

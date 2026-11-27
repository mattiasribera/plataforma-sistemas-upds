-- 0058: Software dashboard (feature software-catalogo, B4), adapted from the upstream
-- supabase scripts 49/50 (fn_dashboard_software). Lab tickets name their programs by id
-- (detalles.software_ids, validated by the API); historic free-text tickets are not counted.
--
-- - one job per lote (several PCs of the same job count once), La Paz dates, <= 400 days;
-- - programas tickets count by detalles.accion (default instalar); docente tickets with
--   detalles.pedido = 'instalar_programa' count as pedidos (never as installations);
-- - preventivos per lote and per PC, correctivos and reparadas (detalles.resultado);
-- - guard: `equipo` editar OR `software` editar (Jefe, Encargado), 42501 otherwise.
CREATE FUNCTION horarios.fn_dashboard_software(p_desde date, p_hasta date)
    RETURNS jsonb
    LANGUAGE plpgsql
    STABLE
    SET search_path TO 'horarios'
    AS $$
declare
  v_zona constant text := 'America/La_Paz';
  r jsonb;
begin
  if not (horarios.fn_puede('equipo', 'editar') or horarios.fn_puede('software', 'editar')) then
    raise exception 'Solo el administrador o el encargado pueden ver el dashboard de software.'
      using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or (p_hasta - p_desde) > 400 then
    raise exception 'Rango de fechas inválido.';
  end if;

  with t as (
    select distinct on (coalesce(a.lote::text, a.id::text)) a.*
      from horarios.atenciones a
     where (a.creado_en at time zone v_zona)::date between p_desde and p_hasta
     order by coalesce(a.lote::text, a.id::text), a.id
  ),
  sw as (
    select t.id, t.ambiente_id, t.docente_id, t.solicitante,
           (x)::bigint as software_id,
           case when t.tipo = 'docente' then 'pedido'
                else coalesce(t.detalles->>'accion', 'instalar') end as accion,
           (t.tipo = 'docente') as pedido
      from t, jsonb_array_elements_text(t.detalles->'software_ids') x
     where jsonb_typeof(t.detalles->'software_ids') = 'array'
       and (t.tipo = 'programas'
            or (t.tipo = 'docente' and t.detalles->>'pedido' = 'instalar_programa'))
  ),
  mant as (
    select
      (select count(distinct coalesce(lote::text, id::text)) from horarios.atenciones
        where tipo = 'preventivo'
          and (creado_en at time zone v_zona)::date between p_desde and p_hasta) as preventivos,
      (select count(*) from horarios.atenciones
        where tipo = 'preventivo' and pc_id is not null
          and (creado_en at time zone v_zona)::date between p_desde and p_hasta) as pcs_preventivo,
      (select count(*) from horarios.atenciones
        where tipo = 'correctivo'
          and (creado_en at time zone v_zona)::date between p_desde and p_hasta) as correctivos,
      (select count(*) from horarios.atenciones
        where tipo = 'correctivo' and detalles->>'resultado' = 'reparada'
          and (creado_en at time zone v_zona)::date between p_desde and p_hasta) as reparadas
  )
  select jsonb_build_object(
    'kpis', jsonb_build_object(
      'pedidos',          (select count(*) from sw where pedido),
      'instalaciones',    (select count(*) from sw where accion = 'instalar'),
      'actualizaciones',  (select count(*) from sw where accion = 'actualizar'),
      'desinstalaciones', (select count(*) from sw where accion = 'desinstalar'),
      'programas_distintos', (select count(distinct software_id) from sw),
      'preventivos',      (select preventivos from mant),
      'pcs_preventivo',   (select pcs_preventivo from mant),
      'correctivos',      (select correctivos from mant),
      'reparadas',        (select reparadas from mant)
    ),
    'por_software', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', s.id, 'nombre', s.nombre, 'tipo', s.tipo, 'licencia', s.licencia,
               'pedidos', x.pedidos, 'instalar', x.instalar, 'actualizar', x.actualizar,
               'desinstalar', x.desinstalar, 'labs', x.labs)
             order by x.pedidos + x.instalar + x.actualizar desc, s.nombre), '[]')
        from (select sw.software_id,
                     count(*) filter (where pedido) as pedidos,
                     count(*) filter (where accion = 'instalar') as instalar,
                     count(*) filter (where accion = 'actualizar') as actualizar,
                     count(*) filter (where accion = 'desinstalar') as desinstalar,
                     (select coalesce(jsonb_agg(distinct am.codigo), '[]')
                        from sw s2 join horarios.ambientes am on am.id = s2.ambiente_id
                       where s2.software_id = sw.software_id) as labs
                from sw group by sw.software_id) x
        join horarios.software s on s.id = x.software_id
    ),
    'por_lab', (
      select coalesce(jsonb_agg(jsonb_build_object('codigo', am.codigo, 'color', am.color,
               'instalar', x.instalar, 'actualizar', x.actualizar,
               'desinstalar', x.desinstalar, 'pedidos', x.pedidos)
             order by x.instalar + x.actualizar + x.desinstalar + x.pedidos desc, am.orden), '[]')
        from (select ambiente_id,
                     count(*) filter (where accion = 'instalar') as instalar,
                     count(*) filter (where accion = 'actualizar') as actualizar,
                     count(*) filter (where accion = 'desinstalar') as desinstalar,
                     count(*) filter (where pedido) as pedidos
                from sw group by ambiente_id) x
        join horarios.ambientes am on am.id = x.ambiente_id
    ),
    'docentes', (
      select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'pedidos', n)
                                order by n desc, nombre), '[]')
        from (select coalesce(d.apellidos || ' ' || d.nombres, btrim(sw.solicitante)) as nombre,
                     count(distinct sw.id) as n
                from sw left join horarios.docentes d on d.id = sw.docente_id
               where sw.pedido and coalesce(d.id::text, nullif(btrim(sw.solicitante), '')) is not null
               group by 1 order by 2 desc, 1 limit 10) x
    )
  ) into r;
  return r;
end $$;

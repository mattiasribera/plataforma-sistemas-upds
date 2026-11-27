CREATE OR REPLACE FUNCTION horarios.fn_fuera_de_turno(p_perfil uuid, p_momento timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'horarios'
AS $function$
  with l as (select (p_momento at time zone 'America/La_Paz') as t)
  select case
    when (select p.rol from horarios.perfiles p where p.id = p_perfil)
         is distinct from 'auxiliar' then false
    else not exists (select 1
                       from horarios.fn_turnos_del_dia(p_perfil, l.t::date) x(turno)
                       cross join lateral horarios.fn_horario_del_dia(x.turno, l.t::date) h
                      where l.t::time >= h.hora_inicio and l.t::time < h.hora_fin)
  end
  from l;
$function$;

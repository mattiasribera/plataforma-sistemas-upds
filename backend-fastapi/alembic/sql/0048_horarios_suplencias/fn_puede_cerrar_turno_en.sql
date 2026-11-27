CREATE OR REPLACE FUNCTION horarios.fn_puede_cerrar_turno_en(p_turno text, p_momento timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'horarios'
AS $function$
  with l as (select (p_momento at time zone 'America/La_Paz') as t)
  select case
    when horarios.fn_puede_gestionar_auxiliares() then true
    when horarios.fn_rol_actual() = 'auxiliar' then coalesce(
      p_turno in (select horarios.fn_turnos_del_dia(horarios.fn_usuario_actual(), l.t::date))
      and l.t::time >= coalesce((select d.hora_inicio
                                   from horarios.fn_horario_del_dia(p_turno, l.t::date) d),
                                time '00:00'), false)
    else false
  end
  from l;
$function$;

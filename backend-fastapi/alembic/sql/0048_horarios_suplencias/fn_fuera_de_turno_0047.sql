CREATE OR REPLACE FUNCTION horarios.fn_fuera_de_turno(p_perfil uuid, p_momento timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'horarios'
AS $function$
  with l as (select (p_momento at time zone 'America/La_Paz') as t),
       x as (select horarios.fn_turno_del_dia(p_perfil, l.t::date) as turno,
                    l.t::date as fecha, l.t::time as hora
               from l)
  select case
    when (select p.rol from horarios.perfiles p where p.id = p_perfil)
         is distinct from 'auxiliar' then false
    when x.turno is null then true
    else not exists (select 1 from horarios.fn_horario_del_dia(x.turno, x.fecha) h
                      where x.hora >= h.hora_inicio and x.hora < h.hora_fin)
  end
  from x;
$function$

;

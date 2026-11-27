CREATE OR REPLACE FUNCTION horarios.fn_perfiles_en_turno(p_momento timestamp with time zone DEFAULT now())
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'horarios'
AS $function$
  with l as (select (p_momento at time zone 'America/La_Paz') as t)
  select p.id
    from horarios.perfiles p, l,
         lateral (select horarios.fn_turno_del_dia(p.id, l.t::date) as turno) x
   where p.activo and p.rol in ('auxiliar', 'encargado') and x.turno is not null
     and exists (select 1 from horarios.fn_horario_del_dia(x.turno, l.t::date) h
                  where l.t::time >= h.hora_inicio and l.t::time < h.hora_fin);
$function$

;

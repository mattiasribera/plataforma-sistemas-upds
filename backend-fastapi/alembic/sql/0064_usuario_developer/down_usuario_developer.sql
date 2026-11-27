-- Back to the 0042 resolver, then drop the flag.
create or replace function horarios.fn_nivel_de(p_rol text, p_usuario_id integer, p_modulo text)
returns text
language sql
stable
set search_path to 'horarios'
as $function$
  select coalesce(
    (select horarios.fn_nivel_por_rango(least(horarios.fn_rango_nivel(pu.nivel),
                                              horarios.fn_rango_nivel(m.nivel_maximo)))
       from horarios.permisos_usuario pu
       join horarios.modulos m on m.codigo = pu.modulo
      where pu.usuario_id = p_usuario_id and pu.modulo = p_modulo
        and p_rol is not null and p_rol <> 'invitado'),
    horarios.fn_nivel_defecto(p_rol, p_usuario_id, p_modulo));
$function$;

alter table public."Usuarios" drop column "EsDeveloper";

-- Developer flag: full access to every module, whatever the role says.
-- The role is left untouched, so a developer still shows as their role (Técnico).
alter table public."Usuarios"
  add column "EsDeveloper" boolean not null default false;

-- Same resolver as 0042 plus one first step: an active developer with a real role
-- (never Invitado) gets the module's nivel_maximo. Every guard goes through here
-- (Soporte require_modulo, the asignacion fn_puede_* predicates), so they all agree.
create or replace function horarios.fn_nivel_de(p_rol text, p_usuario_id integer, p_modulo text)
returns text
language sql
stable
set search_path to 'horarios'
as $function$
  select coalesce(
    (select m.nivel_maximo
       from horarios.modulos m
       join public."Usuarios" u on u."Id" = p_usuario_id
      where m.codigo = p_modulo
        and u."EsDeveloper" and u."Activo"
        and p_rol is not null and p_rol <> 'invitado'),
    (select horarios.fn_nivel_por_rango(least(horarios.fn_rango_nivel(pu.nivel),
                                              horarios.fn_rango_nivel(m.nivel_maximo)))
       from horarios.permisos_usuario pu
       join horarios.modulos m on m.codigo = pu.modulo
      where pu.usuario_id = p_usuario_id and pu.modulo = p_modulo
        and p_rol is not null and p_rol <> 'invitado'),
    horarios.fn_nivel_defecto(p_rol, p_usuario_id, p_modulo));
$function$;

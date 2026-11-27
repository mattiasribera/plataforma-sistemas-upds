-- Back to the 0042 fn_nivel_modulo and the 0021 fn_rol_actual, then drop the helper.
create or replace function horarios.fn_nivel_modulo(p_modulo text) returns text
language sql
stable
set search_path to 'horarios'
as $function$
  select horarios.fn_nivel_de(
    horarios.fn_rol_actual(),
    (select p.usuario_id from horarios.perfiles p where p.id = horarios.fn_usuario_actual()),
    p_modulo);
$function$;

create or replace function horarios.fn_rol_actual() returns text
language sql
stable
security definer
set search_path to 'horarios'
as $function$
  select rol from horarios.perfiles where id = horarios.fn_usuario_actual() and activo;
$function$;

drop function horarios.fn_ver_como();

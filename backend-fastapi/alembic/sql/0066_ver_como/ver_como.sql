-- QA "Ver como": a developer's request can run as another role.
-- FastAPI sets the transaction-local `app.rol_override` (a perfiles rol) next to
-- `app.usuario_id`; SQL honours it only when the session user is an active
-- developer (defence in depth: the API already rejects everyone else).

-- The simulated rol, or NULL when there is none or the session may not use it.
create function horarios.fn_ver_como() returns text
language sql
stable
security definer
set search_path to 'horarios'
as $function$
  select v.rol
    from (select nullif(current_setting('app.rol_override', true), '') as rol) v
    join horarios.perfiles p on p.id = horarios.fn_usuario_actual() and p.activo
    join public."Usuarios" u on u."Id" = p.usuario_id
   where u."EsDeveloper" and u."Activo"
     and p.rol <> 'invitado'
     and v.rol in ('admin', 'encargado', 'tecnico', 'auxiliar', 'decano');
$function$;

-- The session rol: the simulated one first, perfiles.rol otherwise.
create or replace function horarios.fn_rol_actual() returns text
language sql
stable
security definer
set search_path to 'horarios'
as $function$
  select coalesce(horarios.fn_ver_como(), rol)
    from horarios.perfiles where id = horarios.fn_usuario_actual() and activo;
$function$;

-- The session's level in a module. While simulating, the user is left out
-- (NULL), as in permisos_base_de: no developer flag, no per-user exceptions and
-- no CanViewDashboard layer, only the simulated role's defaults. fn_nivel_de
-- itself is untouched, so screens resolving other people's levels are not affected.
create or replace function horarios.fn_nivel_modulo(p_modulo text) returns text
language sql
stable
set search_path to 'horarios'
as $function$
  select horarios.fn_nivel_de(
    horarios.fn_rol_actual(),
    case when horarios.fn_ver_como() is null then
      (select p.usuario_id from horarios.perfiles p where p.id = horarios.fn_usuario_actual())
    end,
    p_modulo);
$function$;

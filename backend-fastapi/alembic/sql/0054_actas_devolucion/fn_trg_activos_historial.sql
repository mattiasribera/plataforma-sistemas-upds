CREATE OR REPLACE FUNCTION horarios.fn_trg_activos_historial()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'horarios'
AS $function$
declare
  v_por     uuid := horarios.fn_usuario_actual();
  v_uid     integer;
  v_fijado  text := nullif(current_setting('app.origen_activo', true), '');
  v_acta    bigint;
  v_origen  text;
  v_antes   text;
  v_despues text;
begin
  select u."Id" into v_uid
    from public."Usuarios" u
   where u."Id" = (select case when s ~ '^[0-9]{1,9}$' then s::integer end
                     from (select current_setting('app.usuario_id', true) as s) v);
  if v_fijado not in ('importacion', 'manual', 'sistema') then
    v_fijado := null;
  end if;
  if tg_op = 'INSERT' then
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, por, usuario_id, origen)
    values (new.id, 'alta', null, new.estado, v_por, v_uid,
            case when v_fijado = 'importacion' then 'importacion' else 'alta' end);
    return null;
  end if;
  if current_setting('app.acta_origen', true)
       in ('acta_emision', 'acta_anulacion', 'acta_devolucion') then
    select t.id into v_acta
      from horarios.actas t
     where t.id = (select case when s ~ '^[0-9]{1,18}$' then s::bigint end
                     from (select current_setting('app.acta_id', true) as s) v);
  end if;
  v_origen := case when v_acta is not null then current_setting('app.acta_origen', true)
                   else coalesce(v_fijado, case when v_uid is not null or v_por is not null
                                                then 'manual' else 'sistema' end) end;
  if new.estado is distinct from old.estado then
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, por, usuario_id, origen, acta_id)
    values (new.id, 'estado', old.estado, new.estado, v_por, v_uid, v_origen, v_acta);
  end if;
  if new.area_id is distinct from old.area_id then
    select a."Nombre" into v_antes from public."Areas" a where a."Id" = old.area_id;
    select a."Nombre" into v_despues from public."Areas" a where a."Id" = new.area_id;
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, detalle, por, usuario_id, origen, acta_id)
    values (new.id, 'area', old.area_id::text, new.area_id::text,
            left(coalesce(v_antes, '#' || old.area_id) || ' → '
                 || coalesce(v_despues, '#' || new.area_id), 500),
            v_por, v_uid, v_origen, v_acta);
  end if;
  if new.responsable is distinct from old.responsable then
    insert into horarios.activos_historial
           (activo_id, campo, valor_anterior, valor_nuevo, por, usuario_id, origen, acta_id)
    values (new.id, 'responsable', old.responsable, new.responsable, v_por, v_uid, v_origen, v_acta);
  end if;
  return null;
end $function$

;

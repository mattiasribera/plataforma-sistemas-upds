CREATE OR REPLACE FUNCTION horarios.fn_trg_lab_checklist_ticket()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'horarios'
AS $function$
declare
  a horarios.atenciones%rowtype;
begin
  -- A draft has no ticket yet: it keeps its own lab, tipo and turno, on today's La Paz day.
  if new.atencion_id is null then
    new.fecha := coalesce(new.fecha, (now() at time zone 'America/La_Paz')::date);
    return new;
  end if;
  select * into a from horarios.atenciones where id = new.atencion_id;
  if not found then
    raise exception 'El ticket % no existe.', new.atencion_id using errcode = '23503';
  end if;
  if a.tipo not in ('apertura_lab', 'cierre_lab') then
    raise exception 'Solo los tickets de abrir o cerrar laboratorio llevan checklist.';
  end if;
  new.lote := a.lote;
  new.tipo := case a.tipo when 'apertura_lab' then 'apertura' else 'cierre' end;
  new.ambiente_id := a.ambiente_id;
  new.fecha := (a.creado_en at time zone 'America/La_Paz')::date;
  new.turno := a.turno;
  return new;
end $function$
;

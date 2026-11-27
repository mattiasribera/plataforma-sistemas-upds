CREATE OR REPLACE FUNCTION horarios.fn_trg_insumo_movimiento_inmutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'horarios'
AS $function$
begin
  if tg_op = 'DELETE' then
    if current_setting('app.purga_insumos', true) = '1' then
      return old;
    end if;
    raise exception 'Los movimientos de insumos no se eliminan: registra un ajuste.';
  end if;
  if (new.id, new.insumo_id, new.tipo_movimiento, new.cantidad, new.motivo, new.referencia,
      new.created_at)
       is distinct from
     (old.id, old.insumo_id, old.tipo_movimiento, old.cantidad, old.motivo, old.referencia,
      old.created_at)
     or (new.area_id is distinct from old.area_id and new.area_id is not null)
     or (new.activo_id is distinct from old.activo_id and new.activo_id is not null)
     or (new.atencion_id is distinct from old.atencion_id and new.atencion_id is not null)
     or (new.usuario_id is distinct from old.usuario_id and new.usuario_id is not null)
     or (new.por is distinct from old.por and new.por is not null) then
    raise exception 'Los movimientos de insumos no se modifican: registra un ajuste.';
  end if;
  return new;
end $function$

;

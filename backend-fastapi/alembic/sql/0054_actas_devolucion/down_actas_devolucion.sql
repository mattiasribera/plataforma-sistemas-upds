-- Refuse while 0054 data exists: dropping it would lose returns silently.
DO $$
begin
  if exists (select 1 from horarios.actas where tipo = 'devolucion')
     or exists (select 1 from horarios.activos_historial where origen = 'acta_devolucion') then
    raise exception 'Hay actas de devolución registradas: no se puede bajar a 0053.';
  end if;
end $$;
ALTER TABLE horarios.activos_historial DROP CONSTRAINT activos_historial_origen_check;
ALTER TABLE horarios.activos_historial ADD CONSTRAINT activos_historial_origen_check CHECK (
  origen IN ('alta', 'manual', 'importacion', 'sistema', 'acta_emision', 'acta_anulacion'));
ALTER TABLE horarios.actas_items
  DROP COLUMN estado_anterior,
  DROP COLUMN estado_destino;
DROP INDEX horarios.actas_tipo_idx;
ALTER TABLE horarios.actas DROP COLUMN tipo;

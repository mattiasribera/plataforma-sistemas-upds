-- 0052 downgrade: drop what actas.sql created. The 0050 body of
-- fn_trg_activos_historial and the 0051 body of
-- fn_trg_insumo_movimiento_inmutable are restored afterwards from
-- orig_fn_trg_activos_historial.sql and
-- orig_fn_trg_insumo_movimiento_inmutable.sql (see the migration).
-- History rows written by an acta fall back to the origen 0050 would have
-- recorded for a session user ('manual').
UPDATE horarios.activos_historial SET origen = 'manual'
 WHERE origen IN ('acta_emision', 'acta_anulacion');
ALTER TABLE horarios.activos_historial DROP CONSTRAINT activos_historial_origen_check;
ALTER TABLE horarios.activos_historial ADD CONSTRAINT activos_historial_origen_check CHECK (
  origen IN ('alta', 'manual', 'importacion', 'sistema'));
DROP INDEX horarios.activos_historial_acta_idx;
ALTER TABLE horarios.activos_historial DROP COLUMN acta_id;

DROP TABLE horarios.actas_items;
DROP INDEX horarios.insumos_movimientos_acta_idx;
ALTER TABLE horarios.insumos_movimientos DROP COLUMN acta_id;
DROP TABLE horarios.actas;
DROP TABLE horarios.actas_correlativos;
DROP FUNCTION horarios.fn_trg_acta_item_borrador_unico();
DROP FUNCTION horarios.fn_trg_acta_normalizar();

DROP TRIGGER trg_insumos_minimo_aviso ON horarios.insumos;
DROP FUNCTION horarios.fn_trg_insumo_minimo_aviso();

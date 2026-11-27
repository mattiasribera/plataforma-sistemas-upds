-- 0051 downgrade: drop what insumos.sql created and restore avisos_tipo_check (0048).
DROP VIEW horarios.v_insumos_stock;
DROP TABLE horarios.insumos_movimientos;
DROP TABLE horarios.insumos;
DROP FUNCTION horarios.fn_trg_insumo_movimiento_inmutable();
DROP FUNCTION horarios.fn_trg_insumo_stock_bajo();
DROP FUNCTION horarios.fn_trg_insumo_movimiento();
DROP FUNCTION horarios.fn_trg_insumo_normalizar();
DROP FUNCTION horarios.fn_stock_insumo(bigint);
DROP FUNCTION horarios.fn_insumo_unidad(integer, text);
DROP FUNCTION horarios.fn_insumo_delta(text, integer);

DELETE FROM horarios.avisos WHERE tipo = 'stock_bajo';
ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN
  ('atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento',
   'escalado_soporte', 'devuelto_lab', 'suplencia_solicitada', 'suplencia_resuelta'));

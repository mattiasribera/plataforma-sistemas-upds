-- 0054: return / withdrawal actas (feature actas-devolucion).
ALTER TABLE horarios.actas
  ADD COLUMN tipo text NOT NULL DEFAULT 'entrega'
    CONSTRAINT actas_tipo_check CHECK (tipo IN ('entrega', 'devolucion'));
CREATE INDEX actas_tipo_idx ON horarios.actas (tipo);
COMMENT ON COLUMN horarios.actas.tipo IS
  'entrega: assets/insumos handed to an área; devolucion: assets returned to an área (deposit) or written off. Same ACTA-YYYY-NNN sequence.';

-- Devolución asset lines say where the asset goes; the snapshot keeps its estado.
ALTER TABLE horarios.actas_items
  ADD COLUMN estado_destino text
    CONSTRAINT actas_items_estado_destino_check
    CHECK (estado_destino IS NULL OR (estado_destino IN ('en_deposito', 'baja') AND activo_id IS NOT NULL)),
  ADD COLUMN estado_anterior text;

ALTER TABLE horarios.activos_historial DROP CONSTRAINT activos_historial_origen_check;
ALTER TABLE horarios.activos_historial ADD CONSTRAINT activos_historial_origen_check CHECK (
  origen IN ('alta', 'manual', 'importacion', 'sistema', 'acta_emision', 'acta_anulacion',
             'acta_devolucion'));

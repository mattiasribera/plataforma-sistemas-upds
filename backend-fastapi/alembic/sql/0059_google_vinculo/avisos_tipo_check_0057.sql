-- avisos_tipo_check as left by 0057_mantenimiento_preventivo (pg_get_constraintdef), restored by the 0059 downgrade.
ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK ((tipo = ANY (ARRAY['atencion_urgente'::text, 'solicitud_baja'::text, 'cierre_pendiente'::text, 'novedad'::text, 'vencimiento'::text, 'escalado_soporte'::text, 'devuelto_lab'::text, 'suplencia_solicitada'::text, 'suplencia_resuelta'::text, 'stock_bajo'::text, 'lab_sin_apertura'::text, 'mantenimiento_vencido'::text])));

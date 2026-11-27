-- 0048 downgrade: drop what suplencias.sql created and restore avisos_tipo_check (0045).
DROP TRIGGER trg_suplencias_aviso ON horarios.suplencias;
DROP TRIGGER trg_suplencias ON horarios.suplencias;
DROP FUNCTION horarios.fn_trg_suplencia_aviso();
DROP FUNCTION horarios.fn_trg_suplencia();
DROP FUNCTION horarios.fn_turnos_del_dia(uuid, date);
DROP FUNCTION horarios.fn_nombre_turno(text);
DROP TABLE horarios.suplencias;

DELETE FROM horarios.avisos WHERE tipo IN ('suplencia_solicitada', 'suplencia_resuelta');
ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN
  ('atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento',
   'escalado_soporte', 'devuelto_lab'));

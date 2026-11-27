-- 0057 downgrade: drop the trigger on atenciones, the functions, the tables and the avisos.
DROP TRIGGER trg_atenciones_mantenimiento ON horarios.atenciones;
DROP FUNCTION horarios.fn_trg_mantenimiento_preventivo();
DROP FUNCTION horarios.fn_avisar_mantenimiento_vencido(timestamptz);
DROP TABLE horarios.mantenimiento_avisados;
DROP TABLE horarios.mantenimiento_registros;
DROP FUNCTION horarios.fn_trg_mantenimiento_ultimo();
DROP TABLE horarios.mantenimiento_planes;
DROP FUNCTION horarios.fn_trg_mantenimiento_plan_actualizado();
DROP FUNCTION horarios.fn_mantenimiento_semaforo(integer);
DROP FUNCTION horarios.fn_mantenimiento_proximo(timestamptz, timestamptz, integer);
DELETE FROM horarios.avisos WHERE tipo = 'mantenimiento_vencido';

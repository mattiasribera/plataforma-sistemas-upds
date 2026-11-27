-- 0055 downgrade: drop the check function, its dedupe table, the avisos it wrote and the flag.
DROP FUNCTION horarios.fn_avisar_labs_sin_apertura(timestamptz);
DROP TABLE horarios.labs_sin_apertura_avisados;
DELETE FROM horarios.avisos WHERE tipo = 'lab_sin_apertura';
DROP INDEX horarios.ambientes_alerta_sin_apertura_idx;
ALTER TABLE horarios.ambientes DROP COLUMN alerta_sin_apertura;

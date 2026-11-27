DROP FUNCTION IF EXISTS horarios.fn_deshacer_ultimo_periodo();
DROP FUNCTION IF EXISTS horarios.fn_cerrar_periodo(text);
DROP FUNCTION IF EXISTS horarios.fn_competencia_actual();
DROP FUNCTION IF EXISTS horarios.fn_inicio_periodo_actual();
DROP FUNCTION IF EXISTS horarios.fn_ranking_competencia(timestamptz, timestamptz);
DROP FUNCTION IF EXISTS horarios.fn_unidad_ticket(text, uuid, bigint);
DROP TABLE IF EXISTS horarios.periodos_competencia;

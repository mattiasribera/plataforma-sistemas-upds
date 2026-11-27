-- S1 (upstream script 42): cesiones and reubicaciones in one list.
-- A reubicación (the class goes to another lab/room because its own is busy)
-- is shown like a cesión: "Ambiente cedido". Per relocated class day: who
-- leaves, where to, and what occupies its lab in that slot (viene).
-- Adapted to our schema: fn_ocupaciones takes two extra "ignorar" ids, and an
-- optional p_hasta bounds the range (the occupancy panels ask for one week).
CREATE FUNCTION horarios.fn_cedidos_por_reubicacion(p_desde date DEFAULT NULL, p_hasta date DEFAULT NULL)
RETURNS TABLE (
  reubicacion_id        bigint,
  asignacion_horario_id bigint,
  asignacion_id         bigint,
  fecha                 date,
  dia_semana            smallint,
  hora_inicio           time,
  hora_fin              time,
  ambiente_id           bigint,
  docente               text,
  materia               text,
  destino               text,
  motivo                text,
  reserva_id            bigint,
  viene_titulo          text,
  viene_detalle         text
)
LANGUAGE sql STABLE
SET search_path TO 'horarios'
AS $$
  select r.id, h.id, a.id, r.fecha, h.dia_semana::smallint, h.hora_inicio, h.hora_fin, h.ambiente_id,
         trim(d.apellidos || ' ' || d.nombres), m.nombre,
         coalesce(am.codigo, nullif(r.aula_destino, '')),
         r.motivo, r.reserva_id,
         o.titulo, o.detalle
    from horarios.reubicaciones r
    join horarios.asignacion_horarios h on h.id = r.asignacion_horario_id
    join horarios.asignaciones a        on a.id = h.asignacion_id
    join horarios.docentes d            on d.id = a.docente_id
    join horarios.materias m            on m.id = a.materia_id
    left join horarios.ambientes am     on am.id = r.ambiente_destino_id
    left join lateral (
      select x.titulo, x.detalle
        from horarios.fn_ocupaciones(r.fecha, r.fecha, null, null) x
       where x.ambiente_id = h.ambiente_id
         and x.asignacion_horario_id is distinct from h.id
         and x.hora_inicio < h.hora_fin and h.hora_inicio < x.hora_fin
       order by x.prioridad desc, x.hora_inicio
       limit 1
    ) o on true
   where (p_desde is null or r.fecha >= p_desde)
     and (p_hasta is null or r.fecha <= p_hasta)
   order by r.fecha, h.hora_inicio, r.id;
$$;

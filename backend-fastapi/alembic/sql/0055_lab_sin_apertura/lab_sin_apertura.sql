-- 0055: aviso `lab_sin_apertura` (feature lab-sin-apertura, B1).

ALTER TABLE horarios.ambientes
  ADD COLUMN alerta_sin_apertura boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN horarios.ambientes.alerta_sin_apertura IS
  'Warn when a class starts and nobody registered the lab opening (off by default).';

-- Partial index: the read-time check exits early when no lab has the alert on.
CREATE INDEX ambientes_alerta_sin_apertura_idx ON horarios.ambientes (id)
  WHERE alerta_sin_apertura;

ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo = ANY (ARRAY[
  'atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento',
  'escalado_soporte', 'devuelto_lab', 'suplencia_solicitada', 'suplencia_resuelta',
  'stock_bajo', 'lab_sin_apertura']));

-- One warning per lab, La Paz date and turno (whoever reads first sends it).
CREATE TABLE horarios.labs_sin_apertura_avisados (
  ambiente_id bigint NOT NULL REFERENCES horarios.ambientes(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  turno text NOT NULL CHECK (turno IN ('M', 'MD', 'T', 'N')),
  creado_en timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ambiente_id, fecha, turno)
);

-- Read-time check (no scheduler), run on every GET /avisos and /avisos/conteo:
-- for each lab with alerta_sin_apertura, today's occupations (fn_ocupaciones: clase,
-- cesión, reserva; feriados and reubicaciones applied) that started at least 15 minutes
-- ago (grace period), grouped by the turno whose window (fn_horario_del_dia) holds the
-- start (overlapping windows: the later shift, same tie-break as fn_turno_horario_de).
-- A turno without an apertura_lab ticket for that lab and La Paz date warns the encargados
-- and the perfiles on shift once. Returns the avisos inserted. No SECURITY DEFINER: the
-- API connects with the owner role and the function only writes avisos and its dedupe rows.
CREATE FUNCTION horarios.fn_avisar_labs_sin_apertura(p_momento timestamptz DEFAULT now())
    RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  c_gracia constant interval := interval '15 minutes';
  v_local timestamp := p_momento at time zone 'America/La_Paz';
  v_hoy date := (p_momento at time zone 'America/La_Paz')::date;
  v_destinatarios uuid[];
  v_total integer;
begin
  if not exists (select 1 from horarios.ambientes where alerta_sin_apertura) then
    return 0;
  end if;
  v_destinatarios := array(
    select distinct d
      from unnest(horarios.fn_perfiles_con_rol('{encargado}')
                  || array(select horarios.fn_perfiles_en_turno(p_momento))) d
     where d is not null);
  if cardinality(v_destinatarios) = 0 then
    return 0;
  end if;

  with turnos as (
    select t.turno, h.hora_inicio, h.hora_fin
      from unnest(array['M', 'MD', 'T', 'N']) t(turno)
      cross join lateral horarios.fn_horario_del_dia(t.turno, v_hoy) h
  ), tarde as (
    select o.ambiente_id, o.hora_inicio, o.origen, o.titulo,
           (select t.turno from turnos t
             where t.hora_inicio <= o.hora_inicio and o.hora_inicio < t.hora_fin
             order by t.hora_inicio desc
             limit 1) as turno
      from horarios.fn_ocupaciones(v_hoy, v_hoy) o
      join horarios.ambientes a on a.id = o.ambiente_id and a.alerta_sin_apertura
     where v_hoy + o.hora_inicio + c_gracia <= v_local
  ), primeras as (
    select distinct on (x.ambiente_id, x.turno) x.*
      from tarde x
     where x.turno is not null
       and not exists (
             select 1 from horarios.atenciones ap
              where ap.ambiente_id = x.ambiente_id and ap.tipo = 'apertura_lab'
                and ap.turno = x.turno
                and (ap.creado_en at time zone 'America/La_Paz')::date = v_hoy)
     order by x.ambiente_id, x.turno, x.hora_inicio
  ), nuevos as (
    insert into horarios.labs_sin_apertura_avisados (ambiente_id, fecha, turno)
    select p.ambiente_id, v_hoy, p.turno from primeras p
    on conflict do nothing
    returning ambiente_id, turno
  )
  insert into horarios.avisos (destinatario_id, tipo, titulo, enlace)
  select d, 'lab_sin_apertura',
         left(a.codigo || ' sin apertura: '
              || case p.origen when 'clase' then 'clase'
                               when 'cesion' then 'clase cedida'
                               else 'evento' end
              || ' de ' || to_char(p.hora_inicio, 'HH24:MI')
              || coalesce(' (' || nullif(p.titulo, '') || ')', ''), 200),
         '/laboratorios?lab=' || p.ambiente_id
    from nuevos n
    join primeras p on p.ambiente_id = n.ambiente_id and p.turno = n.turno
    join horarios.ambientes a on a.id = p.ambiente_id
    cross join unnest(v_destinatarios) d;
  get diagnostics v_total = row_count;
  return v_total;
end $$;

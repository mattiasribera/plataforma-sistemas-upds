-- 0048: horarios.suplencias, its rules and avisos, and fn_turnos_del_dia.

ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo IN
  ('atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento',
   'escalado_soporte', 'devuelto_lab', 'suplencia_solicitada', 'suplencia_resuelta'));

CREATE TABLE horarios.suplencias (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fecha date NOT NULL,
  turno text NOT NULL CONSTRAINT suplencias_turno_check CHECK (turno IN ('M', 'MD', 'T', 'N')),
  titular_id uuid NOT NULL REFERENCES horarios.perfiles(id) ON DELETE CASCADE,
  suplente_id uuid NOT NULL REFERENCES horarios.perfiles(id) ON DELETE CASCADE,
  ambiente_id bigint REFERENCES horarios.ambientes(id) ON DELETE SET NULL,
  motivo text NOT NULL
    CONSTRAINT suplencias_motivo_check CHECK (char_length(btrim(motivo)) BETWEEN 3 AND 300),
  estado text NOT NULL DEFAULT 'pendiente'
    CONSTRAINT suplencias_estado_check
    CHECK (estado IN ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  solicitada_por uuid DEFAULT horarios.fn_usuario_actual()
    REFERENCES horarios.perfiles(id) ON DELETE SET NULL,
  resuelta_por uuid REFERENCES horarios.perfiles(id) ON DELETE SET NULL,
  resuelta_en timestamptz,
  nota_resolucion text
    CONSTRAINT suplencias_nota_check
    CHECK (nota_resolucion IS NULL OR char_length(nota_resolucion) <= 300),
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT suplencias_distintos CHECK (titular_id <> suplente_id),
  CONSTRAINT suplencias_resuelta CHECK (estado = 'pendiente' OR resuelta_en IS NOT NULL)
);

CREATE UNIQUE INDEX suplencias_una_aprobada ON horarios.suplencias (titular_id, fecha, turno)
  WHERE estado = 'aprobada';
CREATE UNIQUE INDEX suplencias_suplente_turno ON horarios.suplencias (suplente_id, fecha, turno)
  WHERE estado = 'aprobada';
CREATE INDEX suplencias_fecha_idx ON horarios.suplencias (fecha, estado);
CREATE INDEX suplencias_pendientes_idx ON horarios.suplencias (creado_en)
  WHERE estado = 'pendiente';
CREATE INDEX suplencias_ambiente_idx ON horarios.suplencias (ambiente_id);
CREATE INDEX suplencias_solicitada_por_idx ON horarios.suplencias (solicitada_por);
CREATE INDEX suplencias_resuelta_por_idx ON horarios.suplencias (resuelta_por);

CREATE FUNCTION horarios.fn_nombre_turno(p_turno text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'horarios'
    AS $$
  select case p_turno when 'M' then 'Mañana' when 'MD' then 'Mediodía'
                      when 'T' then 'Tarde' when 'N' then 'Noche' else p_turno end;
$$;

-- The turnos a person works on a date: their own (fn_turno_del_dia, Saturday plan
-- included) unless an approved suplencia covers it, plus the ones they cover.
CREATE FUNCTION horarios.fn_turnos_del_dia(
    p_perfil uuid,
    p_fecha date DEFAULT ((now() AT TIME ZONE 'America/La_Paz'::text))::date)
  RETURNS SETOF text
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select b.turno
    from (select horarios.fn_turno_del_dia(p_perfil, p_fecha) as turno) b
   where b.turno is not null
     and not exists (select 1 from horarios.suplencias s
                      where s.titular_id = p_perfil and s.fecha = p_fecha
                        and s.turno = b.turno and s.estado = 'aprobada')
  union
  select s.turno from horarios.suplencias s
   where s.suplente_id = p_perfil and s.fecha = p_fecha and s.estado = 'aprobada';
$$;

-- BEFORE INSERT/UPDATE: a resolved suplencia is final (an approved one can still
-- be cancelled); a pending or approved one must name the titular's real turno, an
-- active auxiliar/encargado as suplente, and a turno that does not overlap any
-- turno the suplente already works that date (own or covered).
CREATE FUNCTION horarios.fn_trg_suplencia() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_titular text;
  v_suplente text;
  v_rol text;
  v_activo boolean;
  v_ini time;
  v_fin time;
  r record;
begin
  if tg_op = 'UPDATE' then
    if old.estado in ('rechazada', 'cancelada')
       or (old.estado = 'aprobada' and new.estado not in ('aprobada', 'cancelada')) then
      raise exception 'Esta suplencia ya fue resuelta.' using errcode = 'LS409';
    end if;
  end if;
  -- Leaving 'pendiente' stamps when and who resolved it (the requester by default).
  if new.estado <> 'pendiente' and (tg_op = 'INSERT' or old.estado is distinct from new.estado) then
    new.resuelta_en := coalesce(new.resuelta_en, now());
    new.resuelta_por := coalesce(new.resuelta_por, horarios.fn_usuario_actual());
  end if;
  if tg_op = 'UPDATE' then
    if (new.estado, new.fecha, new.turno, new.titular_id, new.suplente_id)
       is not distinct from (old.estado, old.fecha, old.turno, old.titular_id, old.suplente_id)
       or new.estado not in ('pendiente', 'aprobada') then
      return new;
    end if;
  elsif new.estado not in ('pendiente', 'aprobada') then
    raise exception 'Una suplencia nueva queda pendiente o aprobada.';
  end if;

  if new.titular_id = new.suplente_id then
    raise exception 'Quien cubre debe ser otra persona.';
  end if;
  select nombre_completo into v_titular from horarios.perfiles where id = new.titular_id;
  if horarios.fn_turno_del_dia(new.titular_id, new.fecha) is distinct from new.turno then
    raise exception '% no tiene el turno % el %.',
      coalesce(v_titular, 'El titular'), horarios.fn_nombre_turno(new.turno),
      to_char(new.fecha, 'DD/MM/YYYY');
  end if;

  select rol, activo, nombre_completo into v_rol, v_activo, v_suplente
    from horarios.perfiles where id = new.suplente_id;
  if v_rol is null or not v_activo or v_rol not in ('auxiliar', 'encargado') then
    raise exception 'Quien cubre debe ser un auxiliar o encargado activo.';
  end if;

  select h.hora_inicio, h.hora_fin into v_ini, v_fin
    from horarios.fn_horario_del_dia(new.turno, new.fecha) h;
  for r in
    select x.turno, h.hora_inicio, h.hora_fin,
           exists (select 1 from horarios.suplencias s
                    where s.suplente_id = new.suplente_id and s.fecha = new.fecha
                      and s.turno = x.turno and s.estado = 'aprobada') as cubre
      from horarios.fn_turnos_del_dia(new.suplente_id, new.fecha) x(turno)
      cross join lateral horarios.fn_horario_del_dia(x.turno, new.fecha) h
  loop
    if r.hora_inicio < v_fin and v_ini < r.hora_fin then
      raise exception '% ya % el turno % (%–%) ese día y se cruza con % (%–%).',
        v_suplente, case when r.cubre then 'cubre' else 'tiene' end,
        horarios.fn_nombre_turno(r.turno),
        to_char(r.hora_inicio, 'HH24:MI'), to_char(r.hora_fin, 'HH24:MI'),
        horarios.fn_nombre_turno(new.turno), to_char(v_ini, 'HH24:MI'), to_char(v_fin, 'HH24:MI');
    end if;
  end loop;
  return new;
end $$;

CREATE TRIGGER trg_suplencias
  BEFORE INSERT OR UPDATE ON horarios.suplencias
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_suplencia();

-- AFTER: a new request warns encargados and admins; an approval or a rejection
-- warns titular and suplente (fn_avisar skips the author).
CREATE FUNCTION horarios.fn_trg_suplencia_aviso() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_titular text;
  v_suplente text;
  v_cual text;
begin
  select nombre_completo into v_titular from horarios.perfiles where id = new.titular_id;
  select nombre_completo into v_suplente from horarios.perfiles where id = new.suplente_id;
  v_cual := horarios.fn_nombre_turno(new.turno) || ' del ' || to_char(new.fecha, 'DD/MM');
  if tg_op = 'INSERT' and new.estado = 'pendiente' then
    perform horarios.fn_avisar(
      array(select p.id from horarios.perfiles p
             where p.activo and p.rol in ('encargado', 'admin')),
      'suplencia_solicitada',
      'Suplencia por aprobar: ' || v_suplente || ' cubriría a ' || v_titular || ', ' || v_cual,
      '/auxiliares',
      coalesce(new.solicitada_por, horarios.fn_usuario_actual()));
  elsif new.estado in ('aprobada', 'rechazada')
        and (tg_op = 'INSERT' or old.estado is distinct from new.estado) then
    perform horarios.fn_avisar(
      array[new.titular_id, new.suplente_id],
      'suplencia_resuelta',
      case when new.estado = 'aprobada'
           then 'Suplencia aprobada: ' || v_suplente || ' cubre a ' || v_titular
           else 'Suplencia rechazada: ' || v_suplente || ' no cubrirá a ' || v_titular
      end || ', ' || v_cual,
      '/mi-turno',
      horarios.fn_usuario_actual());
  end if;
  return null;
end $$;

CREATE TRIGGER trg_suplencias_aviso
  AFTER INSERT OR UPDATE OF estado ON horarios.suplencias
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_suplencia_aviso();

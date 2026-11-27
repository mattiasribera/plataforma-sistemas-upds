"""Schema `horarios`: tickets registered out of turno ("fuera de turno").

Ported from franconex/ASIGNACION_DE-HORARIOS@6e6ddeb (script
41_ticket_fuera_de_turno.sql); it reverses the G3 omission of Django's
"fuera de turno". With our role model it applies to perfil rol 'auxiliar'
(Soporte "Auxiliar") only: encargados, técnicos and the Jefe work any turno.

- `atenciones.fuera_de_turno` (not null, default false), never written by
  the client: trigger trg_atenciones_fuera_de_turno sets it on insert and keeps
  it on update.
- fn_fuera_de_turno(perfil, momento): true when the auxiliar has no turno
  that day (fn_turno_del_dia, Saturday plan included, from 0034) or the La Paz
  time is outside that date's hours (fn_horario_del_dia).
- Rows migrated from Django (M6) carry Django's flag in
  `detalles.migracion.fuera_de_turno`; it wins over the computed value, at
  insert and in the backfill of existing rows (done with the triggers off so
  `actualizado_en` is not touched).
- fn_dashboard_laboratorios adds kpis.fuera_de_turno, `fuera_por_turno` and
  `fuera_por_auxiliar` (Django lab dashboard breakdowns).

Revision ID: 0035_horarios_fuera_de_turno
Revises: 0034_horarios_turno_del_dia
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0035_horarios_fuera_de_turno"
down_revision: str | None = "0034_horarios_turno_del_dia"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
ALTER TABLE horarios.atenciones
  ADD COLUMN fuera_de_turno boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN horarios.atenciones.fuera_de_turno IS
  'The auxiliar registered it out of its turno of the day (set by the database).';

CREATE FUNCTION horarios.fn_fuera_de_turno(p_perfil uuid, p_momento timestamptz)
RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  with l as (select (p_momento at time zone 'America/La_Paz') as t),
       x as (select horarios.fn_turno_del_dia(p_perfil, l.t::date) as turno,
                    l.t::date as fecha, l.t::time as hora
               from l)
  select case
    when (select p.rol from horarios.perfiles p where p.id = p_perfil)
         is distinct from 'auxiliar' then false
    when x.turno is null then true
    else not exists (select 1 from horarios.fn_horario_del_dia(x.turno, x.fecha) h
                      where x.hora >= h.hora_inicio and x.hora < h.hora_fin)
  end
  from x;
$$;

CREATE FUNCTION horarios.fn_trg_atencion_fuera_de_turno() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
begin
  if tg_op = 'INSERT' then
    new.fuera_de_turno := coalesce(
      (new.detalles -> 'migracion' ->> 'fuera_de_turno')::boolean,
      horarios.fn_fuera_de_turno(new.auxiliar_id, coalesce(new.creado_en, now())),
      false);
  else
    new.fuera_de_turno := old.fuera_de_turno;
  end if;
  return new;
end $$;

CREATE TRIGGER trg_atenciones_fuera_de_turno
  BEFORE INSERT OR UPDATE OF fuera_de_turno ON horarios.atenciones
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_atencion_fuera_de_turno();

ALTER TABLE horarios.atenciones DISABLE TRIGGER trg_atenciones_fuera_de_turno;
ALTER TABLE horarios.atenciones DISABLE TRIGGER trg_atenciones_actualizado;
UPDATE horarios.atenciones a
   SET fuera_de_turno = coalesce(
         (a.detalles -> 'migracion' ->> 'fuera_de_turno')::boolean,
         horarios.fn_fuera_de_turno(a.auxiliar_id, a.creado_en),
         false)
 WHERE a.detalles ? 'migracion' OR a.auxiliar_id IS NOT NULL;
ALTER TABLE horarios.atenciones ENABLE TRIGGER trg_atenciones_actualizado;
ALTER TABLE horarios.atenciones ENABLE TRIGGER trg_atenciones_fuera_de_turno;

CREATE OR REPLACE FUNCTION horarios.fn_dashboard_laboratorios(
    p_desde date, p_hasta date, p_turno text DEFAULT NULL, p_ambiente_id bigint DEFAULT NULL)
    RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO 'horarios'
    AS $$
declare
  v_zona constant text := 'America/La_Paz';
  v_anio date := date_trunc('year', p_hasta)::date;
  r jsonb;
begin
  if not horarios.fn_puede_gestionar_auxiliares() then
    raise exception 'Solo el administrador o el encargado pueden ver el dashboard.';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or (p_hasta - p_desde) > 400 then
    raise exception 'Rango de fechas inválido.';
  end if;
  if p_turno is not null and p_turno not in ('M', 'MD', 'T', 'N') then
    raise exception 'Turno inválido.';
  end if;

  with f as (   -- tickets matching the turno/lab filters, with their local day
    select a.*, (a.creado_en at time zone v_zona)::date as dia
      from horarios.atenciones a
     where (p_turno is null or a.turno = p_turno)
       and (p_ambiente_id is null or a.ambiente_id = p_ambiente_id)
  ),
  t as (select * from f where dia between p_desde and p_hasta),
  labs as (
    select am.id, am.codigo, am.color, count(*) as total
      from t join horarios.ambientes am on am.id = t.ambiente_id
     group by am.id, am.codigo, am.color
  ),
  turnos as (
    select h.turno, h.hora_inicio, (select count(*) from t where t.turno = h.turno) as total
      from horarios.horarios_turno h
  )
  select jsonb_build_object(
    'kpis', jsonb_build_object(
      'total', (select count(*) from t),
      'lab_top', (select jsonb_build_object('codigo', codigo, 'total', total)
                    from labs order by total desc, codigo limit 1),
      'turno_top', (select jsonb_build_object('turno', turno, 'total', total)
                      from turnos where total > 0 order by total desc, hora_inicio limit 1),
      'auxiliares_activos', (select count(distinct auxiliar_id) from t),
      'fuera_de_turno', (select count(*) from t where t.fuera_de_turno)
    ),
    'por_lab', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', l.id, 'codigo', l.codigo, 'color', l.color, 'total', l.total,
               'top_tipo', (select t.tipo from t where t.ambiente_id = l.id
                             group by t.tipo order by count(*) desc, t.tipo limit 1),
               'top_turno', (select t.turno from t where t.ambiente_id = l.id
                              group by t.turno order by count(*) desc, t.turno limit 1)
             ) order by l.total desc, l.codigo), '[]')
        from labs l
    ),
    'por_tipo', (
      select coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'total', n)
                                order by n desc, tipo), '[]')
        from (select tipo, count(*) n from t group by tipo) x
    ),
    'por_turno', (
      select coalesce(jsonb_agg(jsonb_build_object('turno', turno, 'total', total)
                                order by hora_inicio), '[]')
        from turnos
    ),
    'por_medio', (
      select coalesce(jsonb_agg(jsonb_build_object('medio', medio_solicitud, 'total', n)
                                order by n desc, medio_solicitud), '[]')
        from (select medio_solicitud, count(*) n from t group by medio_solicitud) x
    ),
    'fuera_por_turno', (   -- Django fuera_por_turno
      select coalesce(jsonb_agg(jsonb_build_object(
               'turno', h.turno, 'total', h.total,
               'fuera', (select count(*) from t where t.turno = h.turno and t.fuera_de_turno)
             ) order by h.hora_inicio), '[]')
        from turnos h
    ),
    'fuera_por_auxiliar', (   -- Django fuera_por_auxiliar: who registers out of turno
      select coalesce(jsonb_agg(jsonb_build_object(
               'perfil_id', x.auxiliar_id, 'nombre', p.nombre_completo,
               'total', x.total, 'fuera', x.fuera
             ) order by x.fuera desc, p.nombre_completo), '[]')
        from (select auxiliar_id, count(*) total, count(*) filter (where fuera_de_turno) fuera
                from t where auxiliar_id is not null group by auxiliar_id) x
        join horarios.perfiles p on p.id = x.auxiliar_id
       where x.fuera > 0
    ),
    'por_mes', (   -- year trend: January .. the month of p_hasta
      select coalesce(jsonb_agg(jsonb_build_object(
               'mes', to_char(m, 'YYYY-MM'),
               'total', (select count(*) from f
                          where f.dia >= m::date and f.dia < (m + interval '1 month')::date
                            and f.dia <= p_hasta)
             ) order by m), '[]')
        from generate_series(v_anio, date_trunc('month', p_hasta)::date, interval '1 month') m
    )
  ) into r;
  return r;
end $$;
"""

# 0024's version, restored on downgrade.
DOWNGRADE = r"""
CREATE OR REPLACE FUNCTION horarios.fn_dashboard_laboratorios(
    p_desde date, p_hasta date, p_turno text DEFAULT NULL, p_ambiente_id bigint DEFAULT NULL)
    RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO 'horarios'
    AS $$
declare
  v_zona constant text := 'America/La_Paz';
  v_anio date := date_trunc('year', p_hasta)::date;
  r jsonb;
begin
  if not horarios.fn_puede_gestionar_auxiliares() then
    raise exception 'Solo el administrador o el encargado pueden ver el dashboard.';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or (p_hasta - p_desde) > 400 then
    raise exception 'Rango de fechas inválido.';
  end if;
  if p_turno is not null and p_turno not in ('M', 'MD', 'T', 'N') then
    raise exception 'Turno inválido.';
  end if;

  with f as (   -- tickets matching the turno/lab filters, with their local day
    select a.*, (a.creado_en at time zone v_zona)::date as dia
      from horarios.atenciones a
     where (p_turno is null or a.turno = p_turno)
       and (p_ambiente_id is null or a.ambiente_id = p_ambiente_id)
  ),
  t as (select * from f where dia between p_desde and p_hasta),
  labs as (
    select am.id, am.codigo, am.color, count(*) as total
      from t join horarios.ambientes am on am.id = t.ambiente_id
     group by am.id, am.codigo, am.color
  ),
  turnos as (
    select h.turno, h.hora_inicio, (select count(*) from t where t.turno = h.turno) as total
      from horarios.horarios_turno h
  )
  select jsonb_build_object(
    'kpis', jsonb_build_object(
      'total', (select count(*) from t),
      'lab_top', (select jsonb_build_object('codigo', codigo, 'total', total)
                    from labs order by total desc, codigo limit 1),
      'turno_top', (select jsonb_build_object('turno', turno, 'total', total)
                      from turnos where total > 0 order by total desc, hora_inicio limit 1),
      'auxiliares_activos', (select count(distinct auxiliar_id) from t)
    ),
    'por_lab', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', l.id, 'codigo', l.codigo, 'color', l.color, 'total', l.total,
               'top_tipo', (select t.tipo from t where t.ambiente_id = l.id
                             group by t.tipo order by count(*) desc, t.tipo limit 1),
               'top_turno', (select t.turno from t where t.ambiente_id = l.id
                              group by t.turno order by count(*) desc, t.turno limit 1)
             ) order by l.total desc, l.codigo), '[]')
        from labs l
    ),
    'por_tipo', (
      select coalesce(jsonb_agg(jsonb_build_object('tipo', tipo, 'total', n)
                                order by n desc, tipo), '[]')
        from (select tipo, count(*) n from t group by tipo) x
    ),
    'por_turno', (
      select coalesce(jsonb_agg(jsonb_build_object('turno', turno, 'total', total)
                                order by hora_inicio), '[]')
        from turnos
    ),
    'por_medio', (
      select coalesce(jsonb_agg(jsonb_build_object('medio', medio_solicitud, 'total', n)
                                order by n desc, medio_solicitud), '[]')
        from (select medio_solicitud, count(*) n from t group by medio_solicitud) x
    ),
    'por_mes', (   -- year trend: January .. the month of p_hasta
      select coalesce(jsonb_agg(jsonb_build_object(
               'mes', to_char(m, 'YYYY-MM'),
               'total', (select count(*) from f
                          where f.dia >= m::date and f.dia < (m + interval '1 month')::date
                            and f.dia <= p_hasta)
             ) order by m), '[]')
        from generate_series(v_anio, date_trunc('month', p_hasta)::date, interval '1 month') m
    )
  ) into r;
  return r;
end $$;

DROP TRIGGER trg_atenciones_fuera_de_turno ON horarios.atenciones;
DROP FUNCTION horarios.fn_trg_atencion_fuera_de_turno();
DROP FUNCTION horarios.fn_fuera_de_turno(uuid, timestamptz);
ALTER TABLE horarios.atenciones DROP COLUMN fuera_de_turno;
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

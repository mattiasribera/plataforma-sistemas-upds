"""Schema `horarios`: the Saturday plan rules that day's turno.

Ported from franconex/ASIGNACION_DE-HORARIOS@15e85f6 (script
38_sabados_varios_auxiliares.sql) over our G6 schema (0026: `sabados`,
`sabado_horarios`, one `rotacion_sabados` row per date and auxiliar, already
unique on (fecha, auxiliar_id)):

- fn_horario_del_dia(turno, fecha): that date's hours of a turno
  (`sabado_horarios` when set, else `horarios_turno`).
- fn_turno_del_dia(perfil, fecha): on a Saturday that has auxiliares in the
  plan, the perfil's turno in the plan (null when not rostered); any other day,
  fn_turno_vigente.
- fn_puede_cerrar_turno_en(turno, momento): managers always; an auxiliar only
  for its turno del día, from that date's start hour. fn_puede_cerrar_turno
  (used by the reportes_turno policies) calls it with now().

Revision ID: 0034_horarios_turno_del_dia
Revises: 0033_horarios_docente_materia
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0034_horarios_turno_del_dia"
down_revision: str | None = "0033_horarios_docente_materia"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
CREATE FUNCTION horarios.fn_horario_del_dia(p_turno text, p_fecha date)
RETURNS TABLE (hora_inicio time, hora_fin time)
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(s.hora_inicio, h.hora_inicio), coalesce(s.hora_fin, h.hora_fin)
    from horarios.horarios_turno h
    left join horarios.sabado_horarios s on s.turno = h.turno and s.fecha = p_fecha
   where h.turno = p_turno;
$$;

CREATE FUNCTION horarios.fn_turno_del_dia(
    p_perfil uuid,
    p_fecha date DEFAULT ((now() AT TIME ZONE 'America/La_Paz'::text))::date)
RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select case
    when extract(isodow from p_fecha) = 6
         and exists (select 1 from horarios.rotacion_sabados r where r.fecha = p_fecha)
      then (select r.turno from horarios.rotacion_sabados r
             where r.fecha = p_fecha and r.auxiliar_id = p_perfil)
    else horarios.fn_turno_vigente(p_perfil, p_fecha)
  end;
$$;

CREATE FUNCTION horarios.fn_puede_cerrar_turno_en(p_turno text, p_momento timestamptz)
RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  with l as (select (p_momento at time zone 'America/La_Paz') as t)
  select case
    when horarios.fn_puede_gestionar_auxiliares() then true
    when horarios.fn_rol_actual() = 'auxiliar' then coalesce(
      p_turno = horarios.fn_turno_del_dia(horarios.fn_usuario_actual(), l.t::date)
      and l.t::time >= coalesce((select d.hora_inicio
                                   from horarios.fn_horario_del_dia(p_turno, l.t::date) d),
                                time '00:00'), false)
    else false
  end
  from l;
$$;

CREATE OR REPLACE FUNCTION horarios.fn_puede_cerrar_turno(p_turno text) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select horarios.fn_puede_cerrar_turno_en(p_turno, now());
$$;
"""

DOWNGRADE = r"""
CREATE OR REPLACE FUNCTION horarios.fn_puede_cerrar_turno(p_turno text) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select case
    when horarios.fn_puede_gestionar_auxiliares() then true
    when horarios.fn_rol_actual() = 'auxiliar' then
      p_turno = horarios.fn_turno_vigente(horarios.fn_usuario_actual())
      and (now() at time zone 'America/La_Paz')::time
          >= coalesce((select h.hora_inicio from horarios.horarios_turno h where h.turno = p_turno), time '00:00')
    else false
  end;
$$;
DROP FUNCTION horarios.fn_puede_cerrar_turno_en(text, timestamptz);
DROP FUNCTION horarios.fn_turno_del_dia(uuid, date);
DROP FUNCTION horarios.fn_horario_del_dia(text, date);
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

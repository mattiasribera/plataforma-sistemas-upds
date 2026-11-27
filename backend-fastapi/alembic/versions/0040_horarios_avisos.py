"""Schema `horarios`: in-app alerts (avisos) and urgent attentions (auxiliares A4).

- atenciones.urgente (default false): set in the attention form.
- avisos: one row per recipient perfil (destinatario_id, cascade), tipo,
  titulo (<= 200), enlace (an app path), leido, creado_en.
- fn_perfiles_en_turno(momento): active auxiliares and encargados whose turno
  of the day (fn_turno_del_dia, Saturday plan included) covers the La Paz time
  (fn_horario_del_dia).
- fn_avisar(destinatarios, tipo, titulo, enlace, autor): inserts one aviso per
  distinct recipient, never for the author of the event.
- Triggers (so the API and the RPCs alert alike):
  * atenciones AFTER INSERT, or UPDATE that turns `urgente` on: on turno now +
    Jefe (perfil rol admin); a multi-PC ticket (same lote) alerts once;
  * solicitudes_baja AFTER INSERT: Jefe and Encargado;
  * reportes_turno AFTER INSERT, or UPDATE back to pendiente: Jefe and
    Encargado (the cierre waits for their validation);
  * novedades AFTER INSERT with a lab: on turno now.
No Web Push (needs HTTPS and the domain): the Angular bell polls.

Revision ID: 0040_horarios_avisos
Revises: 0039_horarios_guias
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0040_horarios_avisos"
down_revision: str | None = "0039_horarios_guias"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
ALTER TABLE horarios.atenciones ADD COLUMN urgente boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN horarios.atenciones.urgente IS
  'Flagged urgent in the form: alerts the people on turno and the Jefe (avisos).';

CREATE TABLE horarios.avisos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  destinatario_id uuid NOT NULL REFERENCES horarios.perfiles(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('atencion_urgente', 'solicitud_baja',
                                     'cierre_pendiente', 'novedad')),
  titulo text NOT NULL CHECK (char_length(titulo) BETWEEN 1 AND 200),
  enlace text CHECK (enlace IS NULL OR (enlace LIKE '/%' AND char_length(enlace) <= 300)),
  leido boolean NOT NULL DEFAULT false,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX avisos_destinatario_idx
  ON horarios.avisos (destinatario_id, leido, creado_en DESC);

CREATE FUNCTION horarios.fn_perfiles_en_turno(p_momento timestamptz DEFAULT now())
RETURNS SETOF uuid
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  with l as (select (p_momento at time zone 'America/La_Paz') as t)
  select p.id
    from horarios.perfiles p, l,
         lateral (select horarios.fn_turno_del_dia(p.id, l.t::date) as turno) x
   where p.activo and p.rol in ('auxiliar', 'encargado') and x.turno is not null
     and exists (select 1 from horarios.fn_horario_del_dia(x.turno, l.t::date) h
                  where l.t::time >= h.hora_inicio and l.t::time < h.hora_fin);
$$;

CREATE FUNCTION horarios.fn_avisar(p_destinatarios uuid[], p_tipo text, p_titulo text,
                                   p_enlace text, p_autor uuid)
RETURNS void
    LANGUAGE sql
    SET search_path TO 'horarios'
    AS $$
  insert into horarios.avisos (destinatario_id, tipo, titulo, enlace)
  select distinct d, p_tipo, left(p_titulo, 200), p_enlace
    from unnest(p_destinatarios) d
   where d is not null and d is distinct from p_autor;
$$;

CREATE FUNCTION horarios.fn_perfiles_con_rol(p_roles text[]) RETURNS uuid[]
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(array_agg(id), '{}') from horarios.perfiles
   where activo and rol = any (p_roles);
$$;

CREATE FUNCTION horarios.fn_trg_aviso_atencion() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_lab text;
begin
  if not new.urgente or (tg_op = 'UPDATE' and old.urgente) then
    return null;
  end if;
  -- A multi-PC ticket (one row per PC, same lote) alerts once
  if new.lote is not null and exists (
       select 1 from horarios.atenciones a
        where a.lote = new.lote and a.urgente and a.id < new.id) then
    return null;
  end if;
  select codigo into v_lab from horarios.ambientes where id = new.ambiente_id;
  perform horarios.fn_avisar(
    array(select horarios.fn_perfiles_en_turno()) || horarios.fn_perfiles_con_rol('{admin}'),
    'atencion_urgente',
    'Atención urgente' || coalesce(' en ' || v_lab, '') || ': ' || left(new.descripcion, 120),
    case when new.ambiente_id is null then '/atenciones'
         else '/atenciones?lab=' || new.ambiente_id end,
    new.auxiliar_id);
  return null;
end $$;

CREATE TRIGGER trg_atenciones_aviso_insert
  AFTER INSERT ON horarios.atenciones
  FOR EACH ROW WHEN (new.urgente)
  EXECUTE FUNCTION horarios.fn_trg_aviso_atencion();
CREATE TRIGGER trg_atenciones_aviso_update
  AFTER UPDATE OF urgente ON horarios.atenciones
  FOR EACH ROW WHEN (new.urgente AND NOT old.urgente)
  EXECUTE FUNCTION horarios.fn_trg_aviso_atencion();

CREATE FUNCTION horarios.fn_trg_aviso_solicitud_baja() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_pc text;
  v_lab text;
  v_lab_id bigint;
begin
  select p.etiqueta, am.codigo, am.id into v_pc, v_lab, v_lab_id
    from horarios.ambiente_pcs p
    left join horarios.ambientes am on am.id = p.ambiente_id
   where p.id = new.pc_id;
  perform horarios.fn_avisar(
    horarios.fn_perfiles_con_rol('{admin,encargado}'),
    'solicitud_baja',
    'Solicitud de baja: ' || coalesce(v_pc, 'PC') || coalesce(' (' || v_lab || ')', '')
      || coalesce(' — ' || left(new.motivo, 100), ''),
    case when v_lab_id is null then '/atenciones' else '/atenciones?lab=' || v_lab_id end,
    new.solicitado_por);
  return null;
end $$;

CREATE TRIGGER trg_solicitudes_baja_aviso
  AFTER INSERT ON horarios.solicitudes_baja
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_aviso_solicitud_baja();

CREATE FUNCTION horarios.fn_trg_aviso_cierre() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_autor text;
begin
  select nombre_completo into v_autor from horarios.perfiles where id = new.auxiliar_id;
  perform horarios.fn_avisar(
    horarios.fn_perfiles_con_rol('{admin,encargado}'),
    'cierre_pendiente',
    'Cierre de turno por validar: ' || coalesce(v_autor, 'sin autor') || ' (turno '
      || new.turno || ', ' || to_char(new.fecha, 'DD/MM') || ')',
    '/cierres',
    new.auxiliar_id);
  return null;
end $$;

CREATE TRIGGER trg_reportes_turno_aviso_insert
  AFTER INSERT ON horarios.reportes_turno
  FOR EACH ROW WHEN (new.estado = 'pendiente')
  EXECUTE FUNCTION horarios.fn_trg_aviso_cierre();
CREATE TRIGGER trg_reportes_turno_aviso_update
  AFTER UPDATE OF estado ON horarios.reportes_turno
  FOR EACH ROW WHEN (new.estado = 'pendiente' AND old.estado <> 'pendiente')
  EXECUTE FUNCTION horarios.fn_trg_aviso_cierre();

CREATE FUNCTION horarios.fn_trg_aviso_novedad() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_lab text;
begin
  select codigo into v_lab from horarios.ambientes where id = new.ambiente_id;
  perform horarios.fn_avisar(
    array(select horarios.fn_perfiles_en_turno()),
    'novedad',
    'Novedad en ' || coalesce(v_lab, 'un laboratorio') || ': ' || left(new.texto, 120),
    '/novedades',
    new.autor_id);
  return null;
end $$;

CREATE TRIGGER trg_novedades_aviso
  AFTER INSERT ON horarios.novedades
  FOR EACH ROW WHEN (new.ambiente_id IS NOT NULL)
  EXECUTE FUNCTION horarios.fn_trg_aviso_novedad();
"""

DOWNGRADE = r"""
DROP TRIGGER trg_novedades_aviso ON horarios.novedades;
DROP TRIGGER trg_reportes_turno_aviso_update ON horarios.reportes_turno;
DROP TRIGGER trg_reportes_turno_aviso_insert ON horarios.reportes_turno;
DROP TRIGGER trg_solicitudes_baja_aviso ON horarios.solicitudes_baja;
DROP TRIGGER trg_atenciones_aviso_update ON horarios.atenciones;
DROP TRIGGER trg_atenciones_aviso_insert ON horarios.atenciones;
DROP FUNCTION horarios.fn_trg_aviso_novedad();
DROP FUNCTION horarios.fn_trg_aviso_cierre();
DROP FUNCTION horarios.fn_trg_aviso_solicitud_baja();
DROP FUNCTION horarios.fn_trg_aviso_atencion();
DROP FUNCTION horarios.fn_perfiles_con_rol(text[]);
DROP FUNCTION horarios.fn_avisar(uuid[], text, text, text, uuid);
DROP FUNCTION horarios.fn_perfiles_en_turno(timestamptz);
DROP TABLE horarios.avisos;
ALTER TABLE horarios.atenciones DROP COLUMN urgente;
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

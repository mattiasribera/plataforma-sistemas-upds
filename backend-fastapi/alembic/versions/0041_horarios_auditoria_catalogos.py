"""Schema `horarios`: audit trail of catalog edits (who changed what and when).

- auditoria_catalogos: one row per insert/update/delete on a catalog table:
  tabla, registro (primary key as text; composite keys joined with '/'),
  etiqueta (readable name of the record at that moment), accion, actor_id
  (perfil from fn_usuario_actual(); NULL = sistema: SQL scripts, seeds, M6),
  actor_nombre (snapshot, the perfil may be removed later), antes/despues
  (jsonb; an update keeps only the changed keys), creado_en.
  No foreign keys: the trail outlives the rows and perfiles it mentions.
  No retention for now (a few rows per admin edit).
- fn_trg_auditar_catalogo(pk_cols [, ignored_cols]): one generic AFTER ROW
  trigger function. Bookkeeping columns (creado_en, actualizado_en,
  actualizado_por) are never compared; an update that only touches ignored
  columns writes nothing.
- Audited tables (admin-edited catalogs): carreras, materias, docentes,
  docente_carreras, docente_materias, ambientes, ambiente_pcs (state and baja
  columns ignored: they already live in pc_estado_historial, 0036), feriados,
  software, ambiente_software, plantillas_atencion, checklist_items, guias,
  horarios_turno. Operational tables (atenciones, pc_software states,
  turnos...) are not audited here.
The Soporte-side AuditoriaCambios (0019) stays as is: it is written by the API
with Usuarios ids and free-text detail, while this one is fed by triggers so
every write path (API, RPCs, SQL scripts) is caught.

Revision ID: 0041_horarios_auditoria
Revises: 0040_horarios_avisos
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0041_horarios_auditoria"
down_revision: str | None = "0040_horarios_avisos"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (table, primary key columns, extra ignored columns)
TABLAS: tuple[tuple[str, str, str], ...] = (
    ("carreras", "id", ""),
    ("materias", "id", ""),
    ("docentes", "id", ""),
    ("docente_carreras", "docente_id,carrera_id", ""),
    ("docente_materias", "docente_id,materia_id", ""),
    ("ambientes", "id", ""),
    (
        "ambiente_pcs",
        "id",
        "estado,estado_por,estado_en,estado_detalle,motivo_baja,baja_en,baja_por",
    ),
    ("feriados", "fecha", ""),
    ("software", "id", ""),
    ("ambiente_software", "ambiente_id,software_id", ""),
    ("plantillas_atencion", "id", ""),
    ("checklist_items", "id", ""),
    ("guias", "id", ""),
    ("horarios_turno", "turno", ""),
)

FUNCION = r"""
CREATE TABLE horarios.auditoria_catalogos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tabla text NOT NULL,
  registro text NOT NULL,
  etiqueta text,
  accion text NOT NULL CHECK (accion IN ('insert', 'update', 'delete')),
  actor_id uuid,
  actor_nombre text,
  antes jsonb,
  despues jsonb,
  creado_en timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE horarios.auditoria_catalogos IS
  'Catalog edits written by fn_trg_auditar_catalogo; actor_id NULL = sistema. No retention yet.';
CREATE INDEX auditoria_catalogos_creado_idx ON horarios.auditoria_catalogos (creado_en DESC, id DESC);
CREATE INDEX auditoria_catalogos_registro_idx ON horarios.auditoria_catalogos (tabla, registro);
CREATE INDEX auditoria_catalogos_actor_idx ON horarios.auditoria_catalogos (actor_id);

CREATE FUNCTION horarios.fn_etiqueta_auditoria(p_tabla text, p_fila jsonb) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select left(case p_tabla
    when 'docentes' then nullif(trim(concat_ws(' ', p_fila->>'nombres', p_fila->>'apellidos')), '')
    when 'ambiente_pcs' then concat_ws(' · ',
      (select codigo from horarios.ambientes where id = (p_fila->>'ambiente_id')::bigint),
      p_fila->>'etiqueta')
    when 'docente_carreras' then concat_ws(' · ',
      (select trim(concat_ws(' ', nombres, apellidos)) from horarios.docentes
        where id = (p_fila->>'docente_id')::bigint),
      (select coalesce(sigla, nombre) from horarios.carreras
        where id = (p_fila->>'carrera_id')::bigint))
    when 'docente_materias' then concat_ws(' · ',
      (select trim(concat_ws(' ', nombres, apellidos)) from horarios.docentes
        where id = (p_fila->>'docente_id')::bigint),
      (select nombre from horarios.materias where id = (p_fila->>'materia_id')::bigint))
    when 'ambiente_software' then concat_ws(' · ',
      (select codigo from horarios.ambientes where id = (p_fila->>'ambiente_id')::bigint),
      (select nombre from horarios.software where id = (p_fila->>'software_id')::bigint))
    when 'feriados' then p_fila->>'descripcion'
    when 'horarios_turno' then p_fila->>'turno'
    else coalesce(p_fila->>'nombre', p_fila->>'codigo', p_fila->>'titulo', p_fila->>'texto')
  end, 200);
$$;

CREATE FUNCTION horarios.fn_trg_auditar_catalogo() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_ignorar text[] := array['creado_en', 'actualizado_en', 'actualizado_por']
    || coalesce(string_to_array(nullif(tg_argv[1], ''), ','), '{}');
  v_pk text[] := string_to_array(tg_argv[0], ',');
  v_viejo jsonb;
  v_nuevo jsonb;
  v_antes jsonb;
  v_despues jsonb;
  v_fila jsonb;
  v_actor uuid := horarios.fn_usuario_actual();
begin
  if tg_op <> 'INSERT' then v_viejo := to_jsonb(old) - v_ignorar; end if;
  if tg_op <> 'DELETE' then v_nuevo := to_jsonb(new) - v_ignorar; end if;

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, v_viejo -> n.key), jsonb_object_agg(n.key, n.value)
      into v_antes, v_despues
      from jsonb_each(v_nuevo) n
     where v_viejo -> n.key is distinct from n.value;
    if v_despues is null then
      return null;
    end if;
  else
    v_antes := v_viejo;
    v_despues := v_nuevo;
  end if;

  v_fila := coalesce(v_nuevo, v_viejo);
  insert into horarios.auditoria_catalogos
    (tabla, registro, etiqueta, accion, actor_id, actor_nombre, antes, despues)
  values (
    tg_table_name,
    (select string_agg(v_fila ->> c, '/' order by o) from unnest(v_pk) with ordinality u(c, o)),
    horarios.fn_etiqueta_auditoria(tg_table_name, coalesce(to_jsonb(new), to_jsonb(old))),
    lower(tg_op),
    v_actor,
    (select nombre_completo from horarios.perfiles where id = v_actor),
    v_antes,
    v_despues);
  return null;
end $$;
"""


def _upgrade_sql() -> str:
    triggers = "".join(
        f"""
CREATE TRIGGER trg_{tabla}_auditoria
  AFTER INSERT OR UPDATE OR DELETE ON horarios.{tabla}
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_auditar_catalogo('{pk}', '{ignorar}');
"""
        for tabla, pk, ignorar in TABLAS
    )
    return FUNCION + triggers


def _downgrade_sql() -> str:
    triggers = "".join(
        f"DROP TRIGGER trg_{tabla}_auditoria ON horarios.{tabla};\n"
        for tabla, _, _ in TABLAS
    )
    return (
        triggers
        + """
DROP FUNCTION horarios.fn_trg_auditar_catalogo();
DROP FUNCTION horarios.fn_etiqueta_auditoria(text, jsonb);
DROP TABLE horarios.auditoria_catalogos;
"""
    )


def _run_sql(sql: str) -> None:
    # Raw psycopg cursor, same as 0021/0025: no placeholder parsing of "%" or ":".
    with op.get_bind().connection.driver_connection.cursor() as cur:
        cur.execute(sql)


def upgrade() -> None:
    _run_sql(_upgrade_sql())


def downgrade() -> None:
    _run_sql(_downgrade_sql())

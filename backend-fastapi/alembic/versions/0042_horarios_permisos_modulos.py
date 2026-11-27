"""Schema `horarios`: per-screen permissions (modules, role defaults, user overrides).

- modulos: one row per screen module (codigo, etiqueta, nivel_maximo, orden).
  Read-only modules (tablero, desempeno, auditoria) cap at `ver`.
- permisos_rol: default level per perfiles.rol and module, seeded so that
  every role keeps today's access (Angular guards/menu + API checks). The
  pseudo rol `dashboard` holds what Usuarios.CanViewDashboard adds on top of
  the role (soporte_gestion, auditoria, sugerencias).
- permisos_usuario: per-user override by Usuarios.Id; it replaces the default
  for that module (it can add or remove access). Users that already had
  CanViewDashboard get the dashboard levels as explicit overrides.
- Levels: sin_acceso < ver < editar; a missing row means sin_acceso; the
  module cap always applies. rol NULL (inactive perfil) or invitado: nothing.
- fn_nivel_defecto / fn_nivel_de(rol, usuario_id, modulo): the resolver,
  shared by SQL and the API (app/services/permisos.py).
- fn_nivel_modulo(modulo) / fn_puede(modulo, nivel): the same for the user of
  the session context (app.usuario_id).
- The old role predicates keep their signatures on top of fn_puede:
  fn_puede_editar -> horario_academico editar, fn_es_admin -> usuarios
  editar, fn_puede_gestionar_auxiliares -> equipo editar, fn_puede_operar ->
  mi_turno editar; the fn_dashboard_* guards move to desempeno ver.
  fn_puede_ver stays role-based (shared reads of every screen).

Revision ID: 0042_horarios_permisos
Revises: 0041_horarios_auditoria
Create Date: 2026-10-12
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0042_horarios_permisos"
down_revision: str | None = "0041_horarios_auditoria"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (codigo, etiqueta, nivel_maximo)
MODULOS: tuple[tuple[str, str, str], ...] = (
    ("horario_academico", "Horario académico", "editar"),
    ("mi_turno", "Mi turno", "editar"),
    ("cierre_turno", "Cierre de turno", "editar"),
    ("atenciones_labs", "Atenciones de laboratorio", "editar"),
    ("objetos_perdidos", "Objetos perdidos", "editar"),
    ("novedades", "Novedades", "editar"),
    ("guias", "Guías rápidas", "editar"),
    ("tablero", "Tablero y actividad", "ver"),
    ("laboratorios", "Laboratorios", "editar"),
    ("software", "Software", "editar"),
    ("equipo", "Equipo de auxiliares", "editar"),
    ("desempeno", "Desempeño", "ver"),
    ("catalogos", "Catálogos", "editar"),
    ("soporte_atenciones", "Atenciones de Soporte", "editar"),
    ("soporte_gestion", "Gestión de Soporte", "editar"),
    ("auditoria", "Auditoría", "ver"),
    ("sugerencias", "Sugerencias", "editar"),
    ("usuarios", "Usuarios", "editar"),
)

ROLES = ("admin", "encargado", "auxiliar", "tecnico", "decano")
E, V, S = "editar", "ver", "sin_acceso"
# Today's access per module, in ROLES order (see the P1 progress notes).
MATRIZ: dict[str, tuple[str, str, str, str, str]] = {
    "horario_academico": (E, E, V, V, E),  # fn_puede_editar
    "mi_turno": (E, E, E, E, V),  # fn_puede_operar; /mi-turno open to all
    "cierre_turno": (E, E, E, E, S),  # /turno: exigirOperacion
    "atenciones_labs": (E, E, E, E, S),  # /atenciones: exigirOperacion
    "objetos_perdidos": (E, E, E, E, S),  # /objetos-perdidos: exigirOperacion
    "novedades": (E, E, E, E, V),  # create: fn_puede_operar
    "guias": (E, E, V, V, V),  # write: fn_puede_gestionar_auxiliares
    "tablero": (V, V, V, V, V),
    "laboratorios": (E, E, V, V, V),  # ficha/baja: gestionar_auxiliares
    "software": (E, E, V, V, V),  # catalogue: gestionar_auxiliares
    "equipo": (E, E, S, S, S),  # /auxiliares: exigirGestionAuxiliares
    "desempeno": (V, V, S, S, S),  # /desempeno: exigirGestionAuxiliares
    "catalogos": (E, V, S, S, V),  # decision: Encargado/Decano read-only
    "soporte_atenciones": (E, S, S, E, E),  # exigirSoporte: Jefe/Tecnico/Decano
    "soporte_gestion": (E, S, S, S, S),  # is_privileged (Jefe or dashboard)
    "auditoria": (V, S, S, S, S),  # is_privileged
    "sugerencias": (E, V, V, V, V),  # everyone posts, privileged manage
    "usuarios": (E, S, S, S, S),  # fn_es_admin / exigirAdmin
}
# What Usuarios.CanViewDashboard adds on top of the role default.
DASHBOARD: dict[str, str] = {"soporte_gestion": E, "auditoria": V, "sugerencias": E}


def _literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _seed_sql() -> str:
    modulos = ",\n  ".join(
        f"({_literal(c)}, {_literal(e)}, {_literal(m)}, {i})"
        for i, (c, e, m) in enumerate(MODULOS, start=1)
    )
    filas = [
        f"({_literal(rol)}, {_literal(modulo)}, {_literal(nivel)})"
        for modulo, niveles in MATRIZ.items()
        for rol, nivel in zip(ROLES, niveles, strict=True)
    ]
    filas += [
        f"('dashboard', {_literal(modulo)}, {_literal(nivel)})"
        for modulo, nivel in DASHBOARD.items()
    ]
    roles = ",\n  ".join(filas)
    dashboard = ",\n    ".join(
        f"({_literal(m)}, {_literal(n)})" for m, n in DASHBOARD.items()
    )
    return f"""
INSERT INTO horarios.modulos (codigo, etiqueta, nivel_maximo, orden) VALUES
  {modulos};
INSERT INTO horarios.permisos_rol (rol, modulo, nivel) VALUES
  {roles};
INSERT INTO horarios.permisos_usuario (usuario_id, modulo, nivel)
SELECT u."Id", d.modulo, d.nivel
  FROM public."Usuarios" u
 CROSS JOIN (VALUES
    {dashboard}) AS d(modulo, nivel)
 WHERE u."CanViewDashboard";
"""


TABLAS = r"""
CREATE TABLE horarios.modulos (
  codigo text PRIMARY KEY,
  etiqueta text NOT NULL,
  nivel_maximo text NOT NULL CHECK (nivel_maximo IN ('ver', 'editar')),
  orden smallint NOT NULL
);
COMMENT ON TABLE horarios.modulos IS
  'Screen modules for per-user permissions; nivel_maximo caps every level.';

CREATE TABLE horarios.permisos_rol (
  rol text NOT NULL CHECK (rol IN
    ('admin', 'encargado', 'auxiliar', 'tecnico', 'decano', 'invitado', 'dashboard')),
  modulo text NOT NULL REFERENCES horarios.modulos (codigo) ON DELETE CASCADE,
  nivel text NOT NULL CHECK (nivel IN ('sin_acceso', 'ver', 'editar')),
  PRIMARY KEY (rol, modulo)
);
COMMENT ON TABLE horarios.permisos_rol IS
  'Default level per perfiles.rol; rol dashboard = what Usuarios.CanViewDashboard adds.';

CREATE TABLE horarios.permisos_usuario (
  usuario_id integer NOT NULL REFERENCES public."Usuarios" ("Id") ON DELETE CASCADE,
  modulo text NOT NULL REFERENCES horarios.modulos (codigo) ON DELETE CASCADE,
  nivel text NOT NULL CHECK (nivel IN ('sin_acceso', 'ver', 'editar')),
  updated_by integer REFERENCES public."Usuarios" ("Id") ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, modulo)
);
COMMENT ON TABLE horarios.permisos_usuario IS
  'Per-user override of the role default (Usuarios.Id); edited from Usuarios by a Jefe.';
"""

FUNCIONES = r"""
CREATE FUNCTION horarios.fn_rango_nivel(p_nivel text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
  select case p_nivel when 'editar' then 2 when 'ver' then 1 else 0 end;
$$;

CREATE FUNCTION horarios.fn_nivel_por_rango(p_rango integer) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select case when p_rango >= 2 then 'editar' when p_rango = 1 then 'ver'
              else 'sin_acceso' end;
$$;

-- Role default (+ the dashboard layer), capped by the module; no override.
CREATE FUNCTION horarios.fn_nivel_defecto(p_rol text, p_usuario_id integer, p_modulo text)
    RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(
    (select horarios.fn_nivel_por_rango(least(
       greatest(
         coalesce((select horarios.fn_rango_nivel(r.nivel) from horarios.permisos_rol r
                    where r.rol = p_rol and r.modulo = m.codigo), 0),
         coalesce((select horarios.fn_rango_nivel(r.nivel) from horarios.permisos_rol r
                    where r.rol = 'dashboard' and r.modulo = m.codigo
                      and exists (select 1 from public."Usuarios" u
                                   where u."Id" = p_usuario_id and u."CanViewDashboard")), 0)),
       horarios.fn_rango_nivel(m.nivel_maximo)))
       from horarios.modulos m
      where m.codigo = p_modulo
        and p_rol is not null and p_rol <> 'invitado'),
    'sin_acceso');
$$;

-- Effective level: the user override when there is one, else the default.
CREATE FUNCTION horarios.fn_nivel_de(p_rol text, p_usuario_id integer, p_modulo text)
    RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(
    (select horarios.fn_nivel_por_rango(least(horarios.fn_rango_nivel(pu.nivel),
                                              horarios.fn_rango_nivel(m.nivel_maximo)))
       from horarios.permisos_usuario pu
       join horarios.modulos m on m.codigo = pu.modulo
      where pu.usuario_id = p_usuario_id and pu.modulo = p_modulo
        and p_rol is not null and p_rol <> 'invitado'),
    horarios.fn_nivel_defecto(p_rol, p_usuario_id, p_modulo));
$$;

CREATE FUNCTION horarios.fn_nivel_modulo(p_modulo text) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select horarios.fn_nivel_de(
    horarios.fn_rol_actual(),
    (select p.usuario_id from horarios.perfiles p where p.id = horarios.fn_usuario_actual()),
    p_modulo);
$$;

CREATE FUNCTION horarios.fn_puede(p_modulo text, p_nivel text) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select horarios.fn_rango_nivel(horarios.fn_nivel_modulo(p_modulo))
         >= greatest(horarios.fn_rango_nivel(p_nivel), 1);
$$;

CREATE OR REPLACE FUNCTION horarios.fn_puede_editar() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select horarios.fn_puede('horario_academico', 'editar');
$$;

CREATE OR REPLACE FUNCTION horarios.fn_es_admin() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select horarios.fn_puede('usuarios', 'editar');
$$;

CREATE OR REPLACE FUNCTION horarios.fn_puede_gestionar_auxiliares() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select horarios.fn_puede('equipo', 'editar');
$$;

CREATE OR REPLACE FUNCTION horarios.fn_puede_operar() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select horarios.fn_puede('mi_turno', 'editar');
$$;
"""

# The previous bodies (0021/0023), restored on downgrade.
FUNCIONES_PREVIAS = r"""
CREATE OR REPLACE FUNCTION horarios.fn_puede_editar() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(horarios.fn_rol_actual() in ('admin', 'decano', 'encargado'), false);
$$;

CREATE OR REPLACE FUNCTION horarios.fn_es_admin() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(horarios.fn_rol_actual() = 'admin', false);
$$;

CREATE OR REPLACE FUNCTION horarios.fn_puede_gestionar_auxiliares() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(horarios.fn_rol_actual() in ('admin','encargado'), false);
$$;

CREATE OR REPLACE FUNCTION horarios.fn_puede_operar() RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(horarios.fn_rol_actual() in ('admin', 'encargado', 'auxiliar', 'tecnico'), false);
$$;
"""

GUARDIA_VIEJA = "horarios.fn_puede_gestionar_auxiliares()"
GUARDIA_NUEVA = "horarios.fn_puede(''desempeno'', ''ver'')"


def _reemplazar_en_dashboards(viejo: str, nuevo: str) -> str:
    """Rewrite the permission guard inside every horarios.fn_dashboard_* body.

    `viejo`/`nuevo` are already escaped for a SQL string literal.
    """
    return f"""
DO $$
declare
  r record;
  v_def text;
begin
  for r in select p.oid
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'horarios' and p.proname like 'fn\\_dashboard\\_%'
  loop
    v_def := pg_get_functiondef(r.oid);
    if position('{viejo}' in v_def) > 0 then
      execute replace(v_def, '{viejo}', '{nuevo}');
    end if;
  end loop;
end $$;
"""


def upgrade() -> None:
    op.execute(TABLAS)
    op.execute(_seed_sql())
    op.execute(FUNCIONES)
    op.execute(_reemplazar_en_dashboards(GUARDIA_VIEJA, GUARDIA_NUEVA))


def downgrade() -> None:
    op.execute(_reemplazar_en_dashboards(GUARDIA_NUEVA, GUARDIA_VIEJA))
    op.execute(FUNCIONES_PREVIAS)
    op.execute(
        """
DROP FUNCTION horarios.fn_puede(text, text);
DROP FUNCTION horarios.fn_nivel_modulo(text);
DROP FUNCTION horarios.fn_nivel_de(text, integer, text);
DROP FUNCTION horarios.fn_nivel_defecto(text, integer, text);
DROP FUNCTION horarios.fn_nivel_por_rango(integer);
DROP FUNCTION horarios.fn_rango_nivel(text);
DROP TABLE horarios.permisos_usuario;
DROP TABLE horarios.permisos_rol;
DROP TABLE horarios.modulos;
"""
    )

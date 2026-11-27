"""Synthetic seed for running the backend suite on an empty, freshly migrated DB.

CI must never see production data, so this builds the minimal shape the tests
expect on top of `alembic upgrade head` (which already loads the catalogs the
migrations ship): the user ids the tests hardcode (1, 2, 3, 8, 10, ...), a
small area hierarchy and work shifts for today's module.

Every person here is fake, including the four login emails the tests
hardcode (on the reserved demo.upds.test domain).

Passwords come from SEED_PASSWORD (CI sets a throwaway value), hashed at seed
time. Run from backend-fastapi/:

    DATABASE_URL=postgresql+psycopg://.../soporte_ci_test SEED_PASSWORD=... \
        python tests/ci_seed.py

It refuses to run on a database whose name does not end in _test, or on one
that already has users (a restored production copy needs no seed).
"""

import os
import sys
from datetime import UTC, date, datetime, timedelta
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

import bcrypt
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection

# (id, email, display name, role, state, dashboard, active)
USUARIOS = [
    (1, "rodrigo.saavedra@demo.upds.test", "CI Tecnico Admin", "Tecnico", "Disponible", True, True),
    (2, "diego.rocha@demo.upds.test", "CI Tecnico Dos", "Tecnico", "Disponible", False, True),
    (3, "pablo.flores@demo.upds.test", "CI Tecnico Inactivo", "Tecnico", "Disponible", False, False),
    (4, "ci.tecnico4@ci.invalid", "CI Tecnico Cuatro", "Tecnico", "Disponible", False, True),
    (5, "ci.tecnico5@ci.invalid", "CI Tecnico Cinco", "Tecnico", "Disponible", False, True),
    (8, "julio.mamani@demo.upds.test", "CI Jefe Ocho", "Jefe", "Disponible", False, True),
    (9, "ci.jefe9@ci.invalid", "CI Jefe Nueve", "Jefe", "Disponible", False, True),
    (10, "ci.auxiliar10@ci.invalid", "CI Auxiliar Diez", "Auxiliar", "Ausente", False, True),
    (14, "ci.encargado14@ci.invalid", "CI Encargado", "Encargado", "Ausente", False, True),
    (17, "ci.decano17@ci.invalid", "CI Decano", "Decano", "Ausente", False, True),
    (18, "ci.invitado18@ci.invalid", "CI Invitado", "Invitado", "Ausente", False, False),
]

GRUPOS_PADRES = [
    (1, "Administrativos", "administrativos", 1),
    (2, "Académicos", "academicos", 2),
    (3, "Instituciones", "extras", 3),
]

GRUPOS = [
    (1, 1, "CI Grupo Admin", "ci-grupo-admin"),
    (2, 3, "CI Grupo Extra", "ci-grupo-extra"),
]

# (id, grupo padre, grupo, name, code, criticidad)
AREAS = [
    (1, 1, 1, "CI Area Contabilidad", "ci-contabilidad", 2),
    (2, 1, 1, "CI Area Caja", "ci-caja", 2),
    (3, 1, None, "CI Area Biblioteca", "ci-biblioteca", 2),
    (4, 2, None, "CI Area Carrera", "ci-carrera", 2),
    (5, 3, 2, "CI Area Externa", "ci-externa", 2),
]

# Resolved support tickets, spread over technicians and the three parent groups.
# (user, area, category, medio, months ago)
ATENCIONES = [
    (1, 1, "Hardware", "Interno", 0),
    (1, 2, "Impresión", "Presencial", 1),
    (1, 4, "Software", "Interno", 2),
    (2, 1, "Redes/Conectividad", "Interno", 0),
    (2, 3, "Cuentas/Accesos", "Presencial", 1),
    (2, 5, "Otros", "Interno", 3),
    (4, 2, "Hardware", "Presencial", 0),
    (4, 4, "Audio/Video", "Interno", 2),
    (5, 5, "Impresión", "Interno", 1),
    (8, 1, "Otros", "Presencial", 0),
    (8, 4, "Redes/Conectividad", "Interno", 4),
    (9, 3, "Software", "Interno", 5),
]

# Shifts for the technicians and bosses, Monday to Saturday.
TURNO = ("08:00-16:00", "08:00", "16:00")
CON_TURNO = (1, 2, 4, 5, 8, 9)


def _exigir_base_de_pruebas(url: str) -> None:
    base = urlsplit(url).path.lstrip("/")
    if not base.endswith("_test"):
        sys.exit(f"ci_seed: refusing to seed '{base or '?'}': its name must end in _test")


def _periodo_de_hoy(con: Connection, hoy: date) -> int:
    fila = con.execute(
        text(
            'select "Id" from "PeriodosModulo" where :hoy between "FechaInicio" '
            'and "FechaFin" order by "FechaInicio" desc limit 1'
        ),
        {"hoy": hoy},
    ).first()
    if fila is not None:
        return int(fila[0])
    # The shipped module calendar ran out: add one that covers today.
    return int(
        con.execute(
            text(
                'insert into "PeriodosModulo" ("Nombre", "FechaInicio", "FechaFin") '
                'values (:n, :i, :f) returning "Id"'
            ),
            {"n": f"CI Modulo {hoy.isoformat()}", "i": hoy - timedelta(days=3), "f": hoy + timedelta(days=25)},
        ).scalar_one()
    )


def sembrar(con: Connection, password: str) -> None:
    hash_ = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
    ahora = datetime.now(UTC)
    for uid, email, nombre, rol, estado, dashboard, activo in USUARIOS:
        con.execute(
            text(
                'insert into "Usuarios" ("Id", "Email", "PasswordHash", "DisplayName", '
                '"Role", "EstadoActual", "CanViewDashboard", "Activo", "TokenVersion", '
                '"CreatedAt", "UpdatedAt") values (:id, :email, :hash, :nombre, :rol, '
                ":estado, :dashboard, :activo, 0, :ahora, :ahora)"
            ),
            {
                "id": uid, "email": email, "hash": hash_, "nombre": nombre, "rol": rol,
                "estado": estado, "dashboard": dashboard, "activo": activo, "ahora": ahora,
            },
        )
    for gid, nombre, codigo, orden in GRUPOS_PADRES:
        con.execute(
            text(
                'insert into "GruposPadres" ("Id", "Nombre", "Codigo", "Orden") '
                "values (:id, :n, :c, :o) on conflict do nothing"
            ),
            {"id": gid, "n": nombre, "c": codigo, "o": orden},
        )
    for gid, padre, nombre, codigo in GRUPOS:
        con.execute(
            text(
                'insert into "Grupos" ("Id", "GrupoPadreId", "Nombre", "Codigo", "Activo") '
                "values (:id, :p, :n, :c, true)"
            ),
            {"id": gid, "p": padre, "n": nombre, "c": codigo},
        )
    for aid, padre, grupo, nombre, codigo, criticidad in AREAS:
        con.execute(
            text(
                'insert into "Areas" ("Id", "GrupoPadreId", "GrupoId", "Nombre", '
                '"Codigo", "Activo", "Criticidad") values (:id, :p, :g, :n, :c, true, :k)'
            ),
            {"id": aid, "p": padre, "g": grupo, "n": nombre, "c": codigo, "k": criticidad},
        )
    hoy = datetime.now(ZoneInfo("America/La_Paz")).date()
    periodo = _periodo_de_hoy(con, hoy)
    label, inicio, fin = TURNO
    for uid in CON_TURNO:
        for dia in range(1, 7):
            con.execute(
                text(
                    'insert into "Horarios" ("UsuarioId", "Label", "HoraInicio1", '
                    '"HoraFin1", "DiaSemana", "PeriodoId", "CreatedAt") values '
                    "(:u, :l, :i, :f, :d, :p, :ahora)"
                ),
                {"u": uid, "l": label, "i": inicio, "f": fin, "d": dia, "p": periodo, "ahora": ahora},
            )
    areas = {a[0]: a for a in AREAS}
    # NumeroTecnico and ContadoresTecnico come from the insert trigger.
    for uid, area, categoria, medio, meses in ATENCIONES:
        _, padre, grupo, nombre, _, _ = areas[area]
        fecha = hoy - timedelta(days=30 * meses)
        con.execute(
            text(
                'insert into "Atenciones" ("UsuarioId", "GrupoPadreId", "GrupoId", '
                '"AreaId", "AreaSolicitante", "MedioSolicitud", "UsuarioSolicitante", '
                '"Categoria", "Descripcion", "Solucion", "FueraDeTurno", '
                '"FechaRegistro", "CreatedAt", "Estado") values '
                "(:u, :p, :g, :a, :n, :m, 'ADM', :c, 'CI seed ticket', "
                "'CI seed fix', false, :f, :ahora, 'resuelta')"
            ),
            {
                "u": uid, "p": padre, "g": grupo, "a": area, "n": nombre, "m": medio,
                "c": categoria, "f": fecha, "ahora": ahora,
            },
        )
    # Explicit ids above: move every identity sequence past them.
    for tabla in ("Usuarios", "GruposPadres", "Grupos", "Areas"):
        con.execute(
            text(
                f"select setval(pg_get_serial_sequence('\"{tabla}\"', 'Id'), "
                f'(select max("Id") from "{tabla}"))'
            )
        )


def main() -> None:
    url = os.environ.get("DATABASE_URL", "")
    _exigir_base_de_pruebas(url)
    password = os.environ.get("SEED_PASSWORD")
    if not password:
        sys.exit("ci_seed: set SEED_PASSWORD")
    with create_engine(url).begin() as con:
        if con.execute(text('select count(*) from "Usuarios"')).scalar_one():
            sys.exit("ci_seed: Usuarios is not empty; this seed is for a fresh DB only")
        sembrar(con, password)
    print("ci_seed: done")


if __name__ == "__main__":
    main()

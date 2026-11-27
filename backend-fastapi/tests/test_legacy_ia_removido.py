"""Legacy IA removal (migration 0049_drop_legacy_ia).

The IA models and tables are gone, and the Wilmercito assistant account is
deleted when nothing references it, or deactivated (no access) when something
does. The account step runs inside a rolled-back transaction here.
"""

import importlib.util
from collections.abc import Iterator
from pathlib import Path
from typing import cast

import pytest
from sqlalchemy import Connection, text

from app.db.base import SessionLocal

MIGRACION = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "0049_drop_legacy_ia.py"
CORREO = "wilmercito@sistema.upds.edu.bo"


def _purga() -> str:
    """The migration's Wilmercito data step, loaded from its file"""
    spec = importlib.util.spec_from_file_location("migracion_0049", MIGRACION)
    assert spec is not None and spec.loader is not None
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return cast(str, modulo.PURGA_WILMERCITO)


def _escalar(conn: Connection, sql: str, **params: object) -> object:
    return cast(object, conn.execute(text(sql), params).scalar())


def _ejecutar(conn: Connection, sql: str, **params: object) -> None:
    _ = conn.execute(text(sql), params)


@pytest.fixture
def conexion() -> Iterator[Connection]:
    db = SessionLocal()
    conn = db.connection()
    try:
        yield conn
    finally:
        db.rollback()
        db.close()


def _crear_wilmercito(conn: Connection) -> int:
    _ejecutar(conn, 'DELETE FROM public."Usuarios" WHERE lower("Email") = :c', c=CORREO)
    uid = _escalar(
        conn,
        """
        INSERT INTO public."Usuarios" ("Email", "DisplayName", "Role", "EstadoActual",
            "CanViewDashboard", "Activo", "TokenVersion", "CreatedAt", "UpdatedAt")
        VALUES (:c, 'Wilmercito', 'Tecnico', 'Disponible', false, true, 3, now(), now())
        RETURNING "Id"
        """,
        c=CORREO,
    )
    assert isinstance(uid, int)
    _ejecutar(
        conn,
        """
        INSERT INTO horarios.perfiles (nombre_completo, correo, rol, usuario_id)
        VALUES ('Wilmercito', :c, 'tecnico', :u)
        """,
        c=CORREO,
        u=uid,
    )
    return uid


def test_ia_models_are_gone() -> None:
    for modulo in ("app.models.log_ia", "app.models.feedback_ia", "app.models.propuesta_ia"):
        assert importlib.util.find_spec(modulo) is None, modulo


def test_ia_tables_are_gone(conexion: Connection) -> None:
    for tabla in ("LogIA", "FeedbackIA", "PropuestaIA"):
        assert _escalar(conexion, "SELECT to_regclass(:t)", t=f'public."{tabla}"') is None, tabla


def test_unreferenced_wilmercito_is_deleted_with_its_perfil(conexion: Connection) -> None:
    uid = _crear_wilmercito(conexion)
    _ejecutar(conexion, _purga())
    assert _escalar(conexion, 'SELECT count(*) FROM public."Usuarios" WHERE "Id" = :u', u=uid) == 0
    assert _escalar(conexion, "SELECT count(*) FROM horarios.perfiles WHERE usuario_id = :u", u=uid) == 0


def test_referenced_wilmercito_is_deactivated_without_access(conexion: Connection) -> None:
    uid = _crear_wilmercito(conexion)
    _ejecutar(
        conexion,
        """
        INSERT INTO public."Horarios" ("UsuarioId", "Label", "DiaSemana", "PeriodoId", "CreatedAt")
        VALUES (:u, '08:00-12:00', 1, (SELECT min("Id") FROM public."PeriodosModulo"), now())
        """,
        u=uid,
    )
    _ejecutar(conexion, _purga())
    fila = tuple(
        conexion.execute(
            text('SELECT "Activo", "Role", "TokenVersion" FROM public."Usuarios" WHERE "Id" = :u'), {"u": uid}
        ).one()
    )
    assert fila == (False, "Invitado", 4)
    assert _escalar(conexion, "SELECT activo FROM horarios.perfiles WHERE usuario_id = :u", u=uid) is False


def test_purge_is_a_noop_without_wilmercito(conexion: Connection) -> None:
    _ejecutar(conexion, 'DELETE FROM public."Usuarios" WHERE lower("Email") = :c', c=CORREO)
    antes = _escalar(conexion, 'SELECT count(*) FROM public."Usuarios"')
    _ejecutar(conexion, _purga())
    assert _escalar(conexion, 'SELECT count(*) FROM public."Usuarios"') == antes

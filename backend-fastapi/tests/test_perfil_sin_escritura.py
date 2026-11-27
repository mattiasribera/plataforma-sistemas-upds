"""S2: the per-request perfil sync writes only when Usuarios changed something.

`Usuarios` stays the single source of truth: a change of rol, activo, nombre or
correo must still reach the perfil on the very next asignacion request.
"""

import re
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import event, text

from app.db.base import SessionLocal, engine
from app.models.usuario import Usuario
from app.services.asignacion_perfiles import ensure_perfil
from tests.test_asignacion_base import ME, _auth, _set_role, client, make_usuario

__all__ = ["make_usuario"]  # pytest fixture re-exported for this module

_WRITE_PERFILES = re.compile(
    r"^\s*(insert\s+into|update)\s+horarios\.perfiles\b", re.IGNORECASE
)


@contextmanager
def _capture() -> Iterator[dict[str, list[str]]]:
    seen: dict[str, list[str]] = {"sql": [], "commits": []}

    def _on_sql(_conn, _cursor, statement, _params, _ctx, _many) -> None:
        seen["sql"].append(statement)

    def _on_commit(_conn) -> None:
        seen["commits"].append("commit")

    event.listen(engine, "before_cursor_execute", _on_sql)
    event.listen(engine, "commit", _on_commit)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", _on_sql)
        event.remove(engine, "commit", _on_commit)


def _perfil(usuario_id: int):
    with SessionLocal() as db:
        return db.execute(
            text(
                "select id, nombre_completo, correo, rol, activo"
                " from horarios.perfiles where usuario_id = :uid"
            ),
            {"uid": usuario_id},
        ).one_or_none()


def _set_usuario(usuario_id: int, column: str, value) -> None:
    with SessionLocal() as db:
        db.execute(
            text(f'update "Usuarios" set "{column}" = :v where "Id" = :uid'),
            {"v": value, "uid": usuario_id},
        )
        db.commit()


def test_steady_state_request_does_not_write_perfil(make_usuario) -> None:
    usuario = make_usuario("Encargado")
    assert client.get(ME, headers=_auth(usuario)).status_code == 200
    with _capture() as seen:
        r = client.get(ME, headers=_auth(usuario))
    assert r.status_code == 200, r.text
    writes = [s for s in seen["sql"] if _WRITE_PERFILES.search(s)]
    assert writes == []
    assert seen["commits"] == []


def test_first_request_creates_linked_perfil(make_usuario) -> None:
    usuario = make_usuario("Auxiliar")
    assert _perfil(usuario.id) is None
    r = client.get(ME, headers=_auth(usuario))
    assert r.status_code == 200, r.text
    row = _perfil(usuario.id)
    assert row is not None
    assert str(row.id) == r.json()["perfil_id"]
    assert (row.nombre_completo, row.correo, row.rol, row.activo) == (
        usuario.display_name,
        usuario.email,
        "auxiliar",
        True,
    )


def test_first_request_adopts_unlinked_perfil_with_same_correo(make_usuario) -> None:
    usuario = make_usuario("Auxiliar")
    with SessionLocal() as db:
        imported = db.execute(
            text(
                "insert into horarios.perfiles (nombre_completo, correo, rol, activo)"
                " values ('Importado', upper(:correo), 'auxiliar', true) returning id"
            ),
            {"correo": usuario.email},
        ).scalar_one()
        db.commit()
    r = client.get(ME, headers=_auth(usuario))
    assert r.status_code == 200, r.text
    assert r.json()["perfil_id"] == str(imported)
    row = _perfil(usuario.id)
    assert row.id == imported
    assert row.correo == usuario.email


def test_role_change_reaches_perfil_on_next_request(make_usuario) -> None:
    usuario = make_usuario("Jefe")
    client.get(ME, headers=_auth(usuario))
    _set_role(usuario.id, "Invitado")
    assert client.get(ME, headers=_auth(usuario)).json()["rol"] == "invitado"
    assert _perfil(usuario.id).rol == "invitado"


def test_deactivation_reaches_perfil_on_next_sync(make_usuario) -> None:
    """A deactivated user is refused before the sync; the next sync still writes it."""
    usuario = make_usuario("Encargado")
    client.get(ME, headers=_auth(usuario))
    assert _perfil(usuario.id).activo is True
    _set_usuario(usuario.id, "Activo", False)
    assert client.get(ME, headers=_auth(usuario)).status_code in (401, 403)
    with SessionLocal() as db:
        fresco = db.get(Usuario, usuario.id)
        ensure_perfil(db, fresco)
        db.commit()
    assert _perfil(usuario.id).activo is False


def test_name_change_reaches_perfil_on_next_request(make_usuario) -> None:
    usuario = make_usuario("Auxiliar")
    client.get(ME, headers=_auth(usuario))
    _set_usuario(usuario.id, "DisplayName", "Nombre Nuevo")
    r = client.get(ME, headers=_auth(usuario))
    assert r.json()["nombre_completo"] == "Nombre Nuevo"
    assert _perfil(usuario.id).nombre_completo == "Nombre Nuevo"


def test_email_change_reaches_perfil_on_next_request(make_usuario) -> None:
    usuario = make_usuario("Auxiliar")
    client.get(ME, headers=_auth(usuario))
    nuevo = "nuevo-" + usuario.email
    _set_usuario(usuario.id, "Email", nuevo)
    client.get(ME, headers=_auth(usuario))
    assert _perfil(usuario.id).correo == nuevo

"""S4a hardening: who edits permission exceptions, and session revocation.

- `PUT /api/asignacion/permisos/usuarios/{id}` is Jefe-only, whatever module
  levels (overrides, dashboard flag) the actor has;
- changing a role, (de)activating an account or resetting a password, through
  `/api/usuarios` or the asignacion user screen, bumps `TokenVersion`, so a
  token issued before the change gets 401.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import cast
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
API = "/api/asignacion"
DOMAIN = "test-sesiones-revocadas.local"

MakeUsuario = Callable[..., Usuario]


def _auth(usuario_id: int) -> dict[str, str]:
    """A token carrying the user's current TokenVersion (a fresh login)."""
    with SessionLocal() as db:
        usuario = db.get(Usuario, usuario_id)
        assert usuario is not None
        token = crear_token(
            usuario.id,
            usuario.display_name,
            usuario.role,
            usuario.email,
            os.environ["JWT_SECRET"],
            token_version=usuario.token_version,
        )
    return {"Authorization": f"Bearer {token}"}


def _override(usuario_id: int, modulo: str, nivel: str) -> None:
    with SessionLocal() as db:
        _ = db.execute(
            text(
                """
                insert into horarios.permisos_usuario (usuario_id, modulo, nivel)
                values (:u, :m, :n)
                on conflict (usuario_id, modulo) do update set nivel = excluded.nivel
                """
            ),
            {"u": usuario_id, "m": modulo, "n": nivel},
        )
        db.commit()


def _perfil_id(usuario_id: int) -> str:
    """The perfil of a user, created by its first asignacion request."""
    r = client.get(f"{API}/me", headers=_auth(usuario_id))
    assert r.status_code == 200, r.text
    with SessionLocal() as db:
        perfil = cast(
            object,
            db.execute(
                text("select id from horarios.perfiles where usuario_id = :u"),
                {"u": usuario_id},
            ).scalar_one(),
        )
    return str(perfil)


_LIMPIEZA = (
    """delete from "AuditoriaCambios"
        where "UsuarioId" = :uid or ("Entidad" = 'usuarios' and "EntidadId" = :uid)""",
    "delete from horarios.permisos_usuario where usuario_id = :uid",
    "delete from horarios.perfiles where usuario_id = :uid",
    'delete from "Usuarios" where "Id" = :uid',
)


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    created: list[int] = []

    def _make(role: str, dashboard: bool = False) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prueba {role}",
                role=role,
                can_view_dashboard=dashboard,
                activo=True,
                created_at=now,
                updated_at=now,
            )
            db.add(usuario)
            db.commit()
            db.refresh(usuario)
            db.expunge(usuario)
        created.append(usuario.id)
        return usuario

    yield _make

    with SessionLocal() as db:
        for uid in created:
            params = {"uid": uid}
            for sql in _LIMPIEZA:
                _ = db.execute(text(sql), params)
        db.commit()


# --- Permission exceptions are Jefe-only -----------------------------------------


@pytest.mark.parametrize("role", ["Encargado", "Tecnico", "Auxiliar", "Decano"])
def test_put_permisos_needs_jefe_even_with_usuarios_editar(
    role: str, make_usuario: MakeUsuario
) -> None:
    actor = make_usuario(role, dashboard=True)
    _override(actor.id, "usuarios", "editar")
    target = make_usuario("Auxiliar")
    r = client.put(
        f"{API}/permisos/usuarios/{target.id}",
        json={"permisos": {"guias": "editar"}},
        headers=_auth(actor.id),
    )
    assert r.status_code == 403, (role, r.text)
    with SessionLocal() as db:
        filas = cast(
            int,
            db.execute(
                text(
                    "select count(*) from horarios.permisos_usuario where usuario_id = :u"
                ),
                {"u": target.id},
            ).scalar_one(),
        )
    assert filas == 0


def test_put_permisos_by_jefe_still_works(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Auxiliar")
    r = client.put(
        f"{API}/permisos/usuarios/{target.id}",
        json={"permisos": {"guias": "editar"}},
        headers=_auth(jefe.id),
    )
    assert r.status_code == 200, r.text


# --- Soporte /api/usuarios revokes sessions --------------------------------------


def _vigente(headers: dict[str, str]) -> int:
    return client.get("/api/usuarios/me", headers=headers).status_code


def test_role_change_revokes_old_token(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Tecnico")
    viejo = _auth(target.id)
    assert _vigente(viejo) == 200
    r = client.patch(
        f"/api/usuarios/{target.id}/rol",
        json={"role": "Auxiliar"},
        headers=_auth(jefe.id),
    )
    assert r.status_code == 200, r.text
    assert _vigente(viejo) == 401
    assert _vigente(_auth(target.id)) == 200


def test_deactivate_revokes_old_token_after_reactivation(
    make_usuario: MakeUsuario,
) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Tecnico")
    viejo = _auth(target.id)
    for activo in (False, True):
        r = client.patch(
            f"/api/usuarios/{target.id}/activo",
            json={"activo": activo},
            headers=_auth(jefe.id),
        )
        assert r.status_code == 200, r.text
    assert _vigente(viejo) == 401
    assert _vigente(_auth(target.id)) == 200


def test_reset_password_revokes_old_token(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Tecnico")
    viejo = _auth(target.id)
    r = client.post(
        f"/api/usuarios/{target.id}/reset-password",
        json={"password": "ClaveNueva123"},
        headers=_auth(jefe.id),
    )
    assert r.status_code == 204, r.text
    assert _vigente(viejo) == 401


# --- Asignacion user screen revokes sessions -------------------------------------


def test_asignacion_role_change_revokes_old_token(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Auxiliar")
    perfil = _perfil_id(target.id)
    viejo = _auth(target.id)
    r = client.patch(
        f"{API}/usuarios/{perfil}", json={"rol": "encargado"}, headers=_auth(jefe.id)
    )
    assert r.status_code == 200, r.text
    assert _vigente(viejo) == 401


def test_asignacion_deactivate_revokes_old_token(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Auxiliar")
    perfil = _perfil_id(target.id)
    viejo = _auth(target.id)
    for activo in (False, True):
        r = client.patch(
            f"{API}/usuarios/{perfil}", json={"activo": activo}, headers=_auth(jefe.id)
        )
        assert r.status_code == 200, r.text
    assert _vigente(viejo) == 401


def test_asignacion_password_reset_revokes_old_token(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Auxiliar")
    perfil = _perfil_id(target.id)
    viejo = _auth(target.id)
    r = client.post(
        f"{API}/usuarios/{perfil}/password",
        json={"password": "ClaveNueva123"},
        headers=_auth(jefe.id),
    )
    assert r.status_code == 204, r.text
    assert _vigente(viejo) == 401


def test_rename_keeps_old_token(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Auxiliar")
    perfil = _perfil_id(target.id)
    viejo = _auth(target.id)
    r = client.patch(
        f"{API}/usuarios/{perfil}",
        json={"nombre_completo": "Otro Nombre"},
        headers=_auth(jefe.id),
    )
    assert r.status_code == 200, r.text
    assert _vigente(viejo) == 200

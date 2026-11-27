"""Every write of the general user management is audited (entidad `usuario`).

Both screens (`/api/usuarios` and `/api/asignacion/usuarios`) leave exactly one
`AuditoriaCambios` row per request, with the actor, `campo: anterior → nuevo`
and never the password; a request that changes nothing leaves no row.

Self-contained: every row is created here and deleted at teardown.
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
DOMAIN = "test-auditoria-usuarios.local"
SOPORTE = "/api/usuarios"
ASIGNACION = "/api/asignacion/usuarios"
PASSWORD = "ClaveSecreta987"

MakeUsuario = Callable[..., Usuario]
Fila = dict[str, object]


def _ids_de_prueba() -> list[int]:
    with SessionLocal() as db:
        ids = db.execute(
            text('select "Id" from "Usuarios" where "Email" like :d'),
            {"d": f"%@{DOMAIN}"},
        ).scalars()
        return cast(list[int], list(ids))


def _cleanup() -> None:
    ids = _ids_de_prueba()
    with SessionLocal() as db:
        for uid in ids:
            for sql in (
                """delete from "AuditoriaCambios" where "UsuarioId" = :uid
                    or ("Entidad" in ('usuario', 'permisos') and "EntidadId" = :uid)""",
                "delete from horarios.permisos_usuario where usuario_id = :uid",
                "delete from horarios.perfiles where usuario_id = :uid",
                'delete from "Usuarios" where "Id" = :uid',
            ):
                _ = db.execute(text(sql), {"uid": uid})
        db.commit()


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    def _make(role: str, activo: bool = True) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prueba {role}",
                role=role,
                activo=activo,
                created_at=now,
                updated_at=now,
            )
            db.add(usuario)
            db.commit()
            db.refresh(usuario)
            db.expunge(usuario)
        return usuario

    yield _make
    _cleanup()


def _auth(usuario: Usuario) -> dict[str, str]:
    with SessionLocal() as db:
        actual = db.get(Usuario, usuario.id)
        assert actual is not None
        version = actual.token_version
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
        token_version=version,
    )
    return {"Authorization": f"Bearer {token}"}


def _filas(target_id: int, entidad: str = "usuario") -> list[Fila]:
    with SessionLocal() as db:
        rows = db.execute(
            text(
                """
                select "Accion" as accion, "Detalle" as detalle,
                       "UsuarioId" as actor_id, "UsuarioEmail" as actor_email,
                       "Rol" as rol
                  from "AuditoriaCambios"
                 where "Entidad" = :e and "EntidadId" = :t order by "Id"
                """
            ),
            {"e": entidad, "t": target_id},
        ).mappings()
        return [dict(r) for r in rows]


def _una(target_id: int, actor: Usuario, accion: str = "editar") -> str:
    filas = _filas(target_id)
    assert len(filas) == 1, filas
    fila = filas[0]
    assert fila["accion"] == accion
    assert fila["actor_id"] == actor.id
    assert fila["actor_email"] == actor.email
    assert fila["rol"] == actor.role
    detalle = str(fila["detalle"])
    assert PASSWORD not in detalle
    return detalle


def _perfil_id(jefe: Usuario, uid: int) -> str:
    r = client.get(ASIGNACION, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    perfiles = cast(list[Fila], r.json())
    return next(str(p["id"]) for p in perfiles if p["usuario_id"] == uid)


# --- /api/usuarios (Soporte screen) ---------------------------------------------


def test_soporte_create_is_audited(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    email = f"nuevo-{uuid4().hex[:8]}@{DOMAIN}"
    r = client.post(
        SOPORTE,
        json={
            "email": email,
            "display_name": "Nueva Persona",
            "role": "Tecnico",
            "password": PASSWORD,
        },
        headers=_auth(jefe),
    )
    assert r.status_code == 201, r.text
    detalle = _una(cast(int, cast(Fila, r.json())["id"]), jefe, "crear")
    assert detalle.startswith(f"{email}: ")
    assert "Tecnico" in detalle and "Nueva Persona" in detalle


def test_soporte_activo_is_audited_and_noop_is_not(make_usuario: MakeUsuario) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    r = client.patch(
        f"{SOPORTE}/{target.id}/activo", json={"activo": True}, headers=_auth(jefe)
    )
    assert r.status_code == 200, r.text
    assert _filas(target.id) == []
    r = client.patch(
        f"{SOPORTE}/{target.id}/activo", json={"activo": False}, headers=_auth(jefe)
    )
    assert r.status_code == 200, r.text
    assert _una(target.id, jefe) == f"{target.email}: activo: sí → no"


def test_soporte_rol_is_audited_and_noop_is_not(make_usuario: MakeUsuario) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    r = client.patch(
        f"{SOPORTE}/{target.id}/rol", json={"role": "Tecnico"}, headers=_auth(jefe)
    )
    assert r.status_code == 200, r.text
    assert _filas(target.id) == []
    r = client.patch(
        f"{SOPORTE}/{target.id}/rol", json={"role": "Encargado"}, headers=_auth(jefe)
    )
    assert r.status_code == 200, r.text
    assert _una(target.id, jefe) == f"{target.email}: rol: Tecnico → Encargado"


def test_soporte_reset_password_is_audited_without_the_password(
    make_usuario: MakeUsuario,
) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    r = client.post(
        f"{SOPORTE}/{target.id}/reset-password",
        json={"password": PASSWORD},
        headers=_auth(jefe),
    )
    assert r.status_code == 204, r.text
    detalle = _una(target.id, jefe)
    assert detalle == f"{target.email}: contraseña restablecida"
    assert "$2" not in detalle


def test_soporte_especialidad_is_audited_and_noop_is_not(
    make_usuario: MakeUsuario,
) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    r = client.patch(
        f"{SOPORTE}/{target.id}/especialidad",
        json={"especialidad": None},
        headers=_auth(jefe),
    )
    assert r.status_code == 204, r.text
    assert _filas(target.id) == []
    r = client.patch(
        f"{SOPORTE}/{target.id}/especialidad",
        json={"especialidad": "Redes"},
        headers=_auth(jefe),
    )
    assert r.status_code == 204, r.text
    assert _una(target.id, jefe) == f"{target.email}: especialidad: (vacío) → Redes"


def test_soporte_rejected_write_leaves_no_row(make_usuario: MakeUsuario) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    r = client.patch(
        f"{SOPORTE}/{target.id}/rol", json={"role": "Rey"}, headers=_auth(jefe)
    )
    assert r.status_code == 400
    assert _filas(target.id) == []


# --- /api/asignacion/usuarios (Angular Usuarios page) ------------------------------


def test_asignacion_create_is_audited(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    correo = f"nuevo-{uuid4().hex[:8]}@{DOMAIN}"
    r = client.post(
        ASIGNACION,
        json={
            "nombre_completo": "Otra Persona",
            "correo": correo,
            "password": PASSWORD,
            "rol": "tecnico",
        },
        headers=_auth(jefe),
    )
    assert r.status_code == 201, r.text
    detalle = _una(cast(int, cast(Fila, r.json())["usuario_id"]), jefe, "crear")
    assert detalle.startswith(f"{correo}: ")
    assert "Tecnico" in detalle and "Otra Persona" in detalle


def test_asignacion_patch_combines_fields_in_one_row(make_usuario: MakeUsuario) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    perfil_id = _perfil_id(jefe, target.id)
    r = client.patch(
        f"{ASIGNACION}/{perfil_id}",
        json={
            "rol": "encargado",
            "activo": False,
            "nombre_completo": "Nombre Nuevo",
            "turno_habitual": "M",
            "sabado_rotativo": True,
        },
        headers=_auth(jefe),
    )
    assert r.status_code == 200, r.text
    detalle = _una(target.id, jefe)
    assert detalle.startswith(f"{target.email}: ")
    for parte in (
        "nombre: Prueba Tecnico → Nombre Nuevo",
        "rol: Tecnico → Encargado",
        "activo: sí → no",
        "turno habitual: (vacío) → M",
        "sábado rotativo: no → sí",
    ):
        assert parte in detalle, detalle


def test_asignacion_noop_patch_writes_nothing(make_usuario: MakeUsuario) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    perfil_id = _perfil_id(jefe, target.id)
    r = client.patch(
        f"{ASIGNACION}/{perfil_id}",
        json={
            "rol": "tecnico",
            "activo": True,
            "nombre_completo": target.display_name,
            "sabado_rotativo": False,
        },
        headers=_auth(jefe),
    )
    assert r.status_code == 200, r.text
    assert _filas(target.id) == []


def test_asignacion_password_is_audited_without_the_password(
    make_usuario: MakeUsuario,
) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    perfil_id = _perfil_id(jefe, target.id)
    r = client.post(
        f"{ASIGNACION}/{perfil_id}/password",
        json={"password": PASSWORD},
        headers=_auth(jefe),
    )
    assert r.status_code == 204, r.text
    assert _una(target.id, jefe) == f"{target.email}: contraseña restablecida"


# --- /api/asignacion/permisos/usuarios/{id} ----------------------------------------


def test_permisos_put_is_audited_once_and_noop_is_not(
    make_usuario: MakeUsuario,
) -> None:
    jefe, target = make_usuario("Jefe"), make_usuario("Tecnico")
    url = f"/api/asignacion/permisos/usuarios/{target.id}"
    r = client.put(url, json={"permisos": {"equipo": "ver"}}, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    r = client.put(url, json={"permisos": {"equipo": "ver"}}, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    filas = _filas(target.id, "permisos")
    assert len(filas) == 1, filas
    assert filas[0]["actor_id"] == jefe.id
    assert "equipo: por rol -> ver" in str(filas[0]["detalle"])

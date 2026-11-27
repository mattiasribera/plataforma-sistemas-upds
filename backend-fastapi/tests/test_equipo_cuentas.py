"""Encargado and Auxiliar scopes of the users screen (`/api/asignacion/usuarios`).

The rules table of odd/tasks/usuarios-unificados.md, server-side (they used to
live on `/api/asignacion/equipo/cuentas`, now removed):

- Encargado (module `equipo` editar): sees encargados, auxiliares and
  invitados; creates auxiliares only; Invitado -> Auxiliar and
  Auxiliar <-> Encargado only; rejects (deactivates) an invitado; edits
  encargados and auxiliares; never their own account; never any other role.
- Auxiliar: encargados and auxiliares, read-only.

Every change lands in AuditoriaCambios (entidad `usuario`) without the
password; deactivating, resetting a password and changing the role revoke the
account's open sessions.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import cast
from uuid import uuid4

import bcrypt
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
URL = "/api/asignacion/usuarios"
DOMAIN = "test-equipo-cuentas.local"

PASSWORD = "Clave1234"

Json = dict[str, object]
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


def _usuario(usuario_id: int) -> Usuario:
    with SessionLocal() as db:
        usuario = db.get(Usuario, usuario_id)
        assert usuario is not None
        db.expunge(usuario)
    return usuario


def _valores(sql: str, **params: object) -> list[object]:
    with SessionLocal() as db:
        return cast(list[object], db.execute(text(sql), params).scalars().all())


def _auditoria(target_id: int) -> list[str]:
    filas = _valores(
        """
        select "Accion" || ': ' || "Detalle" from "AuditoriaCambios"
         where "Entidad" = 'usuario' and "EntidadId" = :t order by "Id"
        """,
        t=target_id,
    )
    return [str(f) for f in filas]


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


_LIMPIEZA = (
    """delete from "AuditoriaCambios"
        where "UsuarioId" = :uid or ("Entidad" = 'usuario' and "EntidadId" = :uid)""",
    "delete from horarios.permisos_usuario where usuario_id = :uid",
    "delete from horarios.perfiles where usuario_id = :uid",
    'delete from "Usuarios" where "Id" = :uid',
)


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    created: list[int] = []

    def _make(role: str, activo: bool = True) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prueba {role}",
                role=role,
                activo=activo,
                password_hash=bcrypt.hashpw(
                    PASSWORD.encode(), bcrypt.gensalt()
                ).decode(),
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
        ids = [
            cast(int, i)
            for i in _valores(
                'select "Id" from "Usuarios" where "Email" like :d', d=f"%@{DOMAIN}"
            )
        ]
        for uid in {*created, *ids}:
            for sql in _LIMPIEZA:
                _ = db.execute(text(sql), {"uid": uid})
        db.commit()


def _obj(r: httpx.Response) -> Json:
    return cast(Json, r.json())


def _lista(r: httpx.Response) -> list[Json]:
    return cast(list[Json], r.json())


def _listado(actor: Usuario) -> dict[int, Json]:
    """The actor's list by usuario_id (listing also syncs every perfil)."""
    r = client.get(URL, headers=_auth(actor.id))
    assert r.status_code == 200, r.text
    return {cast(int, c["usuario_id"]): c for c in _lista(r) if c["usuario_id"]}


def _perfil_id(usuario_id: int) -> str:
    """Perfil id of an account (run after a list, which creates the perfil)."""
    ids = _valores(
        "select id::text from horarios.perfiles where usuario_id = :u", u=usuario_id
    )
    assert len(ids) == 1, usuario_id
    return str(ids[0])


def _patch(actor: Usuario, target: Usuario, cuerpo: Json) -> httpx.Response:
    return client.patch(
        f"{URL}/{_perfil_id(target.id)}", json=cuerpo, headers=_auth(actor.id)
    )


def _password(actor: Usuario, target: Usuario, password: str) -> httpx.Response:
    return client.post(
        f"{URL}/{_perfil_id(target.id)}/password",
        json={"password": password},
        headers=_auth(actor.id),
    )


def _nuevo(rol: str = "auxiliar", **extra: object) -> Json:
    return {
        "nombre_completo": "Nueva Auxiliar",
        "correo": f"nuevo.{uuid4().hex[:6]}@{DOMAIN}",
        "password": PASSWORD,
        "rol": rol,
        **extra,
    }


def _identidad(usuario_id: int) -> tuple[object, ...]:
    u = _usuario(usuario_id)
    return (u.activo, u.display_name, u.role, u.password_hash, u.token_version)


# --- Auxiliar: read-only team list -------------------------------------------------


def test_auxiliar_sees_encargados_and_auxiliares_read_only(
    make_usuario: MakeUsuario,
) -> None:
    jefe = make_usuario("Jefe")
    actor = make_usuario("Auxiliar")
    enc = make_usuario("Encargado")
    aux = make_usuario("Auxiliar")
    otros = [make_usuario(r) for r in ("Invitado", "Tecnico", "Decano")]
    listado = _listado(actor)
    assert {actor.id, enc.id, aux.id} <= set(listado)
    assert not {jefe.id, *(o.id for o in otros)} & set(listado)
    assert {c["role"] for c in listado.values()} <= {"Encargado", "Auxiliar"}
    for fila in listado.values():
        assert fila["editable"] is False and fila["puede_desactivar"] is False
        assert fila["roles_permitidos"] == []
    r = client.get(f"{URL}/alcance", headers=_auth(actor.id))
    assert r.status_code == 200, r.text
    assert _obj(r) == {
        "alcance": "equipo",
        "roles_creables": [],
        "puede_desvincular_google": False,
    }


def test_auxiliar_cannot_write(make_usuario: MakeUsuario) -> None:
    actor = make_usuario("Auxiliar")
    aux = make_usuario("Auxiliar")
    _ = _listado(actor)
    antes = _identidad(aux.id)
    h = _auth(actor.id)
    assert client.post(URL, json=_nuevo(), headers=h).status_code == 403
    assert _patch(actor, aux, {"activo": False}).status_code == 403
    assert _patch(actor, aux, {"nombre_completo": "Z"}).status_code == 403
    assert _patch(actor, aux, {"rol": "encargado"}).status_code == 403
    assert _password(actor, aux, "ClaveNueva99").status_code == 403
    # Visible but not editable: a no-op is refused too (it used to return the row).
    assert _patch(actor, aux, {}).status_code == 403
    assert _patch(actor, aux, {"activo": True}).status_code == 403
    assert _identidad(aux.id) == antes
    assert _auditoria(aux.id) == []


def test_auxiliar_list_includes_team_perfiles_without_account(
    make_usuario: MakeUsuario,
) -> None:
    actor = make_usuario("Auxiliar")
    marca = uuid4().hex[:8]
    correo = f"importado-{marca}@{DOMAIN}"
    nombre = f"Importado {marca}"
    with SessionLocal() as db:
        _ = db.execute(
            text(
                """insert into horarios.perfiles (nombre_completo, correo, rol, activo)
                   values (:n, :c, 'auxiliar', true)"""
            ),
            {"n": nombre, "c": correo},
        )
        db.commit()
    try:
        r = client.get(URL, headers=_auth(actor.id))
        assert r.status_code == 200, r.text
        # Auxiliares don't receive emails, so find the row by its unique name.
        filas = [c for c in _lista(r) if c["nombre_completo"] == nombre]
        assert len(filas) == 1
        assert filas[0]["correo"] is None
        assert filas[0]["sin_cuenta"] is True and filas[0]["usuario_id"] is None
        assert filas[0]["editable"] is False
    finally:
        with SessionLocal() as db:
            _ = db.execute(
                text(
                    "delete from horarios.perfiles where usuario_id is null"
                    " and correo = :c"
                ),
                {"c": correo},
            )
            db.commit()


def test_auxiliar_with_equipo_editar_override_manages_like_an_encargado(
    make_usuario: MakeUsuario,
) -> None:
    actor = make_usuario("Auxiliar")
    _override(actor.id, "equipo", "editar")
    target = make_usuario("Auxiliar")
    _ = _listado(actor)
    r = _patch(actor, target, {"activo": False})
    assert r.status_code == 200, r.text


# --- Encargado: list -----------------------------------------------------------------


def test_encargado_sees_encargados_auxiliares_and_invitados(
    make_usuario: MakeUsuario,
) -> None:
    enc = make_usuario("Encargado")
    otro_enc = make_usuario("Encargado")
    aux = make_usuario("Auxiliar")
    baja = make_usuario("Auxiliar", activo=False)
    inv = make_usuario("Invitado")
    fuera = [make_usuario(r) for r in ("Jefe", "Tecnico", "Decano")]
    listado = _listado(enc)
    assert {enc.id, otro_enc.id, aux.id, baja.id, inv.id} <= set(listado)
    assert not {f.id for f in fuera} & set(listado)
    assert {c["role"] for c in listado.values()} <= {
        "Encargado",
        "Auxiliar",
        "Invitado",
    }
    assert listado[baja.id]["activo"] is False
    # What the Encargado may do with each row.
    assert listado[aux.id]["editable"] is True
    assert listado[aux.id]["puede_desactivar"] is True
    assert listado[aux.id]["roles_permitidos"] == ["encargado"]
    assert listado[otro_enc.id]["roles_permitidos"] == ["auxiliar"]
    assert listado[inv.id]["editable"] is False
    assert listado[inv.id]["puede_desactivar"] is True
    assert listado[inv.id]["roles_permitidos"] == ["auxiliar"]
    assert listado[enc.id]["editable"] is False
    assert listado[enc.id]["puede_desactivar"] is False
    assert listado[enc.id]["roles_permitidos"] == []


def test_alcance_of_the_encargado(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    r = client.get(f"{URL}/alcance", headers=_auth(enc.id))
    assert r.status_code == 200, r.text
    assert _obj(r) == {
        "alcance": "encargado",
        "roles_creables": ["auxiliar"],
        "puede_desvincular_google": False,
    }


@pytest.mark.parametrize("role", ["Tecnico", "Decano", "Invitado"])
def test_roles_outside_the_team_get_no_alcance(
    role: str, make_usuario: MakeUsuario
) -> None:
    actor = make_usuario(role)
    assert client.get(f"{URL}/alcance", headers=_auth(actor.id)).status_code == 403


# --- Encargado: create -------------------------------------------------------------


def test_encargado_creates_an_auxiliar(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    correo = f"Nuevo.{uuid4().hex[:6]}@{DOMAIN}"
    r = client.post(
        URL,
        json=_nuevo(nombre_completo="  Nueva Auxiliar ", correo=correo),
        headers=_auth(enc.id),
    )
    assert r.status_code == 201, r.text
    body = _obj(r)
    assert body["role"] == "Auxiliar" and body["rol"] == "auxiliar"
    assert body["activo"] is True and body["nombre_completo"] == "Nueva Auxiliar"
    assert body["editable"] is True
    nuevo = _usuario(cast(int, body["usuario_id"]))
    assert nuevo.email == correo.lower()
    assert nuevo.role == "Auxiliar" and not nuevo.can_view_dashboard
    assert nuevo.password_hash and bcrypt.checkpw(
        PASSWORD.encode(), nuevo.password_hash.encode()
    )
    auditoria = _auditoria(nuevo.id)
    assert len(auditoria) == 1 and auditoria[0].startswith("crear: ")
    assert PASSWORD not in auditoria[0]

    r = client.post(URL, json=_nuevo(correo=correo.upper()), headers=_auth(enc.id))
    assert r.status_code == 409


@pytest.mark.parametrize("rol", ["encargado", "admin", "tecnico", "decano"])
def test_encargado_creates_no_other_role(rol: str, make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    r = client.post(URL, json=_nuevo(rol), headers=_auth(enc.id))
    assert r.status_code == 403, r.text


def test_create_validates_password_and_fields(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    h = _auth(enc.id)
    assert client.post(URL, json=_nuevo(password="corta"), headers=h).status_code == 400
    r = client.post(URL, json=_nuevo(can_view_dashboard=True), headers=h)
    assert r.status_code == 422


# --- Encargado: edit -----------------------------------------------------------------


def test_rename_deactivate_and_reactivate_an_auxiliar(
    make_usuario: MakeUsuario,
) -> None:
    enc = make_usuario("Encargado")
    aux = make_usuario("Auxiliar")
    _ = _listado(enc)
    viejo = _auth(aux.id)
    r = _patch(enc, aux, {"nombre_completo": "Renombrada"})
    assert r.status_code == 200, r.text
    assert _obj(r)["nombre_completo"] == "Renombrada"
    assert client.get("/api/usuarios/me", headers=viejo).status_code == 200

    r = _patch(enc, aux, {"activo": False})
    assert r.status_code == 200, r.text
    assert _obj(r)["activo"] is False
    r = _patch(enc, aux, {"activo": True})
    assert r.status_code == 200, r.text
    assert client.get("/api/usuarios/me", headers=viejo).status_code == 401
    acciones = _auditoria(aux.id)
    assert len(acciones) == 3
    assert "Renombrada" in acciones[0]


def test_encargado_edits_another_encargado(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    otro = make_usuario("Encargado")
    _ = _listado(enc)
    r = _patch(enc, otro, {"nombre_completo": "Otro Encargado", "turno_habitual": "M"})
    assert r.status_code == 200, r.text
    assert _obj(r)["turno_habitual"] == "M"
    assert _password(enc, otro, "ClaveNueva99").status_code == 204


def test_reset_password_of_an_auxiliar(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    aux = make_usuario("Auxiliar")
    _ = _listado(enc)
    viejo = _auth(aux.id)
    assert _password(enc, aux, "corta").status_code == 400
    r = _password(enc, aux, "ClaveNueva99")
    assert r.status_code == 204, r.text
    assert client.get("/api/usuarios/me", headers=viejo).status_code == 401
    r = client.post(
        "/api/auth/login", json={"email": aux.email, "password": "ClaveNueva99"}
    )
    assert r.status_code == 200, r.text
    acciones = _auditoria(aux.id)
    assert len(acciones) == 1 and "ClaveNueva99" not in acciones[0]


# --- Encargado: roles ----------------------------------------------------------------


def test_promote_invitado_to_auxiliar(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    inv = make_usuario("Invitado")
    _ = _listado(enc)
    viejo = _auth(inv.id)
    r = _patch(enc, inv, {"rol": "auxiliar"})
    assert r.status_code == 200, r.text
    assert _obj(r)["role"] == "Auxiliar"
    assert _usuario(inv.id).role == "Auxiliar"
    # The /espera flow: the waiting session is revoked, a new login lands in the app.
    assert client.get("/api/usuarios/me", headers=viejo).status_code == 401
    assert len(_auditoria(inv.id)) == 1


def test_switch_auxiliar_and_encargado(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    aux = make_usuario("Auxiliar")
    _ = _listado(enc)
    r = _patch(enc, aux, {"rol": "encargado"})
    assert r.status_code == 200, r.text
    assert _usuario(aux.id).role == "Encargado"
    r = _patch(enc, aux, {"rol": "auxiliar"})
    assert r.status_code == 200, r.text
    assert _usuario(aux.id).role == "Auxiliar"


@pytest.mark.parametrize(
    ("desde", "hacia"),
    [
        ("Invitado", "encargado"),
        ("Invitado", "tecnico"),
        ("Invitado", "admin"),
        ("Auxiliar", "admin"),
        ("Auxiliar", "tecnico"),
        ("Auxiliar", "decano"),
        ("Auxiliar", "invitado"),
        ("Encargado", "admin"),
        ("Encargado", "invitado"),
    ],
)
def test_forbidden_transitions_are_403(
    desde: str, hacia: str, make_usuario: MakeUsuario
) -> None:
    enc = make_usuario("Encargado")
    target = make_usuario(desde)
    _ = _listado(enc)
    antes = _identidad(target.id)
    r = _patch(enc, target, {"rol": hacia})
    assert r.status_code == 403, r.text
    assert _identidad(target.id) == antes


def test_reject_invitado_deactivates_it_only(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    inv = make_usuario("Invitado")
    _ = _listado(enc)
    assert _patch(enc, inv, {"nombre_completo": "Z"}).status_code == 403
    assert _password(enc, inv, "ClaveNueva99").status_code == 403
    r = _patch(enc, inv, {"activo": False})
    assert r.status_code == 200, r.text
    assert _usuario(inv.id).activo is False
    # Re-enabling a rejected invitado is the Jefe's call.
    assert _patch(enc, inv, {"activo": True}).status_code == 403


@pytest.mark.parametrize("role", ["Tecnico", "Jefe", "Decano"])
def test_other_roles_are_out_of_reach(role: str, make_usuario: MakeUsuario) -> None:
    """Hidden roles answer 404 like an unknown id, also for a no-op PATCH."""
    enc = make_usuario("Encargado")
    target = make_usuario(role)
    _ = _listado(enc)
    antes = _identidad(target.id)
    assert _patch(enc, target, {}).status_code == 404
    assert _patch(enc, target, {"activo": False}).status_code == 404
    assert _patch(enc, target, {"nombre_completo": "Z"}).status_code == 404
    assert _patch(enc, target, {"rol": "auxiliar"}).status_code == 404
    assert _password(enc, target, "ClaveNueva99").status_code == 404
    r = client.delete(f"{URL}/{_perfil_id(target.id)}/google", headers=_auth(enc.id))
    assert r.status_code == 404
    assert _identidad(target.id) == antes
    assert _auditoria(target.id) == []


def test_encargado_cannot_edit_own_account(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    _ = _listado(enc)
    antes = _identidad(enc.id)
    assert _patch(enc, enc, {"nombre_completo": "Yo"}).status_code == 403
    assert _patch(enc, enc, {"rol": "auxiliar"}).status_code == 403
    assert _patch(enc, enc, {"activo": False}).status_code == 403
    assert _password(enc, enc, "ClaveNueva99").status_code == 403
    assert _identidad(enc.id) == antes


def test_update_rejects_unknown_and_permission_fields(
    make_usuario: MakeUsuario,
) -> None:
    enc = make_usuario("Encargado")
    aux = make_usuario("Auxiliar")
    _ = _listado(enc)
    for cuerpo in (
        {"role": "Encargado"},
        {"can_view_dashboard": True},
        {"correo": "a@b.c"},
    ):
        assert _patch(enc, aux, cuerpo).status_code == 422, cuerpo
    r = client.put(
        f"/api/asignacion/permisos/usuarios/{aux.id}",
        json={"permisos": {"equipo": "editar"}},
        headers=_auth(enc.id),
    )
    assert r.status_code == 403
    assert _usuario(aux.id).role == "Auxiliar"


def test_unknown_perfil_is_404(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    fake = "00000000-0000-0000-0000-000000000000"
    r = client.patch(f"{URL}/{fake}", json={"activo": False}, headers=_auth(enc.id))
    assert r.status_code == 404


# --- Accounts ranked above the actor -------------------------------------------------


@pytest.mark.parametrize(
    ("role", "modulo", "nivel"),
    [
        ("Auxiliar", "usuarios", "editar"),  # ADMIN by override
        ("Encargado", "usuarios", "editar"),
        ("Auxiliar", "usuarios", "ver"),  # LECTOR by override
        ("Auxiliar", "equipo", "editar"),  # Encargado by override
    ],
)
def test_encargado_cannot_touch_higher_scoped_accounts(
    role: str, modulo: str, nivel: str, make_usuario: MakeUsuario
) -> None:
    """A password reset would let the Encargado log in with more power."""
    enc = make_usuario("Encargado")
    target = make_usuario(role)
    _override(target.id, modulo, nivel)
    listado = _listado(enc)
    assert listado[target.id]["editable"] is False
    assert listado[target.id]["puede_desactivar"] is False
    assert listado[target.id]["roles_permitidos"] == []
    antes = _identidad(target.id)
    assert _password(enc, target, "ClaveNueva99").status_code == 403
    assert _patch(enc, target, {"activo": False}).status_code == 403
    assert _patch(enc, target, {"nombre_completo": "Z"}).status_code == 403
    otro = "auxiliar" if role == "Encargado" else "encargado"
    assert _patch(enc, target, {"rol": otro}).status_code == 403
    assert _identidad(target.id) == antes
    assert _auditoria(target.id) == []


def test_jefe_still_manages_higher_scoped_accounts(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Auxiliar")
    _override(target.id, "usuarios", "editar")
    _ = _listado(jefe)
    assert _password(jefe, target, "ClaveNueva99").status_code == 204


def test_invitado_with_an_override_is_not_promoted_by_an_encargado(
    make_usuario: MakeUsuario,
) -> None:
    """Overrides are dormant while the rol is invitado; promotion would wake them."""
    enc = make_usuario("Encargado")
    inv = make_usuario("Invitado")
    _override(inv.id, "usuarios", "editar")
    _ = _listado(enc)
    assert _patch(enc, inv, {"rol": "auxiliar"}).status_code == 403
    assert _usuario(inv.id).role == "Invitado"


def test_encargado_by_override_reaches_encargados_by_role(
    make_usuario: MakeUsuario,
) -> None:
    actor = make_usuario("Auxiliar")
    _override(actor.id, "equipo", "editar")
    enc = make_usuario("Encargado")
    _ = _listado(actor)
    assert _patch(actor, enc, {"nombre_completo": "Renombrado"}).status_code == 200


# --- A rejection is the Jefe's to undo -----------------------------------------------


def test_encargado_cannot_promote_a_rejected_invitado(
    make_usuario: MakeUsuario,
) -> None:
    enc = make_usuario("Encargado")
    inv = make_usuario("Invitado", activo=False)
    listado = _listado(enc)
    assert listado[inv.id]["roles_permitidos"] == []
    # Promote and re-activate in one request ...
    r = _patch(enc, inv, {"rol": "auxiliar", "activo": True})
    assert r.status_code == 403, r.text
    # ... or promote first and re-activate afterwards.
    assert _patch(enc, inv, {"rol": "auxiliar"}).status_code == 403
    assert _patch(enc, inv, {"activo": True}).status_code == 403
    u = _usuario(inv.id)
    assert (u.role, u.activo) == ("Invitado", False)


def test_reject_then_undo_is_refused(make_usuario: MakeUsuario) -> None:
    enc = make_usuario("Encargado")
    inv = make_usuario("Invitado")
    _ = _listado(enc)
    assert _patch(enc, inv, {"activo": False}).status_code == 200
    assert _patch(enc, inv, {"rol": "auxiliar"}).status_code == 403
    assert _patch(enc, inv, {"activo": True, "rol": "auxiliar"}).status_code == 403
    jefe = make_usuario("Jefe")
    r = _patch(jefe, inv, {"rol": "auxiliar", "activo": True})
    assert r.status_code == 200, r.text


# --- What the read-only team list shows ---------------------------------------------


def test_auxiliar_gets_only_name_role_and_turno(make_usuario: MakeUsuario) -> None:
    """No correo, Google email or especialidad ever reaches an Auxiliar's browser."""
    actor = make_usuario("Auxiliar")
    enc = make_usuario("Encargado")
    aux = make_usuario("Auxiliar")
    with SessionLocal() as db:
        _ = db.execute(
            text(
                """update "Usuarios" set "GoogleEmail" = :g, "Especialidad" = 'Redes'
                    where "Id" in (:a, :b)"""
            ),
            {"g": f"g-{uuid4().hex[:6]}@example.com", "a": enc.id, "b": aux.id},
        )
        db.commit()
    r = client.get(URL, headers=_auth(actor.id))
    assert r.status_code == 200, r.text
    filas = _lista(r)
    assert filas
    for fila in filas:
        assert fila["correo"] is None
        assert fila["google_email"] is None and fila["especialidad"] is None
        assert fila["nombre_completo"] and fila["role"] in ("Encargado", "Auxiliar")
    assert aux.email not in r.text and enc.email not in r.text
    por_id = {c["usuario_id"]: c for c in filas}
    assert por_id[aux.id]["rol"] == "auxiliar" and "turno_habitual" in por_id[aux.id]

    # Other scopes are unchanged: the Encargado still gets the contact data.
    listado = _listado(enc)
    assert listado[aux.id]["correo"] == aux.email
    assert listado[aux.id]["especialidad"] == "Redes"
    assert listado[aux.id]["google_email"]

"""Google account linking (GoogleSub) and the Invitado waiting flow.

`POST /api/auth/google` resolves GoogleSub → Usuarios.Email → imported perfil →
a new Invitado account (with one `cuenta_en_espera` aviso). `POST|DELETE
/api/auth/google/vincular` link the own account; the Jefe unlinks anyone from
the Usuarios screen (`DELETE /api/asignacion/usuarios/{perfil_id}/google`).

No network: ID tokens are signed with a throwaway RSA key and the real
verifier checks them against it. Everything lives under a test-only domain and
is deleted afterwards (the test DB has no seed users).
"""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from functools import partial
from typing import cast
from uuid import uuid4

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from jwt import PyJWK
from jwt.algorithms import RSAAlgorithm
from sqlalchemy import text

from app.core.config import settings
from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.routers.auth import get_verificador
from app.services.asignacion_perfiles import ensure_perfil
from app.services.google_auth import verificar_credencial
from app.services.tokens import crear_token

client: httpx.Client = TestClient(app)
DOMAIN = "test-google-vinculo.local"
CLIENT_ID = "test-client.apps.googleusercontent.com"
CLAVE = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ESPERA = "cuenta creada en espera al iniciar sesión con Google"


def _correo() -> str:
    return f"{uuid4().hex[:10]}@{DOMAIN}"


def _credencial(
    email: str, sub: str | None = None, nombre: str | None = "Persona Nueva"
) -> str:
    ahora = datetime.now(UTC)
    claims: dict[str, object] = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "sub": sub or uuid4().hex,
        "email": email,
        "email_verified": True,
        "iat": ahora,
        "exp": ahora + timedelta(minutes=5),
    }
    if nombre is not None:
        claims["name"] = nombre
    return jwt.encode(claims, CLAVE, algorithm="RS256", headers={"kid": "test"})


@pytest.fixture(autouse=True)
def verificador_local() -> Iterator[None]:
    publica = PyJWK(RSAAlgorithm.to_jwk(CLAVE.public_key(), as_dict=True), "RS256")
    app.dependency_overrides[get_verificador] = lambda: partial(
        verificar_credencial, client_id=CLIENT_ID, resolver_clave=lambda _t: publica
    )
    try:
        yield
    finally:
        _ = app.dependency_overrides.pop(get_verificador, None)


@pytest.fixture(autouse=True)
def limpieza() -> Iterator[None]:
    yield
    patron = f"%@{DOMAIN}"
    with SessionLocal() as db:
        for sql in (
            """delete from horarios.avisos where destinatario_id in
                 (select id from horarios.perfiles where lower(correo) like :p)""",
            """delete from "AuditoriaCambios" where "UsuarioId" in
                 (select "Id" from "Usuarios" where "Email" like :p)""",
            """delete from horarios.permisos_usuario where usuario_id in
                 (select "Id" from "Usuarios" where "Email" like :p)""",
            "delete from horarios.perfiles where lower(correo) like :p",
            'delete from "Usuarios" where "Email" like :p',
        ):
            _ = db.execute(text(sql), {"p": patron})
        db.commit()


def _usuario(
    email: str,
    role: str = "Tecnico",
    activo: bool = True,
    google_sub: str | None = None,
    perfil: bool = False,
) -> int:
    now = datetime.now(UTC)
    with SessionLocal() as db:
        usuario = Usuario(
            email=email,
            display_name=f"Prueba {role}",
            role=role,
            activo=activo,
            google_sub=google_sub,
            google_email=email if google_sub else None,
            created_at=now,
            updated_at=now,
        )
        db.add(usuario)
        db.flush()
        if perfil:
            _ = ensure_perfil(db, usuario)
        db.commit()
        return usuario.id


def _token(uid: int) -> dict[str, str]:
    with SessionLocal() as db:
        u = db.get(Usuario, uid)
        assert u is not None
        token = crear_token(
            u.id, u.display_name, u.role, u.email, settings.JWT_SECRET, u.token_version
        )
    return {"Authorization": f"Bearer {token}"}


def _login(credencial: str) -> httpx.Response:
    return client.post("/api/auth/google", json={"credential": credencial})


def _vincular(uid: int, credencial: str) -> httpx.Response:
    return client.post(
        "/api/auth/google/vincular", json={"credential": credencial}, headers=_token(uid)
    )


def _uno(sql: str, **params: object) -> object:
    with SessionLocal() as db:
        return cast(object, db.execute(text(sql), params).scalar_one())


def _cargar(uid: int) -> Usuario:
    with SessionLocal() as db:
        u = db.get(Usuario, uid)
        assert u is not None
        db.expunge(u)
        return u


def _auditoria(uid: int) -> list[str]:
    with SessionLocal() as db:
        return list(
            db.execute(
                text(
                    'select "Detalle" from "AuditoriaCambios" where "EntidadId" = :u'
                    + """ and "Entidad" = 'usuario' order by "Id" """
                ),
                {"u": uid},
            ).scalars()
        )


def _avisos_espera(perfil_correo: str) -> int:
    return cast(
        int,
        _uno(
            """select count(*) from horarios.avisos a
                 join horarios.perfiles p on p.id = a.destinatario_id
                where a.tipo = 'cuenta_en_espera' and lower(p.correo) = :c""",
            c=perfil_correo,
        ),
    )


# --- Migration -------------------------------------------------------------------------


def test_migration_adds_columns_unique_sub_and_aviso_tipo() -> None:
    columnas = _uno(
        """select string_agg(column_name || ':' || data_type || ':'
                  || coalesce(character_maximum_length::text, '') || ':' || is_nullable,
                  ',' order by column_name)
             from information_schema.columns
            where table_schema = 'public' and table_name = 'Usuarios'
              and column_name in ('GoogleSub', 'GoogleEmail')"""
    )
    assert columnas == (
        "GoogleEmail:character varying:320:YES,GoogleSub:character varying:255:YES"
    )
    unico = _uno(
        """select count(*) from pg_constraint
            where conrelid = 'public."Usuarios"'::regclass and contype = 'u'
              and conname = 'UQ_Usuarios_GoogleSub'"""
    )
    assert unico == 1
    check = cast(
        str,
        _uno(
            "select pg_get_constraintdef(oid) from pg_constraint where conname = 'avisos_tipo_check'"
        ),
    )
    assert "'cuenta_en_espera'" in check
    assert "'mantenimiento_vencido'" in check


# --- Sign-in resolution -----------------------------------------------------------------


def test_linked_sub_wins_over_a_different_email() -> None:
    sub = uuid4().hex
    uid = _usuario(_correo(), google_sub=sub)
    r = _login(_credencial(_correo(), sub=sub))
    assert r.status_code == 200, r.text
    assert r.json()["user"]["id"] == uid


def test_linked_sub_of_inactive_user_gets_403() -> None:
    sub = uuid4().hex
    _ = _usuario(_correo(), google_sub=sub, activo=False)
    r = _login(_credencial(_correo(), sub=sub))
    assert r.status_code == 403
    assert r.json()["detail"] == "Usuario desactivado"


def test_email_match_stores_the_google_identity() -> None:
    email = _correo()
    uid = _usuario(email, role="Auxiliar")
    sub = uuid4().hex
    r = _login(_credencial(email.upper(), sub=sub))
    assert r.status_code == 200, r.text
    assert r.json()["user"]["id"] == uid
    u = _cargar(uid)
    assert u.google_sub == sub
    assert u.google_email == email


def test_email_match_keeps_an_existing_different_link() -> None:
    email = _correo()
    uid = _usuario(email, google_sub="sub-previo-" + uuid4().hex)
    previo = _cargar(uid).google_sub
    r = _login(_credencial(email))
    assert r.status_code == 200, r.text
    assert r.json()["user"]["id"] == uid
    assert _cargar(uid).google_sub == previo


def test_imported_perfil_creates_account_with_google_identity() -> None:
    correo = _correo()
    with SessionLocal() as db:
        _ = db.execute(
            text(
                "insert into horarios.perfiles (nombre_completo, correo, rol, activo)"
                + " values ('Auxiliar Importada', :c, 'auxiliar', true)"
            ),
            {"c": correo},
        )
        db.commit()
    sub = uuid4().hex
    r = _login(_credencial(correo, sub=sub))
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "Auxiliar"
    u = _cargar(cast(int, r.json()["user"]["id"]))
    assert u.google_sub == sub
    assert u.google_email == correo


def test_unknown_google_account_waits_as_invitado_with_one_aviso() -> None:
    encargado = _correo()
    jefe = _correo()
    _ = _usuario(encargado, role="Encargado", perfil=True)
    _ = _usuario(jefe, role="Jefe", perfil=True)
    correo = _correo()
    sub = uuid4().hex

    r = _login(_credencial(correo, sub=sub, nombre="Ana Nueva"))
    assert r.status_code == 200, r.text
    user = cast(dict[str, object], r.json()["user"])
    assert user["role"] == "Invitado"
    uid = cast(int, user["id"])
    u = _cargar(uid)
    assert (u.email, u.display_name, u.role) == (correo, "Ana Nueva", "Invitado")
    assert u.password_hash is None
    assert u.can_view_dashboard is False
    assert u.activo is True
    assert (u.google_sub, u.google_email) == (sub, correo)
    rol = _uno("select rol from horarios.perfiles where usuario_id = :u", u=uid)
    assert rol == "invitado"
    assert any(ESPERA in d for d in _auditoria(uid))
    assert _avisos_espera(encargado) == 1
    assert _avisos_espera(jefe) == 1
    with SessionLocal() as db:
        titulo, enlace = db.execute(
            text(
                """select a.titulo, a.enlace from horarios.avisos a
                     join horarios.perfiles p on p.id = a.destinatario_id
                    where a.tipo = 'cuenta_en_espera' and lower(p.correo) = :c"""
            ),
            {"c": encargado},
        ).one()
    assert "Ana Nueva" in titulo
    assert enlace == "/usuarios"

    # The session works and lands on the waiting screen data.
    me = client.get(
        "/api/asignacion/me", headers={"Authorization": f"Bearer {r.json()['token']}"}
    )
    assert me.status_code == 200, me.text
    assert me.json()["role"] == "Invitado"

    # Signing in again reuses the account: no duplicate, no second aviso.
    r2 = _login(_credencial(correo, sub=sub))
    assert r2.status_code == 200, r2.text
    assert r2.json()["user"]["id"] == uid
    assert _uno('select count(*) from "Usuarios" where lower("Email") = :c', c=correo) == 1
    assert _avisos_espera(encargado) == 1


def test_invitado_name_falls_back_to_the_email_local_part() -> None:
    correo = _correo()
    r = _login(_credencial(correo, nombre=None))
    assert r.status_code == 200, r.text
    assert r.json()["user"]["display_name"] == correo.split("@")[0]


def test_ineligible_imported_perfil_still_gets_403() -> None:
    correo = _correo()
    with SessionLocal() as db:
        _ = db.execute(
            text(
                "insert into horarios.perfiles (nombre_completo, correo, rol, activo)"
                + " values ('Admin Importado', :c, 'admin', true)"
            ),
            {"c": correo},
        )
        db.commit()
    r = _login(_credencial(correo))
    assert r.status_code == 403
    assert _uno('select count(*) from "Usuarios" where lower("Email") = :c', c=correo) == 0


# --- Linking the own account ------------------------------------------------------------


def test_link_then_sign_in_with_that_google_account() -> None:
    uid = _usuario(_correo())
    gmail = _correo()
    sub = uuid4().hex
    r = _vincular(uid, _credencial(gmail, sub=sub))
    assert r.status_code == 200, r.text
    assert r.json() == {"google_email": gmail}
    u = _cargar(uid)
    assert (u.google_sub, u.google_email) == (sub, gmail)
    assert any(f"cuenta de Google vinculada: {gmail}" in d for d in _auditoria(uid))

    estado = client.get("/api/auth/google/vinculo", headers=_token(uid))
    assert estado.status_code == 200
    assert estado.json() == {"google_email": gmail}

    login = _login(_credencial(gmail, sub=sub))
    assert login.status_code == 200, login.text
    assert login.json()["user"]["id"] == uid

    # Linking the same Google account again is a no-op.
    assert _vincular(uid, _credencial(gmail, sub=sub)).status_code == 200


def test_link_refuses_a_google_account_linked_to_another_user() -> None:
    sub = uuid4().hex
    _ = _usuario(_correo(), google_sub=sub)
    uid = _usuario(_correo())
    r = _vincular(uid, _credencial(_correo(), sub=sub))
    assert r.status_code == 409
    assert r.json()["detail"] == "Esa cuenta de Google ya está vinculada a otro usuario."
    assert _cargar(uid).google_sub is None


def test_link_refuses_the_email_of_another_account() -> None:
    otro = _correo()
    _ = _usuario(otro)
    uid = _usuario(_correo())
    r = _vincular(uid, _credencial(otro))
    assert r.status_code == 409
    assert _cargar(uid).google_sub is None


def test_link_refuses_when_another_google_account_is_linked() -> None:
    uid = _usuario(_correo(), google_sub=uuid4().hex)
    r = _vincular(uid, _credencial(_correo()))
    assert r.status_code == 409


def test_link_requires_a_session() -> None:
    r = client.post("/api/auth/google/vincular", json={"credential": _credencial(_correo())})
    assert r.status_code == 401


def test_link_with_a_bad_credential_is_400_not_401() -> None:
    # 401 would make the app drop the (valid) session of the person linking.
    uid = _usuario(_correo())
    r = _vincular(uid, "no-es-un-jwt")
    assert r.status_code == 400


def test_unlink_own_account() -> None:
    email = _correo()
    uid = _usuario(email, google_sub=uuid4().hex)
    r = client.delete("/api/auth/google/vincular", headers=_token(uid))
    assert r.status_code == 200, r.text
    assert r.json() == {"google_email": None}
    u = _cargar(uid)
    assert (u.google_sub, u.google_email) == (None, None)
    assert any("cuenta de Google desvinculada" in d for d in _auditoria(uid))


# --- Jefe: Usuarios screen --------------------------------------------------------------


def _perfil_id(uid: int) -> str:
    return str(_uno("select id from horarios.perfiles where usuario_id = :u", u=uid))


def test_jefe_sees_and_unlinks_another_users_google_account() -> None:
    jefe = _usuario(_correo(), role="Jefe", perfil=True)
    email = _correo()
    uid = _usuario(email, google_sub=uuid4().hex, perfil=True)
    version = _cargar(uid).token_version

    lista = client.get("/api/asignacion/usuarios", headers=_token(jefe))
    assert lista.status_code == 200, lista.text
    fila = next(f for f in lista.json() if f["usuario_id"] == uid)
    assert fila["google_email"] == email

    r = client.delete(
        f"/api/asignacion/usuarios/{_perfil_id(uid)}/google", headers=_token(jefe)
    )
    assert r.status_code == 200, r.text
    assert r.json()["google_email"] is None
    u = _cargar(uid)
    assert (u.google_sub, u.google_email) == (None, None)
    # Unlinking does not revoke the sessions (the link only matters at sign-in).
    assert u.token_version == version
    assert any("cuenta de Google desvinculada" in d for d in _auditoria(uid))


def test_non_jefe_cannot_unlink_another_user() -> None:
    tecnico = _usuario(_correo(), role="Tecnico", perfil=True)
    uid = _usuario(_correo(), google_sub=uuid4().hex, perfil=True)
    r = client.delete(
        f"/api/asignacion/usuarios/{_perfil_id(uid)}/google", headers=_token(tecnico)
    )
    # A Tecnico can't see the users list, so the account is hidden: 404, not 403.
    assert r.status_code == 404
    assert _cargar(uid).google_sub is not None


def test_me_exposes_the_google_email() -> None:
    email = _correo()
    uid = _usuario(email, google_sub=uuid4().hex, perfil=True)
    me = client.get("/api/asignacion/me", headers=_token(uid))
    assert me.status_code == 200, me.text
    assert me.json()["google_email"] == email

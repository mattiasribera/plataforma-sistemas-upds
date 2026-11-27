"""Sign in with Google: `POST /api/auth/google` and `GET /api/auth/config`.

No network: the tests sign their own ID tokens with a throwaway RSA key and
override `get_verificador` so the real verifier checks them against that key
instead of Google's JWKS. Accounts and perfiles live under a test-only domain
and are deleted afterwards (the test DB has no seed users).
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
from sqlalchemy import func, select, text

from app.core.config import Settings, settings
from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.routers.auth import get_verificador
from app.services.google_auth import (
    GOOGLE_CLIENT_ID_PUBLICO,
    verificar_credencial,
)
from app.services.tokens import validar_token


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
DOMAIN = "test-login-google.local"
CLIENT_ID = "test-client.apps.googleusercontent.com"
CLAVE = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTRA_CLAVE = rsa.generate_private_key(public_exponent=65537, key_size=2048)
SIN_ACCESO = "No tienes acceso. Pide al Encargado o a la Jefatura que te habilite."
DETALLE_ALTA = "cuenta creada al iniciar sesión con Google"


def _correo() -> str:
    return f"{uuid4().hex[:10]}@{DOMAIN}"


def _credencial(
    email: str,
    cambios: dict[str, object] | None = None,
    firma: rsa.RSAPrivateKey = CLAVE,
) -> str:
    ahora = datetime.now(UTC)
    claims: dict[str, object] = {
        "iss": "https://accounts.google.com",
        "aud": CLIENT_ID,
        "sub": uuid4().hex,
        "email": email,
        "email_verified": True,
        "name": "Persona de Prueba",
        "iat": ahora,
        "exp": ahora + timedelta(minutes=5),
    }
    claims.update(cambios or {})
    claims = {k: v for k, v in claims.items() if v is not None}
    return jwt.encode(claims, firma, algorithm="RS256", headers={"kid": "test"})


@pytest.fixture(autouse=True)
def verificador_local() -> Iterator[None]:
    """The real verifier, with the test key instead of Google's JWKS."""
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
            """delete from "AuditoriaCambios" where "UsuarioId" in
                 (select "Id" from "Usuarios" where "Email" like :p)""",
            """delete from horarios.permisos_usuario where usuario_id in
                 (select "Id" from "Usuarios" where "Email" like :p)""",
            "delete from horarios.perfiles where lower(correo) like :p",
            'delete from "Usuarios" where "Email" like :p',
        ):
            _ = db.execute(text(sql), {"p": patron})
        db.commit()


def _usuario(email: str, role: str = "Tecnico", activo: bool = True) -> int:
    now = datetime.now(UTC)
    with SessionLocal() as db:
        usuario = Usuario(
            email=email,
            display_name=f"Prueba {role}",
            role=role,
            activo=activo,
            created_at=now,
            updated_at=now,
        )
        db.add(usuario)
        db.commit()
        return usuario.id


_INSERT_PERFIL = (
    "insert into horarios.perfiles (nombre_completo, correo, rol, activo)"
    + " values ('Auxiliar Importada', :c, :r, :a) returning id"
)


def _perfil(correo: str, rol: str = "auxiliar", activo: bool = True) -> str:
    with SessionLocal() as db:
        perfil_id = cast(
            object,
            db.execute(
                text(_INSERT_PERFIL), {"c": correo, "r": rol, "a": activo}
            ).scalar_one(),
        )
        db.commit()
    return str(perfil_id)


def _login(credencial: str) -> httpx.Response:
    return client.post("/api/auth/google", json={"credential": credencial})


def _detalle(r: httpx.Response) -> str:
    return cast(str, cast(dict[str, object], r.json())["detail"])


def _uno(sql: str, **params: object) -> object:
    with SessionLocal() as db:
        return cast(object, db.execute(text(sql), params).scalar_one())


# --- Existing accounts --------------------------------------------------------------


def test_existing_active_user_logs_in_case_insensitively() -> None:
    email = _correo()
    uid = _usuario(email, role="Auxiliar")
    r = _login(_credencial(f"  {email.upper()} "))
    assert r.status_code == 200, r.text
    body = cast(dict[str, object], r.json())
    user = cast(dict[str, object], body["user"])
    token = cast(str, body["token"])
    assert user["id"] == uid
    assert user["email"] == email
    claims = validar_token(token, settings.JWT_SECRET)
    assert claims["sub"] == str(uid)
    assert claims["token_version"] == 0
    me = client.get(
        "/api/asignacion/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert me.status_code == 200, me.text
    assert me.json()["usuario_id"] == uid


def test_inactive_user_gets_403() -> None:
    email = _correo()
    _ = _usuario(email, activo=False)
    r = _login(_credencial(email))
    assert r.status_code == 403
    assert _detalle(r) == "Usuario desactivado"


# --- Imported perfiles ---------------------------------------------------------------


@pytest.mark.parametrize(("rol", "role"), [("auxiliar", "Auxiliar"), ("encargado", "Encargado")])
def test_unlinked_perfil_creates_account_once(rol: str, role: str) -> None:
    correo = _correo()
    perfil_id = _perfil(correo, rol=rol)

    r = _login(_credencial(correo))
    assert r.status_code == 200, r.text
    uid = cast(int, r.json()["user"]["id"])
    assert r.json()["user"]["role"] == role

    with SessionLocal() as db:
        usuario = db.get(Usuario, uid)
        assert usuario is not None
        assert usuario.email == correo
        assert usuario.display_name == "Auxiliar Importada"
        assert usuario.role == role
        assert usuario.activo is True
        assert usuario.password_hash is None
        assert usuario.can_view_dashboard is False
        assert usuario.token_version == 0
    assert str(_uno("select usuario_id from horarios.perfiles where id = :p", p=perfil_id)) == str(uid)
    detalle = cast(
        str,
        _uno(
            'select "Detalle" from "AuditoriaCambios" where "UsuarioId" = :u'
            + """ and "Entidad" = 'usuario' and "Accion" = 'crear' and "EntidadId" = :u""",
            u=uid,
        ),
    )
    assert DETALLE_ALTA in detalle

    # A second sign-in reuses the account: no duplicate, no second perfil.
    r2 = _login(_credencial(correo))
    assert r2.status_code == 200, r2.text
    assert r2.json()["user"]["id"] == uid
    with SessionLocal() as db:
        n = db.scalar(
            select(func.count()).select_from(Usuario).where(func.lower(Usuario.email) == correo)
        )
    assert n == 1
    assert _uno("select count(*) from horarios.perfiles where lower(correo) = :c", c=correo) == 1


def test_google_created_account_cannot_use_password_login() -> None:
    correo = _correo()
    _ = _perfil(correo)
    assert _login(_credencial(correo)).status_code == 200
    r = client.post("/api/auth/login", json={"email": correo, "password": "cualquier-cosa"})
    assert r.status_code == 401


@pytest.mark.parametrize(("rol", "activo"), [("auxiliar", False), ("tecnico", True), ("admin", True)])
def test_perfil_not_eligible_gets_403(rol: str, activo: bool) -> None:
    correo = _correo()
    _ = _perfil(correo, rol=rol, activo=activo)
    r = _login(_credencial(correo))
    assert r.status_code == 403
    assert _detalle(r) == SIN_ACCESO
    assert _uno('select count(*) from "Usuarios" where lower("Email") = :c', c=correo) == 0


def test_unknown_email_waits_as_invitado() -> None:
    # Since 0059 an unknown Google account gets an Invitado account (see
    # tests/test_google_vinculo.py for the aviso and the re-login).
    r = _login(_credencial(_correo()))
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "Invitado"


# --- Token verification ----------------------------------------------------------------


@pytest.mark.parametrize(
    "cambios",
    [
        {"email_verified": False},
        {"email_verified": None},
        {"aud": "otro-cliente.apps.googleusercontent.com"},
        {"iss": "https://evil.example.com"},
        {"exp": datetime.now(UTC) - timedelta(hours=1)},
        {"email": None},
    ],
)
def test_invalid_token_gets_generic_401(cambios: dict[str, object]) -> None:
    email = _correo()
    _ = _usuario(email)
    r = _login(_credencial(email, cambios))
    assert r.status_code == 401
    assert _detalle(r) == "No se pudo verificar tu cuenta de Google. Inténtalo de nuevo."


def test_token_signed_by_another_key_gets_401() -> None:
    email = _correo()
    _ = _usuario(email)
    r = _login(_credencial(email, firma=OTRA_CLAVE))
    assert r.status_code == 401
    assert _detalle(r) == "No se pudo verificar tu cuenta de Google. Inténtalo de nuevo."


def test_garbage_credential_gets_401() -> None:
    assert _login("no-es-un-jwt").status_code == 401


def test_issuer_without_scheme_is_accepted() -> None:
    email = _correo()
    _ = _usuario(email)
    assert _login(_credencial(email, {"iss": "accounts.google.com"})).status_code == 200


# --- Config / feature flag -------------------------------------------------------------


def test_config_exposes_client_id_and_flag() -> None:
    r = client.get("/api/auth/config")
    assert r.status_code == 200
    assert r.json() == {
        "google_client_id": settings.GOOGLE_CLIENT_ID,
        "google_enabled": settings.GOOGLE_LOGIN_ENABLED,
    }


def test_disabled_flag_hides_the_endpoint(monkeypatch: pytest.MonkeyPatch) -> None:
    email = _correo()
    _ = _usuario(email)
    monkeypatch.setattr(settings, "GOOGLE_LOGIN_ENABLED", False)
    assert _login(_credencial(email)).status_code == 404
    assert client.get("/api/auth/config").json()["google_enabled"] is False


def test_empty_env_values_fall_back_to_defaults() -> None:
    s = Settings.model_validate(
        {
            "DATABASE_URL": "postgresql://x/y",
            "JWT_SECRET": "secreto",
            "GOOGLE_CLIENT_ID": "  ",
            "GOOGLE_LOGIN_ENABLED": "",
        }
    )
    assert s.GOOGLE_CLIENT_ID == GOOGLE_CLIENT_ID_PUBLICO
    assert s.GOOGLE_LOGIN_ENABLED is True


def test_default_verifier_uses_configured_client_id() -> None:
    _ = app.dependency_overrides.pop(get_verificador, None)
    verificador = get_verificador()
    assert isinstance(verificador, partial)
    assert verificador.keywords["client_id"] == settings.GOOGLE_CLIENT_ID

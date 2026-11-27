"""Portfolio demo mode: one-click sign-in (`POST /api/auth/demo`) and its guards.

With DEMO_MODE off (the default) the endpoint does not exist (404) and the login
config carries no `demo` key; with it on, each role signs in as its seeded demo
account and gets the same session a password login gives. The seed and reset
scripts refuse to run without DEMO_MODE=true in their environment.
"""

import os
import subprocess
import sys
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.core import rate_limit
from app.core.config import settings
from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.demo import CUENTAS_DEMO
from app.services.tokens import CLAIM_ROL, validar_token

client = TestClient(app)
BACKEND = Path(__file__).resolve().parents[1]


@pytest.fixture
def cuentas_demo() -> Iterator[None]:
    """The four demo accounts, created for the test when missing and removed after."""
    creadas: list[int] = []
    ahora = datetime.now(UTC)
    with SessionLocal() as db:
        for cuenta in CUENTAS_DEMO.values():
            existe = db.scalars(
                select(Usuario).where(func.lower(Usuario.email) == cuenta.email)
            ).first()
            if existe is None:
                usuario = Usuario(
                    email=cuenta.email,
                    display_name=cuenta.nombre,
                    role=cuenta.role,
                    estado_actual="Ausente",
                    can_view_dashboard=cuenta.dashboard,
                    activo=True,
                    token_version=0,
                    created_at=ahora,
                    updated_at=ahora,
                )
                db.add(usuario)
                db.flush()
                creadas.append(usuario.id)
        db.commit()
    try:
        yield
    finally:
        with SessionLocal() as db:
            for uid in creadas:
                usuario = db.get(Usuario, uid)
                if usuario is not None:
                    db.delete(usuario)
            db.commit()


@pytest.fixture
def demo(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "DEMO_MODE", True)


def test_demo_endpoint_is_404_when_demo_mode_is_off(cuentas_demo: None) -> None:
    assert settings.DEMO_MODE is False
    for rol in ("jefe", "tecnico", "encargado", "auxiliar"):
        r = client.post("/api/auth/demo", json={"rol": rol})
        assert r.status_code == 404
        assert "token" not in r.text
    # Even a malformed body answers 404, not a validation error.
    assert client.post("/api/auth/demo", json={}).status_code == 404


def test_login_config_has_no_demo_key_when_off() -> None:
    assert "demo" not in client.get("/api/auth/config").json()


def test_login_config_says_demo_when_on(demo: None) -> None:
    body = client.get("/api/auth/config").json()
    assert body["demo"] is True
    assert body["google_enabled"] == settings.GOOGLE_LOGIN_ENABLED


@pytest.mark.parametrize("rol", ["jefe", "tecnico", "encargado", "auxiliar"])
def test_demo_login_issues_a_working_session_per_role(
    rol: str, cuentas_demo: None, demo: None
) -> None:
    cuenta = CUENTAS_DEMO[rol]  # type: ignore[index]
    r = client.post("/api/auth/demo", json={"rol": rol})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["email"] == cuenta.email
    assert body["user"]["role"] == cuenta.role
    assert body["user"]["display_name"] == cuenta.nombre
    claims = validar_token(body["token"], settings.JWT_SECRET)
    assert claims[CLAIM_ROL] == cuenta.role
    # The token opens an authenticated route like any password session.
    auth = {"Authorization": f"Bearer {body['token']}"}
    assert client.get("/api/auth/google/vinculo", headers=auth).status_code == 200


def test_demo_login_rejects_an_unknown_role(cuentas_demo: None, demo: None) -> None:
    assert client.post("/api/auth/demo", json={"rol": "decano"}).status_code == 422
    assert client.post("/api/auth/demo", json={"rol": "admin"}).status_code == 422


def test_demo_login_without_seeded_accounts_is_503(
    demo: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setitem(
        CUENTAS_DEMO,
        "jefe",
        CUENTAS_DEMO["jefe"].__class__("nadie@demo.upds.test", "Nadie", "Jefe", True),
    )
    r = client.post("/api/auth/demo", json={"rol": "jefe"})
    assert r.status_code == 503
    assert (
        r.json()["detail"]
        == "La demo se está preparando. Inténtalo de nuevo en un minuto."
    )


def test_demo_login_is_rate_limited_per_ip(
    cuentas_demo: None, demo: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "DEMO_LOGIN_PER_MINUTE", 2)
    rate_limit.reset()
    try:
        ip = {"CF-Connecting-IP": "203.0.113.77"}
        codigos = [
            client.post(
                "/api/auth/demo", json={"rol": "tecnico"}, headers=ip
            ).status_code
            for _ in range(3)
        ]
        assert codigos == [200, 200, 429]
        otra = {"CF-Connecting-IP": "203.0.113.78"}
        assert (
            client.post(
                "/api/auth/demo", json={"rol": "tecnico"}, headers=otra
            ).status_code
            == 200
        )
    finally:
        rate_limit.reset()


def test_demo_accounts_cannot_change_their_password(
    cuentas_demo: None, demo: None
) -> None:
    token = client.post("/api/auth/demo", json={"rol": "jefe"}).json()["token"]
    r = client.post(
        "/api/auth/password",
        json={"actual": "lo-que-sea", "nueva": "otra-clave-larga"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert r.status_code == 403
    assert r.json()["detail"] == "No disponible en la demo."


def test_password_login_still_behaves_as_before() -> None:
    """The normal email + password login is untouched by the demo mode code."""
    email = "rodrigo.saavedra@demo.upds.test"
    password = os.environ.get("SEED_PASSWORD", "")
    ok = client.post("/api/auth/login", json={"email": email, "password": password})
    assert ok.status_code == 200
    body = ok.json()
    assert set(body) == {"token", "user"}
    assert set(body["user"]) == {
        "id",
        "display_name",
        "role",
        "email",
        "estado_actual",
        "can_view_dashboard",
    }
    assert body["user"]["email"] == email
    assert (
        validar_token(body["token"], settings.JWT_SECRET)[CLAIM_ROL]
        == body["user"]["role"]
    )
    mala = client.post(
        "/api/auth/login", json={"email": email, "password": "incorrecta-123"}
    )
    assert mala.status_code == 401
    assert mala.json()["detail"] == "Contraseña incorrecta"


def _script(nombre: str) -> subprocess.CompletedProcess[str]:
    env = {k: v for k, v in os.environ.items() if k != "DEMO_MODE"}
    return subprocess.run(
        [sys.executable, f"scripts/{nombre}"],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )


@pytest.mark.parametrize("nombre", ["reset_demo.py", "seed_demo.py"])
def test_demo_scripts_refuse_without_demo_mode(nombre: str) -> None:
    with SessionLocal() as db:
        antes = db.scalar(select(func.count()).select_from(Usuario))
    r = _script(nombre)
    assert r.returncode != 0
    assert "DEMO_MODE=true" in r.stderr
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Usuario)) == antes

"""Auditoría: solo un Jefe puede leerla; los cambios quedan registrados."""

import os

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token

client = TestClient(app)

UID_JEFE = 8
UID_TEC = 2
UID_ADMIN = 1
EMAILS = {
    1: "rodrigo.saavedra@demo.upds.test",
    2: "diego.rocha@demo.upds.test",
    8: "julio.mamani@demo.upds.test",
}
_tokens: dict[int, str] = {}


def h(uid: int) -> dict[str, str]:
    if uid not in _tokens:
        r = client.post(
            "/api/auth/login",
            json={"email": EMAILS[uid], "password": os.environ["SEED_PASSWORD"]},
        )
        assert r.status_code == 200, r.text
        _tokens[uid] = r.json()["token"]
    return {"Authorization": f"Bearer {_tokens[uid]}"}


def _encargado() -> dict[str, str]:
    """Session of an active Encargado. Its password is not the shared seed one,
    so the token is minted from the account like a login would."""
    with SessionLocal() as db:
        u = db.scalars(
            select(Usuario).where(Usuario.role == "Encargado", Usuario.activo.is_(True))
        ).first()
        assert u is not None, "la base de pruebas no tiene un Encargado activo"
        token = crear_token(
            u.id, u.display_name, u.role, u.email, os.environ["JWT_SECRET"],
            token_version=u.token_version,
        )
    return {"Authorization": f"Bearer {token}"}


def test_lectura_solo_jefe():
    # Jefe: 200
    r = client.get("/api/auditoria", headers=h(UID_JEFE))
    assert r.status_code == 200, r.text
    assert isinstance(r.json(), list)
    # Tecnico con dashboard (el dev): 200
    r = client.get("/api/auditoria", headers=h(UID_ADMIN))
    assert r.status_code == 200, r.text
    # Tecnico comun: 403
    assert client.get("/api/auditoria", headers=h(UID_TEC)).status_code == 403
    # sin sesion: 401
    assert client.get("/api/auditoria").status_code == 401


def test_lectura_encargado_tambien_403():
    """Un Encargado gestiona los labs pero NO ve el rastro de cambios."""
    header = _encargado()
    assert client.get("/api/auditoria", headers=header).status_code == 403

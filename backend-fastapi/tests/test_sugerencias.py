"""Tests del buzón de sugerencias contra la base de prueba real."""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, text

from app.db.base import SessionLocal
from app.main import app
from app.models.sugerencia import Sugerencia
from app.models.usuario import Usuario
from app.services.tokens import crear_token

UID_TECNICO = 2  # Diego: Tecnico sin dashboard
UID_JEFE = 8  # Julio: Jefe
MARK = "TEST-SUG-"

client = TestClient(app)

EMAILS = {
    UID_TECNICO: "diego.rocha@demo.upds.test",
    UID_JEFE: "julio.mamani@demo.upds.test",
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


def _limpiar() -> None:
    with SessionLocal() as db:
        db.execute(delete(Sugerencia).where(Sugerencia.texto.like(f"{MARK}%")))
        db.commit()


@pytest.fixture(autouse=True)
def sin_residuos():
    _limpiar()
    yield
    _limpiar()


def _crear(texto: str, headers: dict[str, str] | None = None) -> dict[str, object]:
    r = client.post(
        "/api/sugerencias", json={"texto": texto}, headers=headers or h(UID_TECNICO)
    )
    assert r.status_code == 201, r.text
    return r.json()


def _ids_listados(headers: dict[str, str]) -> set[object]:
    r = client.get("/api/sugerencias", headers=headers)
    assert r.status_code == 200, r.text
    return {s["id"] for s in r.json()}


def _token(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
        token_version=usuario.token_version,
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def usuario_temporal() -> Iterator[Callable[..., Usuario]]:
    """Throwaway accounts (role + dashboard flag), removed with their suggestions."""
    creados: list[int] = []

    def _make(role: str, dashboard: bool = False) -> Usuario:
        ahora = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@test-sugerencias.local",
                display_name=f"Prueba {role}",
                role=role,
                can_view_dashboard=dashboard,
                activo=True,
                created_at=ahora,
                updated_at=ahora,
            )
            db.add(usuario)
            db.commit()
            db.refresh(usuario)
            db.expunge(usuario)
        creados.append(usuario.id)
        return usuario

    yield _make

    with SessionLocal() as db:
        for uid in creados:
            db.execute(delete(Sugerencia).where(Sugerencia.usuario_id == uid))
            db.execute(
                text("delete from horarios.permisos_usuario where usuario_id = :u"),
                {"u": uid},
            )
            db.execute(text('delete from "Usuarios" where "Id" = :u'), {"u": uid})
        db.commit()


def test_auth_requerida():
    assert client.get("/api/sugerencias").status_code == 401
    assert client.post("/api/sugerencias", json={"texto": "x"}).status_code == 401


def test_crear_y_listar():
    creada = _crear(f"{MARK}capacitar en redes")
    assert creada["usuario_id"] == UID_TECNICO
    assert creada["estado"] == "pendiente"
    assert creada["autor"]
    assert creada["texto"] == f"{MARK}capacitar en redes"

    lista = client.get("/api/sugerencias", headers=h(UID_JEFE))
    assert lista.status_code == 200
    filas = lista.json()
    fila = next(s for s in filas if s["id"] == creada["id"])
    assert fila["texto"] == f"{MARK}capacitar en redes"
    assert fila["autor"] == creada["autor"]
    assert filas[0]["id"] == creada["id"]  # las más nuevas primero


def test_texto_vacio_o_solo_espacios():
    vacio = client.post("/api/sugerencias", json={"texto": ""}, headers=h(UID_TECNICO))
    assert vacio.status_code == 422
    espacios = client.post(
        "/api/sugerencias", json={"texto": "   "}, headers=h(UID_TECNICO)
    )
    assert espacios.status_code == 400


def test_patch_solo_jefe():
    creada = _crear(f"{MARK}revisar esto")
    r = client.patch(
        f"/api/sugerencias/{creada['id']}",
        json={"estado": "revisada"},
        headers=h(UID_TECNICO),
    )
    assert r.status_code == 403

    r = client.patch(
        f"/api/sugerencias/{creada['id']}",
        json={"estado": "revisada"},
        headers=h(UID_JEFE),
    )
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "revisada"


def test_patch_estado_invalido():
    creada = _crear(f"{MARK}estado raro")
    r = client.patch(
        f"/api/sugerencias/{creada['id']}",
        json={"estado": "aprobada"},
        headers=h(UID_JEFE),
    )
    assert r.status_code == 400


def test_patch_inexistente():
    r = client.patch(
        "/api/sugerencias/99999999",
        json={"estado": "descartada"},
        headers=h(UID_JEFE),
    )
    assert r.status_code == 404


def test_no_jefe_solo_ve_las_suyas():
    propia = _crear(f"{MARK}propia del tecnico")
    ajena = _crear(f"{MARK}del jefe", headers=h(UID_JEFE))

    ids = _ids_listados(h(UID_TECNICO))
    assert propia["id"] in ids
    assert ajena["id"] not in ids
    r = client.get("/api/sugerencias", headers=h(UID_TECNICO))
    assert all(s["usuario_id"] == UID_TECNICO for s in r.json())


def test_jefe_ve_todas():
    del_tecnico = _crear(f"{MARK}para el jefe")
    del_jefe = _crear(f"{MARK}propia del jefe", headers=h(UID_JEFE))

    ids = _ids_listados(h(UID_JEFE))
    assert {del_tecnico["id"], del_jefe["id"]} <= ids


def test_usuario_con_dashboard_ve_todas(usuario_temporal):
    con_dashboard = usuario_temporal("Tecnico", dashboard=True)
    sin_dashboard = usuario_temporal("Tecnico")
    ajena = _crear(f"{MARK}vista por dashboard")
    de_otro = _crear(f"{MARK}de otro tecnico", headers=_token(sin_dashboard))

    assert {ajena["id"], de_otro["id"]} <= _ids_listados(_token(con_dashboard))
    assert _ids_listados(_token(sin_dashboard)) == {de_otro["id"]}

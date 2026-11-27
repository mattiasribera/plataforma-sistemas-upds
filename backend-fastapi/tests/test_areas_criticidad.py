"""Area criticality (Areas.Criticidad) through the jerarquía API.

Self-contained: builds its own users and sector, deletes them at teardown.
"""

import os
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Protocol, cast
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token

DOMAIN = "test-areas-criticidad.local"
MARK = "TEST-CRIT-"
AREAS = "/api/jerarquia/areas"

Json = dict[str, object]


def _cliente() -> httpx.Client:
    # Typed as its httpx base: starlette annotates TestClient's request methods
    # with httpx._types without importing it, so they resolve as Unknown.
    return TestClient(app)


client = _cliente()


class HacerUsuario(Protocol):
    def __call__(self, role: str) -> Usuario: ...


@pytest.fixture
def make_usuario() -> Iterator[HacerUsuario]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Crit {role} {uuid4().hex[:4]}",
                role=role,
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
        _ = db.execute(
            text('delete from "Usuarios" where "Id" = any(:uids)'),
            {"uids": created or [-1]},
        )
        db.commit()


@pytest.fixture
def sector() -> Iterator[int]:
    tag = uuid4().hex[:8]
    with SessionLocal() as db:
        gp = cast(
            int,
            db.execute(
                text(
                    'insert into "GruposPadres" ("Nombre", "Codigo", "Orden") '
                    + 'values (:n, :c, 999) returning "Id"'
                ),
                {"n": f"{MARK}{tag}", "c": f"test-crit-{tag}"},
            ).scalar_one(),
        )
        db.commit()

    yield gp

    with SessionLocal() as db:
        _ = db.execute(
            text('delete from "Areas" where "GrupoPadreId" = :gp'), {"gp": gp}
        )
        _ = db.execute(text('delete from "GruposPadres" where "Id" = :gp'), {"gp": gp})
        db.commit()


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


def _obj(r: httpx.Response) -> Json:
    return cast(Json, r.json())


def _crear(jefe: Usuario, sector: int, nombre: str, **extra: object) -> Json:
    body: Json = {"nombre": f"{MARK}{nombre}", "grupo_padre_id": sector}
    body.update(extra)
    r = client.post(AREAS, json=body, headers=_auth(jefe))
    assert r.status_code == 201, r.text
    return _obj(r)


def test_area_nueva_es_media_por_defecto(
    make_usuario: HacerUsuario, sector: int
) -> None:
    jefe = make_usuario("Jefe")
    area = _crear(jefe, sector, "media")
    assert area["criticidad"] == 2
    alta = _crear(jefe, sector, "alta", criticidad=1)
    assert alta["criticidad"] == 1


def test_editar_criticidad(make_usuario: HacerUsuario, sector: int) -> None:
    jefe = make_usuario("Jefe")
    area = _crear(jefe, sector, "editar")
    url = f"{AREAS}/{area['id']}"

    r = client.put(url, json={"criticidad": 3}, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    assert _obj(r)["criticidad"] == 3

    # Other edits leave it alone
    r = client.put(url, json={"nombre": f"{MARK}renombrada"}, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    assert _obj(r)["criticidad"] == 3

    for invalida in (0, 4):
        r = client.put(url, json={"criticidad": invalida}, headers=_auth(jefe))
        assert r.status_code == 422, r.text


def test_criticidad_requiere_gestion(make_usuario: HacerUsuario, sector: int) -> None:
    jefe = make_usuario("Jefe")
    tecnico = make_usuario("Tecnico")
    area = _crear(jefe, sector, "permiso")
    r = client.put(
        f"{AREAS}/{area['id']}", json={"criticidad": 1}, headers=_auth(tecnico)
    )
    assert r.status_code == 403, r.text


def test_arbol_expone_criticidad(make_usuario: HacerUsuario, sector: int) -> None:
    jefe = make_usuario("Jefe")
    area = _crear(jefe, sector, "arbol", criticidad=1)
    r = client.get("/api/jerarquia/arbol", headers=_auth(jefe))
    assert r.status_code == 200, r.text
    areas = cast(list[Json], _obj(r)["areas"])
    (fila,) = [a for a in areas if a["id"] == area["id"]]
    assert fila["criticidad"] == 1

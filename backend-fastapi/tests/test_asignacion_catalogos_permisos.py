"""Catalogue writes follow the module of the screen that offers them.

- Configuración (carreras, materias, docentes, feriados): `catalogos` editar
  (Jefe by default; Encargado and Decano read-only);
- inline creation from the asignación form (POST docentes/materias, the new
  docente's relaciones, vinculos): `horario_academico` editar is enough;
  relaciones are shared with Configuración, so they accept either module, but
  with only `horario_academico` they can add links, never drop them;
- lab administration inside Laboratorios (ambientes): `laboratorios` editar.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token

client = TestClient(app)
API = "/api/asignacion"
DOMAIN = "test-asignacion-catperm.local"
PREFIX = "ZZCATPERM-"
FECHA = "2099-12-30"

MakeUsuario = Callable[[str], Usuario]


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prueba {role}",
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
        params = {"p": f"{PREFIX}%"}
        db.execute(text("delete from horarios.ambientes where codigo like :p"), params)
        db.execute(
            text("delete from horarios.docentes where apellidos like :p"), params
        )
        for table in ("materias", "carreras"):
            db.execute(
                text(f"delete from horarios.{table} where nombre like :p"), params
            )
        db.execute(text("delete from horarios.feriados where fecha = :f"), {"f": FECHA})
        for uid in created:
            db.execute(
                text("delete from horarios.perfiles where usuario_id = :uid"),
                {"uid": uid},
            )
            db.execute(text('delete from "Usuarios" where "Id" = :uid'), {"uid": uid})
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


def _override(usuario: Usuario, modulo: str, nivel: str) -> None:
    with SessionLocal() as db:
        db.execute(
            text(
                "insert into horarios.permisos_usuario (usuario_id, modulo, nivel)"
                " values (:u, :m, :n)"
                " on conflict (usuario_id, modulo) do update set nivel = excluded.nivel"
            ),
            {"u": usuario.id, "m": modulo, "n": nivel},
        )
        db.commit()


def _name() -> str:
    return f"{PREFIX}{uuid4().hex[:8]}"


def _crear(h: dict[str, str], path: str, body: dict) -> dict:
    r = client.post(f"{API}{path}", json=body, headers=h)
    assert r.status_code == 201, r.text
    return r.json()


def _assert_forbidden(r) -> None:
    assert r.status_code == 403, r.text
    assert r.json()["detail"]["code"] == "42501"


@pytest.mark.parametrize("role", ["Encargado", "Decano"])
def test_catalogos_ver_cannot_manage_catalogues(
    make_usuario: MakeUsuario, role: str
) -> None:
    jefe = _auth(make_usuario("Jefe"))
    h = _auth(make_usuario(role))
    carrera = _crear(jefe, "/carreras", {"nombre": _name()})
    materia = _crear(jefe, "/materias", {"nombre": _name()})
    docente = _crear(jefe, "/docentes", {"nombres": "Ana", "apellidos": _name()})
    assert (
        client.put(
            f"{API}/feriados/{FECHA}", json={"descripcion": _name()}, headers=jefe
        ).status_code
        == 200
    )

    _assert_forbidden(
        client.post(f"{API}/carreras", json={"nombre": _name()}, headers=h)
    )
    _assert_forbidden(
        client.patch(
            f"{API}/carreras/{carrera['id']}", json={"activo": False}, headers=h
        )
    )
    _assert_forbidden(client.delete(f"{API}/carreras/{carrera['id']}", headers=h))
    _assert_forbidden(
        client.patch(f"{API}/materias/{materia['id']}", json={"sigla": "X"}, headers=h)
    )
    _assert_forbidden(client.delete(f"{API}/materias/{materia['id']}", headers=h))
    _assert_forbidden(
        client.patch(f"{API}/docentes/{docente['id']}", json={"carnet": "1"}, headers=h)
    )
    _assert_forbidden(client.delete(f"{API}/docentes/{docente['id']}", headers=h))
    _assert_forbidden(
        client.put(f"{API}/feriados/{FECHA}", json={"descripcion": _name()}, headers=h)
    )
    _assert_forbidden(client.delete(f"{API}/feriados/{FECHA}", headers=h))


@pytest.mark.parametrize("role", ["Encargado", "Decano"])
def test_horario_academico_still_creates_inline(
    make_usuario: MakeUsuario, role: str
) -> None:
    jefe = _auth(make_usuario("Jefe"))
    h = _auth(make_usuario(role))
    carrera = _crear(jefe, "/carreras", {"nombre": _name()})

    # Asignación form: new materia, new docente + its facultades, then vinculos.
    materia = _crear(h, "/materias", {"nombre": _name(), "sigla": "ZZ"})
    docente = _crear(
        h,
        "/docentes",
        {"nombres": "Ana", "apellidos": _name(), "carnet": None, "activo": True},
    )
    r = client.put(
        f"{API}/docentes/{docente['id']}/relaciones",
        json={"carreras": [carrera["id"]], "materias": []},
        headers=h,
    )
    assert r.status_code == 200, r.text
    r = client.post(
        f"{API}/docentes/{docente['id']}/vinculos",
        json={"carreras": [], "materias": [materia["id"]]},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["docente_materias"] == [{"materia_id": materia["id"]}]

    # Dropping links is catalogue management, not inline creation.
    _assert_forbidden(
        client.put(
            f"{API}/docentes/{docente['id']}/relaciones",
            json={"carreras": [], "materias": []},
            headers=h,
        )
    )


def test_jefe_manages_every_catalogue(make_usuario: MakeUsuario) -> None:
    h = _auth(make_usuario("Jefe"))
    carrera = _crear(h, "/carreras", {"nombre": _name()})
    r = client.patch(
        f"{API}/carreras/{carrera['id']}", json={"activo": False}, headers=h
    )
    assert r.status_code == 200, r.text
    assert (
        client.delete(f"{API}/carreras/{carrera['id']}", headers=h).status_code == 204
    )
    docente = _crear(h, "/docentes", {"nombres": "Ana", "apellidos": _name()})
    r = client.put(
        f"{API}/docentes/{docente['id']}/relaciones",
        json={"carreras": [], "materias": []},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert (
        client.delete(f"{API}/docentes/{docente['id']}", headers=h).status_code == 204
    )
    ambiente = _crear(h, "/ambientes", {"codigo": _name()})
    assert (
        client.delete(f"{API}/ambientes/{ambiente['id']}", headers=h).status_code == 204
    )
    r = client.put(f"{API}/feriados/{FECHA}", json={"descripcion": _name()}, headers=h)
    assert r.status_code == 200, r.text
    assert client.delete(f"{API}/feriados/{FECHA}", headers=h).status_code == 204


def test_override_catalogos_editar_allows_management(make_usuario: MakeUsuario) -> None:
    encargado = make_usuario("Encargado")
    _override(encargado, "catalogos", "editar")
    h = _auth(encargado)
    carrera = _crear(h, "/carreras", {"nombre": _name()})
    r = client.patch(
        f"{API}/carreras/{carrera['id']}", json={"activo": False}, headers=h
    )
    assert r.status_code == 200, r.text
    r = client.put(f"{API}/feriados/{FECHA}", json={"descripcion": _name()}, headers=h)
    assert r.status_code == 200, r.text
    assert client.delete(f"{API}/feriados/{FECHA}", headers=h).status_code == 204
    assert (
        client.delete(f"{API}/carreras/{carrera['id']}", headers=h).status_code == 204
    )


def test_override_catalogos_editar_without_horario_creates_docentes(
    make_usuario: MakeUsuario,
) -> None:
    auxiliar = make_usuario("Auxiliar")  # horario_academico ver
    _override(auxiliar, "catalogos", "editar")
    h = _auth(auxiliar)
    docente = _crear(h, "/docentes", {"nombres": "Ana", "apellidos": _name()})
    r = client.put(
        f"{API}/docentes/{docente['id']}/relaciones",
        json={"carreras": [], "materias": []},
        headers=h,
    )
    assert r.status_code == 200, r.text
    # vinculos only exist in the asignación form (horario_academico).
    _assert_forbidden(
        client.post(
            f"{API}/docentes/{docente['id']}/vinculos",
            json={"carreras": [], "materias": []},
            headers=h,
        )
    )


def test_ambientes_follow_laboratorios(make_usuario: MakeUsuario) -> None:
    # Decano: horario_academico editar but laboratorios ver.
    decano = _auth(make_usuario("Decano"))
    _assert_forbidden(
        client.post(f"{API}/ambientes", json={"codigo": _name()}, headers=decano)
    )

    encargado = make_usuario("Encargado")
    ambiente = _crear(_auth(encargado), "/ambientes", {"codigo": _name()})
    _assert_forbidden(
        client.patch(
            f"{API}/ambientes/{ambiente['id']}", json={"orden": 3}, headers=decano
        )
    )
    _assert_forbidden(
        client.delete(f"{API}/ambientes/{ambiente['id']}", headers=decano)
    )

    _override(encargado, "laboratorios", "ver")
    h = _auth(encargado)
    _assert_forbidden(
        client.patch(f"{API}/ambientes/{ambiente['id']}", json={"orden": 3}, headers=h)
    )
    _assert_forbidden(client.delete(f"{API}/ambientes/{ambiente['id']}", headers=h))

"""S3 (migration 0046, upstream script 48): software catalogue fields and seed.

- `horarios.software` gains tipo (programa | iso), categoria (<= 40),
  version (<= 40) and notas (<= 300); existing forms keep working (defaults);
- licencia accepts ours (gratuita, mixta, paga) plus upstream's (educativa,
  suscripcion, comercial, sin_licencia, por_verificar); default 'gratuita';
- the real catalogue (81 programs, 44 ISOs) and lab installs are seeded, and
  re-running the seed changes nothing.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import LiteralString, cast
from uuid import uuid4

import httpx
import psycopg
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal, engine
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
API = "/api/asignacion"
DOMAIN = "test-asignacion-sw-catalogo.local"
PREFIX = "ZZSWCAT-"
SQL_DIR = (
    Path(__file__).resolve().parent.parent
    / "alembic"
    / "sql"
    / "0046_sync_upstream_oct13"
)

Json = dict[str, object]
MakeUsuario = Callable[[str], Usuario]

LICENCIAS = (
    "gratuita",
    "mixta",
    "paga",
    "educativa",
    "suscripcion",
    "comercial",
    "sin_licencia",
    "por_verificar",
)


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


def _valor(sql: str, **params: object) -> object:
    with SessionLocal() as db:
        return cast(object, db.execute(text(sql), params).scalar_one())


@pytest.fixture
def jefe() -> Iterator[Usuario]:
    now = datetime.now(UTC)
    with SessionLocal() as db:
        usuario = Usuario(
            email=f"{uuid4().hex[:10]}@{DOMAIN}",
            display_name="Prueba Jefe",
            role="Jefe",
            activo=True,
            created_at=now,
            updated_at=now,
        )
        db.add(usuario)
        db.commit()
        db.refresh(usuario)
        db.expunge(usuario)
    yield usuario
    with SessionLocal() as db:
        for sql in (
            "delete from horarios.software where nombre like :p",
            "delete from horarios.perfiles where usuario_id = :u",
            'delete from "Usuarios" where "Id" = :u',
        ):
            _ = db.execute(text(sql), {"p": f"{PREFIX}%", "u": usuario.id})
        db.commit()


def _crear(usuario: Usuario, nombre: str, **campos: object) -> httpx.Response:
    body: Json = {"nombre": f"{PREFIX}{nombre}", **campos}
    return client.post(f"{API}/software", json=body, headers=_auth(usuario))


def test_new_fields_are_saved_and_listed(jefe: Usuario) -> None:
    r = _crear(
        jefe,
        "Ubuntu",
        tipo="iso",
        categoria="Linux",
        version="24.04",
        notas="Imagen para la VM de redes",
        licencia="gratuita",
    )
    assert r.status_code == 201, r.text
    sw = cast(Json, r.json())
    assert (sw["tipo"], sw["categoria"], sw["version"], sw["notas"]) == (
        "iso",
        "Linux",
        "24.04",
        "Imagen para la VM de redes",
    )
    r = client.get(f"{API}/software", headers=_auth(jefe))
    fila = next(s for s in cast(list[Json], r.json()) if s["id"] == sw["id"])
    assert fila["tipo"] == "iso" and fila["categoria"] == "Linux"


def test_old_form_body_still_works_with_defaults(jefe: Usuario) -> None:
    r = _crear(jefe, "Paint", licencia="mixta", uso="Dibujo")
    assert r.status_code == 201, r.text
    sw = cast(Json, r.json())
    assert sw["tipo"] == "programa"
    assert sw["categoria"] is None and sw["version"] is None and sw["notas"] is None


@pytest.mark.parametrize("licencia", LICENCIAS)
def test_every_licencia_is_accepted(jefe: Usuario, licencia: str) -> None:
    r = _crear(jefe, f"Lic-{licencia}", licencia=licencia)
    assert r.status_code == 201, r.text


@pytest.mark.parametrize(
    "campos",
    [
        {"tipo": "juego"},
        {"categoria": "x" * 41},
        {"version": "x" * 41},
        {"notas": "x" * 301},
        {"licencia": "pirata"},
    ],
)
def test_invalid_values_are_422(jefe: Usuario, campos: Json) -> None:
    assert _crear(jefe, "Malo", **campos).status_code == 422


def test_seed_loaded_the_real_catalogue() -> None:
    assert (
        _valor(
            "select count(*) from horarios.software where tipo = 'iso' and categoria is not null"
        )
        == 44
    )
    assert (
        _valor(
            "select count(*) from horarios.software where tipo = 'programa' and categoria is not null"
        )
        == 81
    )
    assert (
        _valor(
            """
            select licencia || '/' || categoria from horarios.software
             where lower(nombre) = 'cisco packet tracer'
            """
        )
        == "gratuita/Redes"
    )
    instalado = _valor(
        """
        select count(*) from horarios.ambiente_software x
          join horarios.ambientes a on a.id = x.ambiente_id
          join horarios.software s on s.id = x.software_id
         where a.codigo = 'LAB-01' and s.nombre = 'Adobe Acrobat Reader'
        """
    )
    assert instalado == 1


def _run_sql_files(*names: str) -> None:
    """Run the files in one transaction (the seed data lives in temp tables)."""
    sql = "\n".join((SQL_DIR / n).read_text(encoding="utf-8") for n in names)
    raw = engine.raw_connection()
    try:
        conn = cast(psycopg.Connection[tuple[object, ...]], raw.driver_connection)
        with conn.cursor() as cur:
            _ = cur.execute(cast(LiteralString, sql))
        conn.commit()
    finally:
        raw.close()


def test_seed_is_idempotent() -> None:
    antes = (
        _valor("select count(*) from horarios.software"),
        _valor("select count(*) from horarios.ambiente_software"),
    )
    _run_sql_files("s3_software_seed_data.sql", "s3_software_seed.sql")
    despues = (
        _valor("select count(*) from horarios.software"),
        _valor("select count(*) from horarios.ambiente_software"),
    )
    assert despues == antes

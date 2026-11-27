"""S1 (migration 0046, upstream script 42): reubicaciones shown as ceded labs.

- `horarios.fn_cedidos_por_reubicacion(p_desde)` returns, per relocated class
  day, who leaves, where to, and what occupies the lab in that slot;
- `GET /api/asignacion/cedidos-por-reubicacion?desde=` serves it (fn_puede_ver);
- `GET /api/asignacion/asignaciones` embeds each horario's reubicaciones, so
  the list shows where a class goes on which dates.
"""

import os
from collections.abc import Iterator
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
API = "/api/asignacion"
DOMAIN = "test-asignacion-cedidos.local"
PREFIX = "ZZCED-"
# A far-future Monday so seeded/dev data never overlaps.
LUNES = "2034-03-06"
FIN = "2034-03-31"

Json = dict[str, object]


def _name() -> str:
    return f"{PREFIX}{uuid4().hex[:8]}"


_LIMPIEZA = (
    "delete from horarios.reservas where titulo like :p",
    """delete from horarios.asignaciones where docente_id in
         (select id from horarios.docentes where apellidos like :p)""",
    "delete from horarios.docentes where apellidos like :p",
    "delete from horarios.materias where nombre like :p",
    "delete from horarios.carreras where nombre like :p",
    "delete from horarios.ambientes where codigo like :p",
)


def _limpiar() -> None:
    with SessionLocal() as db:
        for sql in _LIMPIEZA:
            _ = db.execute(text(sql), {"p": f"{PREFIX}%"})
        db.commit()


def _insertar(sql: str, **params: object) -> int:
    with SessionLocal() as db:
        nuevo = cast(int, db.execute(text(sql), params).scalar_one())
        db.commit()
    return nuevo


@pytest.fixture
def escenario() -> Iterator[dict[str, object]]:
    """A Jefe, a class in lab A on Mondays 07:00-09:00 and a second lab B."""
    now = datetime.now(UTC)
    with SessionLocal() as db:
        jefe = Usuario(
            email=f"{uuid4().hex[:10]}@{DOMAIN}",
            display_name="Prueba Jefe",
            role="Jefe",
            activo=True,
            created_at=now,
            updated_at=now,
        )
        db.add(jefe)
        db.commit()
        db.refresh(jefe)
        db.expunge(jefe)
    token = crear_token(
        jefe.id, jefe.display_name, jefe.role, jefe.email, os.environ["JWT_SECRET"]
    )
    h = {"Authorization": f"Bearer {token}"}
    lab = "insert into horarios.ambientes (codigo, nombre, tipo) values (:c, 'Lab', 'laboratorio') returning id"
    ids = {
        "carrera": _insertar(
            "insert into horarios.carreras (nombre) values (:n) returning id", n=_name()
        ),
        "materia": _insertar(
            "insert into horarios.materias (nombre) values (:n) returning id", n=_name()
        ),
        "docente": _insertar(
            "insert into horarios.docentes (nombres, apellidos) values ('Ana', :a) returning id",
            a=_name(),
        ),
        "lab_a": _insertar(lab, c=_name()),
        "lab_b": _insertar(lab, c=_name()),
        "sistema": _insertar(
            "select id from horarios.sistemas_academicos where codigo = 'SEMESTRAL'"
        ),
    }
    r = client.post(
        f"{API}/asignaciones",
        json={
            "sistema_id": ids["sistema"],
            "docente_id": ids["docente"],
            "materia_id": ids["materia"],
            "carrera_id": ids["carrera"],
            "grupo": "A",
            "fecha_inicio": LUNES,
            "fecha_fin": FIN,
            "observacion": None,
            "fechas": [],
            "horarios": [
                {
                    "dia_semana": 1,
                    "hora_inicio": "07:00",
                    "hora_fin": "09:00",
                    "ambiente_id": ids["lab_a"],
                }
            ],
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    asignacion = cast(Json, r.json())
    horario = cast(list[Json], asignacion["horarios"])[0]
    yield {**ids, "h": h, "asignacion": asignacion["id"], "horario": horario["id"]}
    _limpiar()
    with SessionLocal() as db:
        for sql in (
            "delete from horarios.perfiles where usuario_id = :u",
            'delete from "Usuarios" where "Id" = :u',
        ):
            _ = db.execute(text(sql), {"u": jefe.id})
        db.commit()


def _reubicar_y_reservar(e: dict[str, object]) -> tuple[int, str]:
    h = cast(dict[str, str], e["h"])
    r = client.post(
        f"{API}/reubicaciones",
        json={
            "asignacion_horario_id": e["horario"],
            "fecha": LUNES,
            "ambiente_destino_id": e["lab_b"],
            "motivo": "Defensa de grado",
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    reubicacion = cast(int, cast(Json, r.json())["id"])
    titulo = _name()
    r = client.post(
        f"{API}/reservas",
        json={
            "tipo_id": 1,
            "titulo": titulo,
            "categoria": "taller",
            "horarios": [
                {
                    "ambiente_id": e["lab_a"],
                    "fecha": LUNES,
                    "hora_inicio": "07:00",
                    "hora_fin": "09:00",
                }
            ],
            "reubicaciones": [],
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    return reubicacion, titulo


def test_cedidos_lists_who_leaves_where_and_who_comes(
    escenario: dict[str, object],
) -> None:
    reubicacion, titulo = _reubicar_y_reservar(escenario)
    h = cast(dict[str, str], escenario["h"])
    r = client.get(f"{API}/cedidos-por-reubicacion?desde={LUNES}", headers=h)
    assert r.status_code == 200, r.text
    fila = next(
        f for f in cast(list[Json], r.json()) if f["reubicacion_id"] == reubicacion
    )
    with SessionLocal() as db:
        destino = cast(
            str,
            db.execute(
                text("select codigo from horarios.ambientes where id = :id"),
                {"id": escenario["lab_b"]},
            ).scalar_one(),
        )
    assert fila["fecha"] == LUNES
    assert fila["ambiente_id"] == escenario["lab_a"]
    assert fila["asignacion_id"] == escenario["asignacion"]
    assert fila["destino"] == destino
    assert fila["motivo"] == "Defensa de grado"
    assert str(fila["docente"]).endswith("Ana") and str(fila["docente"]).startswith(
        PREFIX
    )
    assert fila["viene_titulo"] == titulo
    assert (fila["hora_inicio"], fila["hora_fin"]) == ("07:00:00", "09:00:00")


def test_cedidos_filters_by_date_and_needs_a_session(
    escenario: dict[str, object],
) -> None:
    reubicacion, _ = _reubicar_y_reservar(escenario)
    h = cast(dict[str, str], escenario["h"])
    r = client.get(f"{API}/cedidos-por-reubicacion?desde={FIN}", headers=h)
    assert reubicacion not in [f["reubicacion_id"] for f in cast(list[Json], r.json())]
    r = client.get(f"{API}/cedidos-por-reubicacion?hasta=2034-03-05", headers=h)
    assert reubicacion not in [f["reubicacion_id"] for f in cast(list[Json], r.json())]
    r = client.get(
        f"{API}/cedidos-por-reubicacion?desde={LUNES}&hasta={LUNES}", headers=h
    )
    assert reubicacion in [f["reubicacion_id"] for f in cast(list[Json], r.json())]
    assert client.get(f"{API}/cedidos-por-reubicacion").status_code == 401


def test_asignaciones_embed_the_reubicaciones_of_each_horario(
    escenario: dict[str, object],
) -> None:
    _ = _reubicar_y_reservar(escenario)
    h = cast(dict[str, str], escenario["h"])
    lista = cast(list[Json], client.get(f"{API}/asignaciones", headers=h).json())
    asignacion = next(a for a in lista if a["id"] == escenario["asignacion"])
    horario = cast(list[Json], asignacion["horarios"])[0]
    assert horario["reubicaciones"] == [
        {
            "fecha": LUNES,
            "ambiente_destino_id": escenario["lab_b"],
            "aula_destino": None,
            "motivo": "Defensa de grado",
        }
    ]

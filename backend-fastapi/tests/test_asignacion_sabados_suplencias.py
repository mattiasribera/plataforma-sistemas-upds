"""The Saturday planner marks approved suplencias (feature limpieza-ia-tu-sabados, L3).

`GET /api/asignacion/sabados` lists, for each turno of each Saturday, the
approved suplencias of that date and turno as `{titular, suplente}` (perfil id
and name). Pending, rejected and cancelled covers are not listed. Everything
created here is deleted at teardown.
"""

import os
from collections.abc import Callable, Iterator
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
DOMAIN = "test-asignacion-sab-sup.local"
PREFIX = "ZZSABSUP-"
# Far-future month, so real plans are never touched.
ANIO, MES = 2035, 4
SABADO, OTRO_SABADO = "2035-04-07", "2035-04-14"
Json = dict[str, object]
HacerUsuario = Callable[[str], Usuario]


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id, usuario.display_name, usuario.role, usuario.email, os.environ["JWT_SECRET"]
    )
    return {"Authorization": f"Bearer {token}"}


def _obj(r: httpx.Response) -> Json:
    assert r.status_code in (200, 201), r.text
    return cast(Json, r.json())


def _perfil_id(usuario: Usuario) -> str:
    return cast(str, _obj(client.get(f"{API}/me", headers=_auth(usuario)))["perfil_id"])


def _turnos(usuario: Usuario, fecha: str) -> dict[str, Json]:
    mes = _obj(client.get(f"{API}/sabados", params={"mes": MES, "anio": ANIO}, headers=_auth(usuario)))
    dia = next(s for s in cast(list[Json], mes["sabados"]) if s["fecha"] == fecha)
    return {cast(str, t["turno"]): t for t in cast(list[Json], dia["turnos"])}


@pytest.fixture
def make_usuario() -> Iterator[HacerUsuario]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"{PREFIX}{role} {uuid4().hex[:4]}",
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
        params = {"uids": created or [-1], "f": [SABADO, OTRO_SABADO]}
        perfiles = "select id from horarios.perfiles where usuario_id = any(:uids)"
        _ = db.execute(
            text(
                f"delete from horarios.suplencias where titular_id in ({perfiles})"
                + f" or suplente_id in ({perfiles})"
            ),
            params,
        )
        _ = db.execute(
            text("delete from horarios.sabados where fecha = any(cast(:f as date[]))"), params
        )
        _ = db.execute(text(f"delete from horarios.avisos where destinatario_id in ({perfiles})"), params)
        _ = db.execute(text("delete from horarios.perfiles where usuario_id = any(:uids)"), params)
        _ = db.execute(text('delete from "Usuarios" where "Id" = any(:uids)'), params)
        db.commit()


def test_approved_suplencias_are_marked_on_their_saturday_turno(make_usuario: HacerUsuario) -> None:
    titular, otro, suplente = (make_usuario("Auxiliar") for _ in range(3))
    enc = make_usuario("Encargado")
    pt, po, ps = (_perfil_id(u) for u in (titular, otro, suplente))
    plan: Json = {"turnos": [{"turno": "T", "auxiliares": [pt]}, {"turno": "M", "auxiliares": [po]}]}
    dia = _obj(client.put(f"{API}/sabados/{SABADO}", json=plan, headers=_auth(enc)))
    assert all(t["suplencias"] == [] for t in cast(list[Json], dia["turnos"]))

    def cubrir(titular_id: str, turno: str) -> Json:
        datos: Json = {
            "fecha": SABADO, "turno": turno, "suplente_id": ps, "titular_id": titular_id, "motivo": "Viaje"
        }
        return _obj(client.post(f"{API}/suplencias", json=datos, headers=_auth(enc)))

    assert cubrir(pt, "T")["estado"] == "aprobada"
    cancelada = cubrir(po, "M")
    _ = _obj(client.post(f"{API}/suplencias/{cancelada['id']}/cancelar", headers=_auth(enc)))

    turnos = _turnos(titular, SABADO)
    titular_nombre = cast(list[Json], turnos["T"]["auxiliares"])[0]["nombre_completo"]
    assert turnos["T"]["suplencias"] == [
        {
            "titular": {"id": pt, "nombre_completo": titular_nombre},
            "suplente": {"id": ps, "nombre_completo": suplente.display_name},
        }
    ]
    # A cancelled (like a pending or rejected) cover is not listed.
    assert turnos["M"]["suplencias"] == []
    assert turnos["MD"]["suplencias"] == []
    assert all(t["suplencias"] == [] for t in _turnos(titular, OTRO_SABADO).values())

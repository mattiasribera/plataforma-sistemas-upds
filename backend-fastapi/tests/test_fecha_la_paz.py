"""Undated Soporte tickets default to the La Paz day (feature soporte-fecha-la-paz).

The clock is frozen at 2026-03-10 01:00 UTC = 2026-03-09 21:00 La Paz: the UTC
date is already "tomorrow" while La Paz is still on the 9th.
Self-contained: builds its own Usuario and deletes everything at teardown.
"""

import os
from collections.abc import Iterator
from datetime import UTC, date, datetime, tzinfo
from typing import cast, override
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.routers import atenciones as atenciones_router
from app.services import csv_import
from app.services.horarios import LA_PAZ
from app.services.tokens import crear_token

MARK = "TEST-FLP-"
DOMAIN = "test-fecha-la-paz.local"
AHORA = datetime(2026, 3, 10, 1, 0, tzinfo=UTC)
DIA_LA_PAZ = date(2026, 3, 9)


class _RelojFijo(datetime):
    @override
    @classmethod
    def now(cls, tz: tzinfo | None = None) -> "_RelojFijo":
        fijo = AHORA if tz is None else AHORA.astimezone(tz)
        return cls.fromtimestamp(fijo.timestamp(), fijo.tzinfo)


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()


@pytest.fixture
def tecnico() -> Iterator[Usuario]:
    now = datetime.now(UTC)
    with SessionLocal() as db:
        usuario = Usuario(
            email=f"{uuid4().hex[:10]}@{DOMAIN}",
            display_name=f"FLP {uuid4().hex[:4]}",
            role="Tecnico",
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
        params = {"uid": usuario.id, "mark": f"{MARK}%"}
        _ = db.execute(
            text(
                'delete from "Atenciones" where "UsuarioId" = :uid '
                + 'or "Descripcion" like :mark'
            ),
            params,
        )
        _ = db.execute(
            text('delete from "AuditoriaCambios" where "UsuarioId" = :uid'), params
        )
        _ = db.execute(
            text("delete from horarios.perfiles where usuario_id = :uid"), params
        )
        _ = db.execute(text('delete from "Usuarios" where "Id" = :uid'), params)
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


def test_batch_sin_fecha_usa_el_dia_de_la_paz(
    tecnico: Usuario, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(atenciones_router, "datetime", _RelojFijo)
    item = {
        "area_solicitante": "Administrativos",
        "medio_solicitud": "Interno",
        "usuario_solicitante": "ADM",
        "categoria": "Hardware",
        "descripcion": f"{MARK}noche",
        "solucion": "Reinicio",
    }
    r = client.post(
        "/api/atenciones/batch", json={"atenciones": [item]}, headers=_auth(tecnico)
    )
    assert r.status_code == 200, r.text
    with SessionLocal() as db:
        fila = (
            db.execute(
                text(
                    'select "FechaRegistro", "ResueltaEn" from "Atenciones" '
                    + 'where "Descripcion" = :d'
                ),
                {"d": f"{MARK}noche"},
            )
            .mappings()
            .one()
        )
    resuelta_en = cast(object, fila["ResueltaEn"])
    assert isinstance(resuelta_en, datetime)
    assert fila["FechaRegistro"] == DIA_LA_PAZ
    assert resuelta_en.astimezone(LA_PAZ).date() == fila["FechaRegistro"]


def test_csv_sin_fecha_usa_el_dia_de_la_paz(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(csv_import, "datetime", _RelojFijo)
    contenido = "\n".join(
        [
            "id;fecha;area;solicitante;medio;categoria;descripcion;solucion",
            f"1;mala;Biblioteca;ADM;Interno;Otros;{MARK}csv;Fix",
        ]
    ).encode("latin-1")
    filas, _ = csv_import.parse_csv(contenido)
    assert [f.fecha for f in filas] == [DIA_LA_PAZ]

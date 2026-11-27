"""Aging traffic light of pending Soporte tickets (feature semaforo-pendientes).

Pure rules with a fixed clock, plus the inbox endpoint with backdated `CreatedAt`.
Self-contained: users and tickets created here are deleted at teardown.
"""

import os
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Protocol, cast
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.semaforo_pendientes import edad_minutos, semaforo
from app.services.tokens import crear_token


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
DOMAIN = "test-semaforo-pend.local"
MARK = "TEST-SEMAF-"
PENDIENTES = "/api/atenciones/pendientes"
AHORA = datetime(2026, 10, 14, 15, 0, tzinfo=UTC)

Json = dict[str, object]


# --- Pure rules -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("prioridad", "minutos", "esperado"),
    [
        # Alta: verde < 2 h, amarillo 2..4 h inclusive, rojo > 4 h
        (1, 0, "verde"),
        (1, 119, "verde"),
        (1, 120, "amarillo"),
        (1, 240, "amarillo"),
        (1, 241, "rojo"),
        # Media: 24 h / 48 h
        (2, 24 * 60 - 1, "verde"),
        (2, 24 * 60, "amarillo"),
        (2, 48 * 60, "amarillo"),
        (2, 48 * 60 + 1, "rojo"),
        # Baja: 72 h / 120 h
        (3, 72 * 60 - 1, "verde"),
        (3, 72 * 60, "amarillo"),
        (3, 120 * 60, "amarillo"),
        (3, 120 * 60 + 1, "rojo"),
        # No priority behaves as Media
        (None, 24 * 60 - 1, "verde"),
        (None, 48 * 60 + 1, "rojo"),
    ],
)
def test_umbrales_por_prioridad(
    prioridad: int | None, minutos: int, esperado: str
) -> None:
    assert semaforo(prioridad, minutos) == esperado


def test_edad_en_minutos_enteros_y_nunca_negativa() -> None:
    assert edad_minutos(AHORA - timedelta(hours=2, seconds=59), AHORA) == 120
    assert edad_minutos(AHORA, AHORA) == 0
    assert edad_minutos(AHORA + timedelta(minutes=5), AHORA) == 0


# --- Endpoint -----------------------------------------------------------------------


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
                display_name=f"Semaf {role} {uuid4().hex[:4]}",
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
        params = {"uids": created or [-1], "mark": f"{MARK}%"}
        _ = db.execute(
            text(
                'delete from "Atenciones" where "UsuarioId" = any(:uids) '
                + 'or "AsignadoAId" = any(:uids) or "Descripcion" like :mark'
            ),
            params,
        )
        _ = db.execute(
            text("delete from horarios.perfiles where usuario_id = any(:uids)"), params
        )
        _ = db.execute(text('delete from "Usuarios" where "Id" = any(:uids)'), params)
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


def _pendiente(usuario: Usuario, nombre: str, prioridad: int, horas: float) -> None:
    """Creates a pending ticket and backdates its `CreatedAt` by `horas`."""
    r = client.post(
        "/api/atenciones/batch",
        json={
            "atenciones": [
                {
                    "area_solicitante": "Administrativos",
                    "medio_solicitud": "Interno",
                    "usuario_solicitante": "ADM",
                    "categoria": "Hardware",
                    "descripcion": f"{MARK}{nombre}",
                    "estado": "pendiente",
                    "prioridad": prioridad,
                }
            ]
        },
        headers=_auth(usuario),
    )
    assert r.status_code == 200, r.text
    with SessionLocal() as db:
        _ = db.execute(
            text(
                'update "Atenciones" set "CreatedAt" = now() - make_interval(secs => :s) '
                + 'where "Descripcion" = :d'
            ),
            {"s": horas * 3600, "d": f"{MARK}{nombre}"},
        )
        db.commit()


def _lista(r: httpx.Response) -> list[Json]:
    assert r.status_code == 200, r.text
    return [
        x for x in cast(list[Json], r.json()) if str(x["descripcion"]).startswith(MARK)
    ]


def _nombres(filas: list[Json]) -> list[str]:
    return [str(x["descripcion"]).removeprefix(MARK) for x in filas]


def test_bandeja_expone_edad_y_semaforo(make_usuario: HacerUsuario) -> None:
    tec = make_usuario("Tecnico")
    _pendiente(tec, "alta-5h", 1, 5)
    _pendiente(tec, "media-30h", 2, 30)
    _pendiente(tec, "baja-1h", 3, 1)

    filas = {
        str(x["descripcion"]): x
        for x in _lista(client.get(PENDIENTES, headers=_auth(tec)))
    }
    alta = filas[f"{MARK}alta-5h"]
    assert alta["semaforo"] == "rojo"
    assert 299 <= cast(int, alta["edad_minutos"]) <= 301
    assert filas[f"{MARK}media-30h"]["semaforo"] == "amarillo"
    assert filas[f"{MARK}baja-1h"]["semaforo"] == "verde"


def test_orden_semaforo_y_filtro(make_usuario: HacerUsuario) -> None:
    tec = make_usuario("Tecnico")
    _pendiente(tec, "baja-1h", 3, 1)  # verde
    _pendiente(tec, "media-30h", 2, 30)  # amarillo
    _pendiente(tec, "alta-5h", 1, 5)  # rojo, younger
    _pendiente(tec, "media-60h", 2, 60)  # rojo, older
    _pendiente(tec, "alta-1h", 1, 1)  # verde, younger than baja-1h? same age bucket

    # Default order is unchanged: priority, then date, then id
    default = _nombres(_lista(client.get(PENDIENTES, headers=_auth(tec))))
    assert default[:2] == ["alta-5h", "alta-1h"]

    orden = _nombres(
        _lista(client.get(f"{PENDIENTES}?orden=semaforo", headers=_auth(tec)))
    )
    assert orden == ["media-60h", "alta-5h", "media-30h", "baja-1h", "alta-1h"]

    rojas = _nombres(
        _lista(
            client.get(f"{PENDIENTES}?orden=semaforo&semaforo=rojo", headers=_auth(tec))
        )
    )
    assert rojas == ["media-60h", "alta-5h"]

    assert (
        client.get(f"{PENDIENTES}?semaforo=morado", headers=_auth(tec)).status_code
        == 422
    )
    assert client.get(f"{PENDIENTES}?orden=otro", headers=_auth(tec)).status_code == 422

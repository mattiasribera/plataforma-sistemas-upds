"""Paged Soporte list (`GET /api/atenciones/pagina`, feature ui-brechas T8).

Self-contained like test_soporte_pendientes: every test builds its own users and
rows (dated in 2003 so they never mix with real data) and the fixture deletes them.
`GET /api/atenciones` (plain list, `limit`/`offset`) is left unchanged.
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


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
DOMAIN = "test-atenciones-pagina.local"
MARK = "TEST-PAG-"
PAGINA = "/api/atenciones/pagina"

Json = dict[str, object]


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
                display_name=f"Pag {role} {uuid4().hex[:4]}",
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
                + 'or "Descripcion" like :mark'
            ),
            params,
        )
        _ = db.execute(
            text('delete from "AuditoriaCambios" where "UsuarioId" = any(:uids)'),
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


def _item(descripcion: str, fecha: str, categoria: str = "Hardware") -> Json:
    return {
        "area_solicitante": "Administrativos",
        "medio_solicitud": "Interno",
        "usuario_solicitante": "ADM",
        "categoria": categoria,
        "descripcion": f"{MARK}{descripcion}",
        "solucion": "Reinicio",
        "fecha_registro": fecha,
    }


def _crear(usuario: Usuario, items: list[Json]) -> None:
    r = client.post(
        "/api/atenciones/batch", json={"atenciones": items}, headers=_auth(usuario)
    )
    assert r.status_code == 200, r.text


def _pagina(usuario: Usuario, **params: object) -> Json:
    r = client.get(PAGINA, params=params, headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return cast(Json, r.json())


def _descripciones(cuerpo: Json) -> list[str]:
    items = cast(list[Json], cuerpo["items"])
    return [str(i["descripcion"]).removeprefix(MARK) for i in items]


def test_pagina_con_total_y_orden(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    _crear(
        tecnico,
        [_item(f"p{i}", f"2003-05-{10 + i:02d}") for i in range(5)],
    )

    primera = _pagina(tecnico, pagina=1, por_pagina=2)
    assert primera["total"] == 5
    assert primera["pagina"] == 1
    assert primera["por_pagina"] == 2
    # Newest first, like GET /api/atenciones
    assert _descripciones(primera) == ["p4", "p3"]
    tercera = _pagina(tecnico, pagina=3, por_pagina=2)
    assert _descripciones(tercera) == ["p0"]
    assert tercera["total"] == 5


def test_filtros_texto_categoria_mes(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    _crear(
        tecnico,
        [
            _item("impresora sala 1", "2003-05-02", "Impresión"),
            _item("PC lenta", "2003-05-03"),
            _item("impresora 100% atascada", "2003-06-01", "Impresión"),
        ],
    )

    por_texto = _pagina(tecnico, q="IMPRESORA")
    assert sorted(_descripciones(por_texto)) == [
        "impresora 100% atascada",
        "impresora sala 1",
    ]
    assert por_texto["total"] == 2
    # LIKE wildcards in the search are literal
    assert _descripciones(_pagina(tecnico, q="100%")) == ["impresora 100% atascada"]
    assert _pagina(tecnico, q="sala_1")["total"] == 0

    assert _descripciones(_pagina(tecnico, categoria="Hardware")) == ["PC lenta"]
    mayo = _pagina(tecnico, mes="2003-05")
    assert sorted(_descripciones(mayo)) == ["PC lenta", "impresora sala 1"]
    combinado = _pagina(tecnico, mes="2003-05", categoria="Impresión", q="sala")
    assert _descripciones(combinado) == ["impresora sala 1"]


def test_meses_del_alcance_sin_otros_filtros(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    _crear(
        tecnico,
        [_item("m1", "2003-05-02"), _item("m2", "2003-07-09")],
    )
    cuerpo = _pagina(tecnico, categoria="Software")
    assert cuerpo["total"] == 0
    # The month filter keeps offering every month the user has rows in
    assert cuerpo["meses"] == ["2003-07", "2003-05"]


def test_alcance_tecnico_y_jefe(make_usuario: HacerUsuario) -> None:
    a = make_usuario("Tecnico")
    b = make_usuario("Tecnico")
    jefe = make_usuario("Jefe")
    _crear(a, [_item("de-a", "2003-05-02")])
    _crear(b, [_item("de-b", "2003-05-03")])

    # A technician only sees their own rows, even when asking for someone else's
    assert _descripciones(_pagina(a, q=MARK)) == ["de-a"]
    assert _descripciones(_pagina(a, q=MARK, usuario_id=b.id)) == ["de-a"]
    # The Jefe sees everyone's and may narrow to one technician
    assert _descripciones(_pagina(jefe, q=MARK, usuario_id=b.id)) == ["de-b"]


def test_validacion_de_parametros(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    headers = _auth(tecnico)
    assert client.get(PAGINA, params={"pagina": 0}, headers=headers).status_code == 422
    assert (
        client.get(PAGINA, params={"por_pagina": 500}, headers=headers).status_code
        == 422
    )
    assert (
        client.get(PAGINA, params={"mes": "2003-13"}, headers=headers).status_code
        == 422
    )
    assert client.get(PAGINA).status_code == 401


def test_lista_plana_sin_cambios(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    _crear(tecnico, [_item("plana", "2003-05-02")])
    r = client.get("/api/atenciones", params={"limit": 5}, headers=_auth(tecnico))
    assert r.status_code == 200
    assert isinstance(r.json(), list)

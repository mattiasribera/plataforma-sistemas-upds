"""Loans of small items during a shift (odd/tasks/prestamos-turno.md).

`horarios.prestamos` (0047) behind `/api/asignacion/prestamos`: create and return
need module mi_turno `editar`, the list needs `ver`; `/mi-turno` exposes every
open loan as `prestamos_abiertos` so the next shift sees them.
Self-contained: builds its own users, lab and docente; everything is deleted at
teardown.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import TypedDict, cast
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
DOMAIN = "test-asignacion-prestamos.local"
PREFIX = "ZZPR-"

Json = dict[str, object]
HacerUsuario = Callable[[str], Usuario]


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


def _perfil_id(usuario: Usuario) -> str:
    r = client.get(f"{API}/me", headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return cast(str, cast(Json, r.json())["perfil_id"])


class Escena(TypedDict):
    aux: Usuario
    enc: Usuario
    dec: Usuario
    lab: int
    docente: int
    aux_perfil: str
    enc_perfil: str


def _d(valor: object) -> Json:
    assert isinstance(valor, dict)
    return cast(Json, valor)


def _s(valor: object) -> str:
    assert isinstance(valor, str)
    return valor


def _limpiar() -> None:
    labs = "select id from horarios.ambientes where codigo like :p"
    params = {"p": f"{PREFIX}%"}
    with SessionLocal() as db:
        _ = db.execute(
            text(f"delete from horarios.prestamos where ambiente_id in ({labs})"),
            params,
        )
        _ = db.execute(
            text("delete from horarios.ambientes where codigo like :p"), params
        )
        _ = db.execute(
            text("delete from horarios.docentes where apellidos like :p"), params
        )
        _ = db.execute(
            text(
                "delete from horarios.auditoria_catalogos "
                + "where coalesce(antes::text, '') || coalesce(despues::text, '') "
                + "like :q"
            ),
            {"q": f"%{PREFIX}%"},
        )
        db.commit()


@pytest.fixture
def make_usuario() -> Iterator[HacerUsuario]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prestamos {role}",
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

    _limpiar()
    with SessionLocal() as db:
        params = {"uids": created or [-1]}
        _ = db.execute(
            text("delete from horarios.perfiles where usuario_id = any(:uids)"), params
        )
        _ = db.execute(text('delete from "Usuarios" where "Id" = any(:uids)'), params)
        db.commit()


@pytest.fixture
def escena(make_usuario: HacerUsuario) -> Escena:
    """An auxiliar, an encargado, a decano, a test lab and a test docente."""
    aux, enc, dec = (
        make_usuario("Auxiliar"),
        make_usuario("Encargado"),
        make_usuario("Decano"),
    )
    perfiles = {"aux_perfil": _perfil_id(aux), "enc_perfil": _perfil_id(enc)}
    _ = _perfil_id(dec)
    with SessionLocal() as db:
        lab = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.ambientes (codigo, nombre)"
                    + " values (:c, 'Lab préstamos') returning id"
                ),
                {"c": f"{PREFIX}{uuid4().hex[:6]}"},
            ).scalar_one(),
        )
        docente = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.docentes (nombres, apellidos)"
                    + " values ('Ana', :a) returning id"
                ),
                {"a": f"{PREFIX}Docente"},
            ).scalar_one(),
        )
        db.commit()
    return {
        "aux": aux,
        "enc": enc,
        "dec": dec,
        "lab": lab,
        "docente": docente,
        "aux_perfil": perfiles["aux_perfil"],
        "enc_perfil": perfiles["enc_perfil"],
    }


def _prestar(usuario: Usuario, **body: object) -> httpx.Response:
    return client.post(f"{API}/prestamos", json=body, headers=_auth(usuario))


def _obj(r: httpx.Response) -> Json:
    return cast(Json, r.json())


def _lista(r: httpx.Response) -> list[Json]:
    return cast(list[Json], r.json())


def test_prestar_a_docente_y_listar_abiertos(escena: Escena) -> None:
    r = _prestar(
        escena["aux"],
        ambiente_id=escena["lab"],
        item="hdmi",
        docente_id=escena["docente"],
    )
    assert r.status_code == 201, r.text
    p = _obj(r)
    assert p["estado"] == "prestado"
    assert p["item"] == "hdmi"
    assert p["entregado_por"] == escena["aux_perfil"]
    assert p["turno"] in ("M", "MD", "T", "N")
    assert _d(p["docente"])["nombre"] == f"Ana {PREFIX}Docente"
    assert _s(_d(p["ambiente"])["codigo"]).startswith(PREFIX)
    assert p["devuelto_en"] is None

    r = client.get(
        f"{API}/prestamos",
        params={"abiertos": True, "ambiente_id": escena["lab"]},
        headers=_auth(escena["dec"]),
    )
    assert r.status_code == 200, r.text
    assert [x["id"] for x in _lista(r)] == [p["id"]]


def test_prestar_con_texto_libre_y_otro(escena: Escena) -> None:
    r = _prestar(
        escena["enc"],
        ambiente_id=escena["lab"],
        item="otro",
        solicitante="  Lic. Pérez  ",
        detalle="Puntero láser",
    )
    assert r.status_code == 201, r.text
    p = _obj(r)
    assert p["solicitante"] == "Lic. Pérez"
    assert p["detalle"] == "Puntero láser"
    assert p["docente"] is None


@pytest.mark.parametrize(
    "body",
    [
        {"item": "hdmi"},  # nobody to lend to
        {"item": "hdmi", "solicitante": "   "},
        {"item": "otro", "solicitante": "Juan"},  # otro needs detalle
        {"item": "otro", "solicitante": "Juan", "detalle": " "},
        {"item": "otro", "solicitante": "Juan", "detalle": "x" * 201},
        {"item": "proyector", "solicitante": "Juan"},  # not an item
        {"item": "hdmi", "solicitante": "x" * 121},
        {"item": "hdmi", "solicitante": "Juan", "turno": "X"},
    ],
)
def test_validaciones_422(escena: Escena, body: Json) -> None:
    r = _prestar(escena["aux"], ambiente_id=escena["lab"], **body)
    assert r.status_code == 422, r.text


def test_mensaje_en_espanol(escena: Escena) -> None:
    r = _prestar(escena["aux"], ambiente_id=escena["lab"], item="hdmi")
    assert r.status_code == 422
    assert "docente" in _s(_d(_obj(r)["detail"])["message"])


def test_devolver_y_409_si_ya_fue_devuelto(escena: Escena) -> None:
    p = _obj(
        _prestar(
            escena["aux"], ambiente_id=escena["lab"], item="vga", solicitante="Juan"
        )
    )
    r = client.post(f"{API}/prestamos/{p['id']}/devolver", headers=_auth(escena["enc"]))
    assert r.status_code == 200, r.text
    d = _obj(r)
    assert d["estado"] == "devuelto"
    assert d["recibido_por"] == escena["enc_perfil"]
    assert d["devuelto_en"] is not None
    r = client.post(f"{API}/prestamos/{p['id']}/devolver", headers=_auth(escena["aux"]))
    assert r.status_code == 409, r.text
    assert "devuelto" in _s(_d(_obj(r)["detail"])["message"])
    assert (
        client.post(
            f"{API}/prestamos/999999999/devolver", headers=_auth(escena["aux"])
        ).status_code
        == 404
    )
    abiertos = client.get(
        f"{API}/prestamos",
        params={"abiertos": True, "ambiente_id": escena["lab"]},
        headers=_auth(escena["aux"]),
    )
    assert _lista(abiertos) == []
    todos = client.get(
        f"{API}/prestamos",
        params={"ambiente_id": escena["lab"]},
        headers=_auth(escena["aux"]),
    )
    assert [x["id"] for x in _lista(todos)] == [p["id"]]


def test_consistencia_en_la_base(escena: Escena) -> None:
    p = _obj(
        _prestar(
            escena["aux"],
            ambiente_id=escena["lab"],
            item="extension",
            solicitante="Juan",
        )
    )
    with SessionLocal() as db, pytest.raises(Exception, match="prestamos_devolucion"):
        _ = db.execute(
            text("update horarios.prestamos set estado = 'devuelto' where id = :id"),
            {"id": p["id"]},
        )
        db.commit()


def test_decano_lee_pero_no_escribe(escena: Escena) -> None:
    r = _prestar(
        escena["dec"], ambiente_id=escena["lab"], item="hdmi", solicitante="Juan"
    )
    assert r.status_code == 403, r.text
    p = _obj(
        _prestar(
            escena["aux"], ambiente_id=escena["lab"], item="hdmi", solicitante="Juan"
        )
    )
    r = client.post(f"{API}/prestamos/{p['id']}/devolver", headers=_auth(escena["dec"]))
    assert r.status_code == 403, r.text
    assert client.get(f"{API}/prestamos").status_code == 401


def test_turno_del_turno_de_trabajo_abierto(escena: Escena) -> None:
    """With a work shift open, the loan takes its turno (not the clock's)."""
    with SessionLocal() as db:
        abierto = cast(
            str | None,
            db.execute(
                text(
                    "select turno from horarios.turnos_trabajo where estado = 'abierto'"
                )
            ).scalar(),
        )
        reloj = cast(
            str, db.execute(text("select horarios.fn_turno_horario_de(now())")).scalar()
        )
    p = _obj(
        _prestar(
            escena["aux"],
            ambiente_id=escena["lab"],
            item="adaptador",
            solicitante="Juan",
        )
    )
    assert p["turno"] == (abierto or reloj)


def test_mi_turno_expone_prestamos_abiertos(escena: Escena) -> None:
    p = _obj(
        _prestar(
            escena["aux"],
            ambiente_id=escena["lab"],
            item="control_proyector",
            docente_id=escena["docente"],
        )
    )
    devuelto = _obj(
        _prestar(
            escena["aux"],
            ambiente_id=escena["lab"],
            item="periferico",
            solicitante="Juan",
        )
    )
    _ = client.post(
        f"{API}/prestamos/{devuelto['id']}/devolver", headers=_auth(escena["aux"])
    )
    # Another person (the next shift) sees it too.
    r = client.get(f"{API}/mi-turno", headers=_auth(escena["enc"]))
    assert r.status_code == 200, r.text
    abiertos = cast(list[Json], _obj(r)["prestamos_abiertos"])
    ids = [x["id"] for x in abiertos]
    assert p["id"] in ids
    assert devuelto["id"] not in ids
    fila = next(x for x in abiertos if x["id"] == p["id"])
    assert _s(_d(fila["ambiente"])["codigo"]).startswith(PREFIX)
    assert _d(fila["docente"])["nombre"] == f"Ana {PREFIX}Docente"

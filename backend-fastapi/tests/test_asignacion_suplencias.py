"""Suplencias over the API (odd/tasks/suplencias.md, S2).

`/api/asignacion/suplencias`: the titular asks for themself (mi_turno editar,
pendiente); equipo editar creates for anyone as aprobada and approves/rejects;
the titular cancels their own pending one. `/mi-turno` and `/turnos/del-dia`
list every turno of the day and pick the active one; the suplente closes the
covered turno, the titular no longer can.
Today's date (La Paz) is used where the endpoints read "today"; everything
created here is deleted at teardown.
"""

import os
from collections.abc import Callable, Iterator, Sequence
from datetime import UTC, date, datetime, time, timedelta
from typing import TypedDict, cast
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.suplencias import TurnoHoy, turno_activo
from app.services.tokens import crear_token


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
API = "/api/asignacion"
DOMAIN = "test-asignacion-suplencias.local"
PREFIX = "ZZSUP-"
LA_PAZ = ZoneInfo("America/La_Paz")

Json = dict[str, object]
HacerUsuario = Callable[[str], Usuario]


class Equipo(TypedDict):
    titular: Usuario
    suplente: Usuario
    otro: Usuario
    enc: Usuario
    dec: Usuario
    titular_perfil: str
    suplente_perfil: str
    otro_perfil: str


def _hoy() -> date:
    return datetime.now(LA_PAZ).date()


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


def _obj(r: httpx.Response) -> Json:
    return cast(Json, r.json())


def _lista(r: httpx.Response) -> list[Json]:
    return cast(list[Json], r.json())


def _d(valor: object) -> Json:
    assert isinstance(valor, dict)
    return cast(Json, valor)


def _mensaje(r: httpx.Response) -> str:
    return str(_d(_obj(r)["detail"])["message"])


def _en_turno(perfil_id: str, turno: str) -> None:
    with SessionLocal() as db:
        _ = db.execute(
            text(
                "insert into horarios.turnos_programados (perfil_id, turno, desde)"
                + " values (cast(:p as uuid), :t, cast(:d as date))"
            ),
            {"p": perfil_id, "t": turno, "d": _hoy() - timedelta(days=30)},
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
        params = {"uids": created or [-1], "p": f"{PREFIX}%"}
        perfiles = "select id from horarios.perfiles where usuario_id = any(:uids)"
        _ = db.execute(
            text(f"delete from horarios.suplencias where titular_id in ({perfiles})"),
            params,
        )
        _ = db.execute(
            text("delete from horarios.reportes_turno where novedades like :p"), params
        )
        _ = db.execute(
            text("delete from horarios.turnos_trabajo where notas_apertura like :p"),
            params,
        )
        _ = db.execute(
            text("delete from horarios.perfiles where usuario_id = any(:uids)"), params
        )
        _ = db.execute(text('delete from "Usuarios" where "Id" = any(:uids)'), params)
        db.commit()


@pytest.fixture
def equipo(make_usuario: HacerUsuario) -> Equipo:
    """Titular on T, suplente on M (a double shift M + T is allowed), another
    auxiliar without a shift, an encargado and a decano."""
    titular, suplente, otro = (
        make_usuario("Auxiliar"),
        make_usuario("Auxiliar"),
        make_usuario("Auxiliar"),
    )
    enc, dec = make_usuario("Encargado"), make_usuario("Decano")
    ids = {
        "titular_perfil": _perfil_id(titular),
        "suplente_perfil": _perfil_id(suplente),
        "otro_perfil": _perfil_id(otro),
    }
    _ = _perfil_id(enc), _perfil_id(dec)
    _en_turno(ids["titular_perfil"], "T")
    _en_turno(ids["suplente_perfil"], "M")
    return {
        "titular": titular,
        "suplente": suplente,
        "otro": otro,
        "enc": enc,
        "dec": dec,
        "titular_perfil": ids["titular_perfil"],
        "suplente_perfil": ids["suplente_perfil"],
        "otro_perfil": ids["otro_perfil"],
    }


def _pedir(usuario: Usuario, **body: object) -> httpx.Response:
    base: Json = {"fecha": _hoy().isoformat(), "turno": "T", "motivo": "Cita médica"}
    base.update(body)
    return client.post(f"{API}/suplencias", json=base, headers=_auth(usuario))


# --- pure: the active turno ------------------------------------------------------------

_M = TurnoHoy("M", time(7), time(12), "propio", None)
_T = TurnoHoy("T", time(14, 30), time(18, 30), "suplencia", "Ana")


def test_activo_1_el_del_turno_de_trabajo_abierto() -> None:
    assert turno_activo([_M, _T], time(9), abierto="T") == "T"
    # An open session of a turno that is not theirs does not count.
    assert turno_activo([_M, _T], time(9), abierto="N") == "M"


def test_activo_2_el_que_contiene_la_hora() -> None:
    assert turno_activo([_M, _T], time(15), abierto=None) == "T"
    assert turno_activo([_M, _T], time(7), abierto=None) == "M"


def test_activo_3_el_siguiente_de_hoy() -> None:
    assert turno_activo([_M, _T], time(12, 30), abierto=None) == "T"
    assert turno_activo([_M, _T], time(6), abierto=None) == "M"


def test_activo_4_el_ultimo() -> None:
    assert turno_activo([_M, _T], time(20), abierto=None) == "T"
    assert turno_activo([], time(20), abierto=None) is None


# --- flow and permissions -----------------------------------------------------------------


def test_el_titular_pide_y_el_encargado_aprueba(equipo: Equipo) -> None:
    r = _pedir(equipo["titular"], suplente_id=equipo["suplente_perfil"])
    assert r.status_code == 201, r.text
    s = _obj(r)
    assert s["estado"] == "pendiente"
    assert _d(s["titular"])["id"] == equipo["titular_perfil"]
    assert _d(s["suplente"])["id"] == equipo["suplente_perfil"]

    r = client.post(
        f"{API}/suplencias/{s['id']}/aprobar", json={}, headers=_auth(equipo["titular"])
    )
    assert r.status_code == 403, r.text
    r = client.post(
        f"{API}/suplencias/{s['id']}/aprobar",
        json={"nota": "Ok"},
        headers=_auth(equipo["enc"]),
    )
    assert r.status_code == 200, r.text
    aprobada = _obj(r)
    assert aprobada["estado"] == "aprobada"
    assert aprobada["nota_resolucion"] == "Ok"
    assert aprobada["resuelta_en"] is not None
    r = client.post(
        f"{API}/suplencias/{s['id']}/rechazar", json={}, headers=_auth(equipo["enc"])
    )
    assert r.status_code == 409, r.text


def test_el_auxiliar_solo_pide_para_si(equipo: Equipo) -> None:
    r = _pedir(
        equipo["otro"],
        titular_id=equipo["titular_perfil"],
        suplente_id=equipo["suplente_perfil"],
    )
    assert r.status_code == 403, r.text
    r = _pedir(equipo["dec"], suplente_id=equipo["suplente_perfil"])
    assert r.status_code == 403, r.text
    assert client.get(f"{API}/suplencias").status_code == 401


def test_el_encargado_crea_aprobada_para_cualquiera(equipo: Equipo) -> None:
    r = _pedir(
        equipo["enc"],
        titular_id=equipo["titular_perfil"],
        suplente_id=equipo["suplente_perfil"],
    )
    assert r.status_code == 201, r.text
    s = _obj(r)
    assert s["estado"] == "aprobada"
    assert s["resuelta_por"] is not None
    with SessionLocal() as db:
        tipos = {
            str(t)
            for t in cast(
                Sequence[object],
                db.execute(
                    text(
                        "select tipo from horarios.avisos"
                        + " where destinatario_id in (cast(:a as uuid), cast(:b as uuid))"
                    ),
                    {"a": equipo["titular_perfil"], "b": equipo["suplente_perfil"]},
                )
                .scalars()
                .all(),
            )
        }
    assert tipos == {"suplencia_resuelta"}


def test_cruce_de_horas_es_422_en_espanol(equipo: Equipo) -> None:
    _en_turno(equipo["otro_perfil"], "MD")
    r = _pedir(equipo["titular"], suplente_id=equipo["otro_perfil"])
    assert r.status_code == 422, r.text
    assert "se cruza" in _mensaje(r)
    r = _pedir(equipo["titular"], suplente_id=equipo["suplente_perfil"], turno="M")
    assert r.status_code == 422, r.text
    assert "no tiene el turno" in _mensaje(r)
    r = _pedir(equipo["titular"], suplente_id=equipo["suplente_perfil"], motivo=" ")
    assert r.status_code == 422, r.text
    ayer = (_hoy() - timedelta(days=1)).isoformat()
    r = _pedir(equipo["titular"], suplente_id=equipo["suplente_perfil"], fecha=ayer)
    assert r.status_code == 422, r.text
    assert "pasó" in _mensaje(r)


def test_cancelar_y_rechazar(equipo: Equipo) -> None:
    s = _obj(_pedir(equipo["titular"], suplente_id=equipo["suplente_perfil"]))
    r = client.post(
        f"{API}/suplencias/{s['id']}/cancelar", headers=_auth(equipo["otro"])
    )
    assert r.status_code == 403, r.text
    r = client.post(
        f"{API}/suplencias/{s['id']}/cancelar", headers=_auth(equipo["titular"])
    )
    assert r.status_code == 200, r.text
    assert _obj(r)["estado"] == "cancelada"

    s = _obj(_pedir(equipo["titular"], suplente_id=equipo["suplente_perfil"]))
    r = client.post(
        f"{API}/suplencias/{s['id']}/rechazar",
        json={"nota": "Ese día no"},
        headers=_auth(equipo["enc"]),
    )
    assert r.status_code == 200, r.text
    assert _obj(r)["estado"] == "rechazada"
    r = client.post(
        f"{API}/suplencias/{s['id']}/cancelar", headers=_auth(equipo["titular"])
    )
    assert r.status_code == 409, r.text
    assert (
        client.post(
            f"{API}/suplencias/999999999/aprobar", json={}, headers=_auth(equipo["enc"])
        ).status_code
        == 404
    )


def test_cada_quien_ve_las_suyas(equipo: Equipo) -> None:
    mia = _obj(_pedir(equipo["titular"], suplente_id=equipo["suplente_perfil"]))
    for quien in ("titular", "suplente"):
        r = client.get(f"{API}/suplencias", headers=_auth(equipo[quien]))
        assert r.status_code == 200, r.text
        assert mia["id"] in [x["id"] for x in _lista(r)]
    r = client.get(f"{API}/suplencias", headers=_auth(equipo["otro"]))
    assert mia["id"] not in [x["id"] for x in _lista(r)]
    r = client.get(
        f"{API}/suplencias",
        params={"todas": True, "estado": "pendiente"},
        headers=_auth(equipo["enc"]),
    )
    assert mia["id"] in [x["id"] for x in _lista(r)]
    r = client.get(
        f"{API}/suplencias", params={"todas": True}, headers=_auth(equipo["otro"])
    )
    assert mia["id"] not in [x["id"] for x in _lista(r)]


# --- mi turno and closing with a double shift -----------------------------------------


@pytest.fixture
def cubierta(equipo: Equipo) -> Equipo:
    r = _pedir(
        equipo["enc"],
        titular_id=equipo["titular_perfil"],
        suplente_id=equipo["suplente_perfil"],
    )
    assert r.status_code == 201, r.text
    return equipo


def test_mi_turno_lista_los_dos_turnos(cubierta: Equipo) -> None:
    r = client.get(f"{API}/mi-turno", headers=_auth(cubierta["suplente"]))
    assert r.status_code == 200, r.text
    datos = _obj(r)
    turnos = cast(list[Json], datos["turnos"])
    assert [t["turno"] for t in turnos] == ["M", "T"]
    assert turnos[0]["origen"] == "propio"
    assert turnos[1]["origen"] == "suplencia"
    assert str(turnos[1]["titular"]).startswith(PREFIX)
    assert datos["turno_activo"] in ("M", "T")
    assert _d(datos["turno"])["codigo"] == datos["turno_activo"]

    r = client.get(
        f"{API}/mi-turno", params={"turno": "T"}, headers=_auth(cubierta["suplente"])
    )
    vista = _obj(r)
    assert vista["turno_referencia"] == "T"
    assert _d(vista["turno"])["codigo"] == "T"
    assert _d(vista["turno"])["origen"] == "suplencia"
    assert _d(vista["turno"])["hora_inicio"] == "14:30"
    # A turno that is not theirs is ignored.
    r = client.get(
        f"{API}/mi-turno", params={"turno": "N"}, headers=_auth(cubierta["suplente"])
    )
    assert _obj(r)["turno_referencia"] == datos["turno_activo"]

    titular = _obj(client.get(f"{API}/mi-turno", headers=_auth(cubierta["titular"])))
    assert titular["turnos"] == []
    assert titular["turno"] is None


def test_mi_turno_activo_por_turno_de_trabajo_abierto(cubierta: Equipo) -> None:
    with SessionLocal() as db:
        abierto = db.execute(
            text("select 1 from horarios.turnos_trabajo where estado = 'abierto'")
        ).first()
    if abierto is not None:
        pytest.skip("Another work shift is open on the test DB.")
    r = client.post(
        f"{API}/turnos-trabajo",
        json={"turno": "T", "notas": f"{PREFIX}abre"},
        headers=_auth(cubierta["suplente"]),
    )
    assert r.status_code == 201, r.text
    datos = _obj(client.get(f"{API}/mi-turno", headers=_auth(cubierta["suplente"])))
    assert datos["turno_activo"] == "T"


def test_turnos_del_dia_expone_el_conjunto(cubierta: Equipo) -> None:
    r = client.get(f"{API}/turnos/del-dia", headers=_auth(cubierta["suplente"]))
    assert r.status_code == 200, r.text
    datos = _obj(r)
    assert [t["turno"] for t in cast(list[Json], datos["turnos"])] == ["M", "T"]
    assert datos["turno"] in ("M", "T")
    titular = _obj(
        client.get(f"{API}/turnos/del-dia", headers=_auth(cubierta["titular"]))
    )
    assert titular["turnos"] == []
    assert titular["turno"] is None


@pytest.fixture
def horas_de_hoy() -> Iterator[None]:
    """M and T start at 00:00 today (restored after), so both can be closed now."""
    with SessionLocal() as db:
        antes = db.execute(
            text("select turno, hora_inicio, hora_fin from horarios.horarios_turno")
        ).all()
        _ = db.execute(
            text(
                "update horarios.horarios_turno set hora_inicio = '00:00',"
                + " hora_fin = '00:01' where turno = 'M'"
            )
        )
        _ = db.execute(
            text(
                "update horarios.horarios_turno set hora_inicio = '00:02',"
                + " hora_fin = '23:59:59' where turno = 'T'"
            )
        )
        db.commit()
    yield
    with SessionLocal() as db:
        for turno, inicio, fin in cast(list[tuple[str, time, time]], antes):
            _ = db.execute(
                text(
                    "update horarios.horarios_turno set hora_inicio = :i, hora_fin = :f"
                    + " where turno = :t"
                ),
                {"t": turno, "i": inicio, "f": fin},
            )
        db.commit()


def test_el_suplente_cierra_la_manana_y_luego_la_suplencia(
    cubierta: Equipo, horas_de_hoy: None
) -> None:
    del horas_de_hoy
    h = _auth(cubierta["suplente"])
    body: Json = {"turno": "M", "novedades": f"{PREFIX}cierre M", "tareas": []}
    assert client.post(f"{API}/reportes-turno", json=body, headers=h).status_code == 201
    body = {"turno": "T", "novedades": f"{PREFIX}cierre T", "tareas": []}
    r = client.post(f"{API}/reportes-turno", json=body, headers=h)
    assert r.status_code == 201, r.text
    vista = _obj(client.get(f"{API}/mi-turno", params={"turno": "T"}, headers=h))
    assert _d(vista["cierre"])["id"] == _obj(r)["id"]

    body = {"turno": "T", "novedades": f"{PREFIX}cierre titular", "tareas": []}
    r = client.post(
        f"{API}/reportes-turno", json=body, headers=_auth(cubierta["titular"])
    )
    assert r.status_code == 403, r.text

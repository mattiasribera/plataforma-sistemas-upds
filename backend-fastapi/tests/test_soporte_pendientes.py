"""Pending Soporte tickets (feature soporte-pendientes).

Self-contained: the test DB has no seed, so every test builds its own
Usuarios, sector and area. Everything created here is deleted at teardown
(Atenciones first, then audit rows, areas and users).
"""

import os
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime, timedelta
from typing import Protocol, TypedDict, cast
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token


def _cliente() -> httpx.Client:
    # Typed as its httpx base: starlette annotates TestClient's request methods
    # with httpx._types without importing it, so they resolve as Unknown.
    return TestClient(app)


client = _cliente()
DOMAIN = "test-soporte-pendientes.local"
MARK = "TEST-PEND-"
LA_PAZ = ZoneInfo("America/La_Paz")
BATCH = "/api/atenciones/batch"

Json = dict[str, object]


class HacerUsuario(Protocol):
    def __call__(self, role: str, activo: bool = True) -> Usuario: ...


class HacerArea(Protocol):
    def __call__(self, criticidad: int = 2) -> int: ...


class FilaPorUsuario(TypedDict):
    usuario_id: int | None
    display_name: str | None
    total: int


class Stats(TypedDict):
    total: int
    registradas: int
    resueltas: int
    pendientes: int
    por_tecnico: list[FilaPorUsuario]
    por_tecnico_resueltas: list[FilaPorUsuario]
    pendientes_por_asignado: list[FilaPorUsuario]


class Mayo2003(TypedDict):
    a: Usuario
    b: Usuario
    jefe: Usuario
    area: int


def _obj(r: httpx.Response) -> Json:
    return cast(Json, r.json())


def _lista(r: httpx.Response) -> list[Json]:
    return cast(list[Json], r.json())


def _fecha(valor: object) -> datetime:
    assert isinstance(valor, datetime)
    return valor


def _entero(valor: object) -> int:
    assert isinstance(valor, int)
    return valor


@pytest.fixture
def make_usuario() -> Iterator[HacerUsuario]:
    created: list[int] = []

    def _make(role: str, activo: bool = True) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Pend {role} {uuid4().hex[:4]}",
                role=role,
                activo=activo,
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
                + 'or "AsignadoAId" = any(:uids) or "ResueltaPorId" = any(:uids) '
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


@pytest.fixture
def area() -> Iterator[HacerArea]:
    """Factory: a sector + area with the given Criticidad; returns the area id."""
    gps: list[int] = []

    def _make(criticidad: int = 2) -> int:
        tag = uuid4().hex[:8]
        with SessionLocal() as db:
            gp = cast(
                int,
                db.execute(
                    text(
                        'insert into "GruposPadres" ("Nombre", "Codigo", "Orden") '
                        + 'values (:n, :c, 999) returning "Id"'
                    ),
                    {"n": f"{MARK}{tag}", "c": f"test-pend-{tag}"},
                ).scalar_one(),
            )
            ar = cast(
                int,
                db.execute(
                    text(
                        'insert into "Areas" ("GrupoPadreId", "Nombre", "Codigo", '
                        + '"Activo", "Criticidad") values (:gp, :n, :c, true, :k) '
                        + 'returning "Id"'
                    ),
                    {
                        "gp": gp,
                        "n": f"{MARK}area-{tag}",
                        "c": f"test-pend-a-{tag}",
                        "k": criticidad,
                    },
                ).scalar_one(),
            )
            db.commit()
        gps.append(gp)
        return ar

    yield _make

    with SessionLocal() as db:
        params = {"gps": gps or [-1]}
        _ = db.execute(
            text('delete from "Atenciones" where "GrupoPadreId" = any(:gps)'), params
        )
        _ = db.execute(
            text('delete from "Areas" where "GrupoPadreId" = any(:gps)'), params
        )
        _ = db.execute(
            text('delete from "GruposPadres" where "Id" = any(:gps)'), params
        )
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


def _item(descripcion: str, **extra: object) -> Json:
    item: Json = {
        "area_solicitante": "Administrativos",
        "medio_solicitud": "Interno",
        "usuario_solicitante": "ADM",
        "categoria": "Hardware",
        "descripcion": f"{MARK}{descripcion}",
        "solucion": "Reinicio",
    }
    item.update(extra)
    return item


def _fila(descripcion: str) -> Json:
    with SessionLocal() as db:
        row = (
            db.execute(
                text('select * from "Atenciones" where "Descripcion" = :d'),
                {"d": f"{MARK}{descripcion}"},
            )
            .mappings()
            .one()
        )
    return dict[str, object](row)


# --- T1: schema + batch create -------------------------------------------------


def test_pendiente_sin_solucion_se_crea(
    make_usuario: HacerUsuario, area: HacerArea
) -> None:
    tecnico = make_usuario("Tecnico")
    ar = area(1)
    pendiente = _item("p1", area_id=ar, estado="pendiente", motivo_pendiente="repuesto")
    del pendiente["solucion"]
    r = client.post(BATCH, json={"atenciones": [pendiente]}, headers=_auth(tecnico))
    assert r.status_code == 200, r.text
    fila = _fila("p1")
    assert fila["Estado"] == "pendiente"
    assert fila["Solucion"] is None
    assert fila["MotivoPendiente"] == "repuesto"
    assert fila["AsignadoAId"] == tecnico.id
    assert fila["Prioridad"] == 1  # copied from Areas.Criticidad
    assert fila["ResueltaEn"] is None
    assert fila["ResueltaPorId"] is None


def test_resuelta_sin_solucion_es_422(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    sin = _item("r0")
    del sin["solucion"]
    for item in (sin, _item("r0b", solucion="   ")):
        r = client.post(BATCH, json={"atenciones": [item]}, headers=_auth(tecnico))
        assert r.status_code == 422, r.text


def test_motivo_solo_para_pendientes(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    item = _item("m1", motivo_pendiente="garantia")
    r = client.post(BATCH, json={"atenciones": [item]}, headers=_auth(tecnico))
    assert r.status_code == 422, r.text
    item = _item("m2", estado="pendiente", motivo_pendiente="otra-cosa")
    r = client.post(BATCH, json={"atenciones": [item]}, headers=_auth(tecnico))
    assert r.status_code == 422, r.text


def test_payload_legacy_queda_resuelta(
    make_usuario: HacerUsuario, area: HacerArea
) -> None:
    tecnico = make_usuario("Tecnico")
    ar = area()
    antes = datetime.now(UTC)
    r = client.post(
        BATCH, json={"atenciones": [_item("l1", area_id=ar)]}, headers=_auth(tecnico)
    )
    assert r.status_code == 200, r.text
    assert r.json() == {"registros_insertados": 1}
    fila = _fila("l1")
    assert fila["Estado"] == "resuelta"
    assert fila["Solucion"] == "Reinicio"
    assert fila["Prioridad"] == 2
    assert fila["AsignadoAId"] is None
    assert fila["ResueltaPorId"] is None
    assert (
        antes - timedelta(seconds=1) <= _fecha(fila["ResueltaEn"]) <= datetime.now(UTC)
    )


def test_resuelta_atrasada_resuelve_en_su_dia(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    r = client.post(
        BATCH,
        json={"atenciones": [_item("b1", fecha_registro="2026-01-15")]},
        headers=_auth(tecnico),
    )
    assert r.status_code == 200, r.text
    fila = _fila("b1")
    assert fila["ResueltaEn"] == datetime(2026, 1, 15, 12, tzinfo=LA_PAZ)


def test_resuelta_de_hoy_resuelve_ahora(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    hoy = datetime.now(UTC).astimezone(LA_PAZ).date().isoformat()
    antes = datetime.now(UTC)
    r = client.post(
        BATCH,
        json={"atenciones": [_item("t1", fecha_registro=hoy)]},
        headers=_auth(tecnico),
    )
    assert r.status_code == 200, r.text
    assert _fecha(_fila("t1")["ResueltaEn"]) >= antes - timedelta(seconds=1)


def test_asignar_a_otro_al_crear_requiere_gestion(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    otro = make_usuario("Tecnico")
    jefe = make_usuario("Jefe")
    item = _item("a1", estado="pendiente", solucion=None, asignado_a_id=otro.id)
    r = client.post(BATCH, json={"atenciones": [item]}, headers=_auth(tecnico))
    assert r.status_code == 403, r.text
    r = client.post(BATCH, json={"atenciones": [item]}, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    assert _fila("a1")["AsignadoAId"] == otro.id


def test_lista_expone_estado(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    item = _item("e1", estado="pendiente", solucion=None, prioridad=3)
    r = client.post(BATCH, json={"atenciones": [item]}, headers=_auth(tecnico))
    assert r.status_code == 200, r.text
    lista = _lista(client.get("/api/atenciones", headers=_auth(tecnico)))
    (a,) = [x for x in lista if x["descripcion"] == f"{MARK}e1"]
    assert a["estado"] == "pendiente"
    assert a["solucion"] is None
    assert a["prioridad"] == 3
    assert a["asignado_a_id"] == tecnico.id
    assert a["asignado_a_nombre"] == tecnico.display_name
    assert a["resuelta_en"] is None
    assert a["atencion_lab_id"] is None


def test_restricciones_en_la_base(make_usuario: HacerUsuario, area: HacerArea) -> None:
    tecnico = make_usuario("Tecnico")
    insert = text(
        'insert into "Atenciones" ("UsuarioId", "AreaSolicitante", "MedioSolicitud", '
        + '"UsuarioSolicitante", "Categoria", "Descripcion", "Solucion", "FueraDeTurno", '
        + "\"FechaRegistro\", \"CreatedAt\", \"Estado\") values (:u, 'x', 'Interno', 'ADM', "
        + "'Hardware', :d, :s, false, current_date, now(), :e)"
    )
    with SessionLocal() as db, pytest.raises(IntegrityError):
        _ = db.execute(
            insert, {"u": tecnico.id, "d": f"{MARK}db1", "s": None, "e": "resuelta"}
        )
    with SessionLocal() as db, pytest.raises(IntegrityError):
        _ = db.execute(
            insert, {"u": tecnico.id, "d": f"{MARK}db2", "s": "x", "e": "abierta"}
        )
    with SessionLocal() as db, pytest.raises(IntegrityError):
        _ = db.execute(
            text('update "Areas" set "Criticidad" = 4 where "Id" = :a'), {"a": area()}
        )


# --- T2: inbox endpoints -------------------------------------------------------

PENDIENTES = "/api/atenciones/pendientes"


def _crear(usuario: Usuario, descripcion: str, **extra: object) -> int:
    item = _item(descripcion, **extra)
    if extra.get("estado") == "pendiente" and "solucion" not in extra:
        del item["solucion"]
    r = client.post(BATCH, json={"atenciones": [item]}, headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return _entero(_fila(descripcion)["Id"])


def _mias(lista: list[Json]) -> list[str]:
    return [
        d
        for a in lista
        if isinstance(d := a["descripcion"], str) and d.startswith(MARK)
    ]


def test_bandeja_mia_y_de_todos(make_usuario: HacerUsuario) -> None:
    a = make_usuario("Tecnico")
    b = make_usuario("Tecnico")
    jefe = make_usuario("Jefe")
    _ = _crear(a, "i-a3", estado="pendiente", prioridad=3)
    _ = _crear(a, "i-a1", estado="pendiente", prioridad=1)
    _ = _crear(a, "i-ar")  # solved: never in the inbox
    _ = _crear(b, "i-b2", estado="pendiente", prioridad=2)

    r = client.get(PENDIENTES, headers=_auth(a))
    assert r.status_code == 200, r.text
    assert _mias(_lista(r)) == [f"{MARK}i-a1", f"{MARK}i-a3"]
    assert all(x["estado"] == "pendiente" for x in _lista(r))

    assert (
        client.get(f"{PENDIENTES}?asignado=todos", headers=_auth(a)).status_code == 403
    )
    assert (
        client.get(f"{PENDIENTES}?asignado=otro", headers=_auth(a)).status_code == 422
    )

    r = client.get(f"{PENDIENTES}?asignado=todos", headers=_auth(jefe))
    assert r.status_code == 200, r.text
    assert _mias(_lista(r)) == [f"{MARK}i-a1", f"{MARK}i-b2", f"{MARK}i-a3"]


def test_resolver_quien_puede(make_usuario: HacerUsuario) -> None:
    creador = make_usuario("Tecnico")
    ajeno = make_usuario("Tecnico")
    asignado = make_usuario("Tecnico")
    jefe = make_usuario("Jefe")
    propia = _crear(creador, "r-propia", estado="pendiente", motivo_pendiente="visita")
    de_otro = _crear(jefe, "r-asig", estado="pendiente", asignado_a_id=asignado.id)
    de_gestion = _crear(creador, "r-jefe", estado="pendiente")

    url = f"/api/atenciones/{propia}/resolver"
    r = client.post(url, json={"solucion": "Cambio de RAM"}, headers=_auth(ajeno))
    assert r.status_code == 403, r.text
    r = client.post(url, json={"solucion": "  "}, headers=_auth(creador))
    assert r.status_code == 422, r.text

    antes = datetime.now(UTC)
    r = client.post(url, json={"solucion": "Cambio de RAM"}, headers=_auth(creador))
    assert r.status_code == 200, r.text
    body = _obj(r)
    assert body["estado"] == "resuelta"
    assert body["solucion"] == "Cambio de RAM"
    assert body["resuelta_por_id"] == creador.id
    fila = _fila("r-propia")
    assert _fecha(fila["ResueltaEn"]) >= antes - timedelta(seconds=1)
    assert fila["MotivoPendiente"] == "visita"  # kept as history

    r = client.post(url, json={"solucion": "otra"}, headers=_auth(creador))
    assert r.status_code == 409, r.text

    r = client.post(
        f"/api/atenciones/{de_otro}/resolver",
        json={"solucion": "Garantía aplicada"},
        headers=_auth(asignado),
    )
    assert r.status_code == 200, r.text
    assert _fila("r-asig")["ResueltaPorId"] == asignado.id

    r = client.post(
        f"/api/atenciones/{de_gestion}/resolver",
        json={"solucion": "Visita hecha"},
        headers=_auth(jefe),
    )
    assert r.status_code == 200, r.text

    r = client.post(
        "/api/atenciones/999999999/resolver",
        json={"solucion": "x"},
        headers=_auth(jefe),
    )
    assert r.status_code == 404, r.text


def test_asignar_gestion_y_auditoria(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    otro = make_usuario("Tecnico")
    inactivo = make_usuario("Tecnico", activo=False)
    jefe = make_usuario("Jefe")
    pend = _crear(tecnico, "as-p", estado="pendiente")
    resuelta = _crear(tecnico, "as-r")
    url = f"/api/atenciones/{pend}/asignar"

    r = client.patch(url, json={"asignado_a_id": otro.id}, headers=_auth(tecnico))
    assert r.status_code == 403, r.text
    r = client.patch(url, json={"asignado_a_id": inactivo.id}, headers=_auth(jefe))
    assert r.status_code == 400, r.text

    r = client.patch(url, json={"asignado_a_id": otro.id}, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    assert _obj(r)["asignado_a_id"] == otro.id
    assert _obj(r)["asignado_a_nombre"] == otro.display_name
    assert _mias(_lista(client.get(PENDIENTES, headers=_auth(otro)))) == [f"{MARK}as-p"]
    assert _mias(_lista(client.get(PENDIENTES, headers=_auth(tecnico)))) == []

    with SessionLocal() as db:
        auditoria = cast(
            Sequence[tuple[str, str, str]],
            db.execute(
                text(
                    'select "Accion", "Entidad", "Detalle" from "AuditoriaCambios" '
                    + 'where "UsuarioId" = :u and "EntidadId" = :e'
                ),
                {"u": jefe.id, "e": pend},
            )
            .all(),
        )
    assert [(x[0], x[1]) for x in auditoria] == [("asignar", "atencion")]
    assert str(tecnico.id) in auditoria[0][2] and str(otro.id) in auditoria[0][2]

    r = client.patch(url, json={"asignado_a_id": None}, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    assert _obj(r)["asignado_a_id"] is None

    r = client.patch(
        f"/api/atenciones/{resuelta}/asignar",
        json={"asignado_a_id": otro.id},
        headers=_auth(jefe),
    )
    assert r.status_code == 409, r.text
    r = client.patch(
        "/api/atenciones/999999999/asignar",
        json={"asignado_a_id": otro.id},
        headers=_auth(jefe),
    )
    assert r.status_code == 404, r.text


# --- T3: metrics ---------------------------------------------------------------


def _set_resuelta_en(descripcion: str, valor: datetime | None) -> None:
    with SessionLocal() as db:
        _ = db.execute(
            text('update "Atenciones" set "ResueltaEn" = :v where "Descripcion" = :d'),
            {"v": valor, "d": f"{MARK}{descripcion}"},
        )
        db.commit()


@pytest.fixture
def mayo_2003(make_usuario: HacerUsuario, area: HacerArea) -> Mayo2003:
    """Area X, May 2003: registered vs solved vs pending, on purpose apart.

    r1 solved 05-10 by A; r2 solved 05-15 (legacy row: ResueltaEn NULL);
    p1 pending 05-11 (A), reassigned to B and solved now (2026);
    p2 pending 05-12, still open (A);
    p3 registered 04-30 by the jefe for B, solved by B 05-31 23:30 La Paz
    (already June 1st in UTC).
    """
    a = make_usuario("Tecnico")
    b = make_usuario("Tecnico")
    jefe = make_usuario("Jefe")
    ar = area()
    _ = _crear(a, "s-r1", area_id=ar, fecha_registro="2003-05-10")
    _ = _crear(a, "s-r2", area_id=ar, fecha_registro="2003-05-15")
    _set_resuelta_en("s-r2", None)
    p1 = _crear(a, "s-p1", area_id=ar, estado="pendiente", fecha_registro="2003-05-11")
    _ = _crear(a, "s-p2", area_id=ar, estado="pendiente", fecha_registro="2003-05-12")
    p3 = _crear(
        jefe,
        "s-p3",
        area_id=ar,
        estado="pendiente",
        fecha_registro="2003-04-30",
        asignado_a_id=b.id,
    )
    r = client.patch(
        f"/api/atenciones/{p1}/asignar",
        json={"asignado_a_id": b.id},
        headers=_auth(jefe),
    )
    assert r.status_code == 200, r.text
    for pid in (p1, p3):
        r = client.post(
            f"/api/atenciones/{pid}/resolver",
            json={"solucion": "Listo"},
            headers=_auth(b),
        )
        assert r.status_code == 200, r.text
    _set_resuelta_en("s-p3", datetime(2003, 5, 31, 23, 30, tzinfo=LA_PAZ))
    return {"a": a, "b": b, "jefe": jefe, "area": ar}


def _stats(jefe: Usuario, **params: int) -> Stats:
    rango = {
        "desde_dia": 1,
        "desde_mes": 5,
        "desde_anio": 2003,
        "hasta_dia": 31,
        "hasta_mes": 5,
        "hasta_anio": 2003,
    }
    r = client.get("/api/atenciones/stats", params=rango | params, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    return cast(Stats, r.json())


def _por(filas: list[FilaPorUsuario]) -> dict[int | None, int]:
    return {f["usuario_id"]: f["total"] for f in filas}


def test_stats_separa_registradas_resueltas_pendientes(mayo_2003: Mayo2003) -> None:
    a, b, jefe = mayo_2003["a"], mayo_2003["b"], mayo_2003["jefe"]
    s = _stats(jefe, area_id=mayo_2003["area"])
    # registered: FechaRegistro in May, by UsuarioId (old meaning of total)
    assert s["total"] == s["registradas"] == 4
    assert _por(s["por_tecnico"]) == {a.id: 4}
    # solved: La Paz day of ResueltaEn (FechaRegistro for legacy NULL rows)
    assert s["resueltas"] == 3
    assert _por(s["por_tecnico_resueltas"]) == {a.id: 2, b.id: 1}
    # pending: open right now, whatever the date range, by assignee
    assert s["pendientes"] == 1
    assert _por(s["pendientes_por_asignado"]) == {a.id: 1}
    nombres = {f["usuario_id"]: f["display_name"] for f in s["por_tecnico_resueltas"]}
    assert nombres[b.id] == b.display_name


def test_stats_por_tecnico_atribuye_a_quien_resolvio(mayo_2003: Mayo2003) -> None:
    a, b, jefe = mayo_2003["a"], mayo_2003["b"], mayo_2003["jefe"]
    ar = mayo_2003["area"]
    sa = _stats(jefe, area_id=ar, usuario_id=a.id)
    assert (sa["total"], sa["resueltas"], sa["pendientes"]) == (4, 2, 1)
    sb = _stats(jefe, area_id=ar, usuario_id=b.id)
    assert (sb["total"], sb["resueltas"], sb["pendientes"]) == (0, 1, 0)
    junio = _stats(
        jefe, area_id=ar, desde_mes=6, hasta_mes=6, hasta_dia=30, usuario_id=b.id
    )
    assert junio["resueltas"] == 0


def test_dashboard_y_reporte_exponen_resueltas_y_pendientes(
    mayo_2003: Mayo2003,
) -> None:
    jefe = mayo_2003["jefe"]
    r = client.get(
        "/api/atenciones/dashboard",
        params={"desde": "2003-05", "hasta": "2003-05", "area_id": mayo_2003["area"]},
        headers=_auth(jefe),
    )
    assert r.status_code == 200, r.text
    ficha = cast(dict[str, int], _obj(r)["ficha"])
    assert (ficha["casos"], ficha["resueltas"], ficha["pendientes"]) == (4, 3, 1)

    r = client.get(
        "/api/atenciones/reporte",
        params={"mes": "2003-05", "vista": "mes"},
        headers=_auth(jefe),
    )
    assert r.status_code == 200, r.text
    body = _obj(r)
    kpis = cast(dict[str, int], body["kpis"])
    assert kpis["resueltas"] >= 3
    assert kpis["pendientes"] >= 1
    destacados = cast(list[Json], body["destacados"])
    assert all(d["solucion"] for d in destacados)


# --- Guard: pending tickets stay out of the general edit flow ------------------


def test_editar_pendiente_no_la_resuelve(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    otro = make_usuario("Tecnico")
    pend = _crear(tecnico, "g-pend", estado="pendiente")
    url = f"/api/atenciones/{pend}"

    r = client.put(url, json={"solucion": "Cambio de disco"}, headers=_auth(tecnico))
    assert r.status_code == 409, r.text
    assert "Pendientes" in cast(str, _obj(r)["detail"])
    fila = _fila("g-pend")
    assert (fila["Estado"], fila["Solucion"]) == ("pendiente", None)

    # Lifecycle fields are not part of the edit payload: they are ignored
    r = client.put(
        url,
        json={
            "descripcion": f"{MARK}g-pend",
            "observaciones": "Llamar antes",
            "estado": "resuelta",
            "asignado_a_id": otro.id,
            "resuelta_por_id": otro.id,
            "resuelta_en": "2020-01-01T00:00:00Z",
        },
        headers=_auth(tecnico),
    )
    assert r.status_code == 204, r.text
    fila = _fila("g-pend")
    assert fila["Observaciones"] == "Llamar antes"
    assert fila["Estado"] == "pendiente"
    assert fila["AsignadoAId"] == tecnico.id
    assert (fila["ResueltaEn"], fila["ResueltaPorId"]) == (None, None)


def test_editar_resuelta_sigue_cambiando_la_solucion(
    make_usuario: HacerUsuario,
) -> None:
    tecnico = make_usuario("Tecnico")
    hecha = _crear(tecnico, "g-res")
    r = client.put(
        f"/api/atenciones/{hecha}",
        json={"solucion": "Cambio de fuente"},
        headers=_auth(tecnico),
    )
    assert r.status_code == 204, r.text
    assert _fila("g-res")["Solucion"] == "Cambio de fuente"


def test_eliminar_pendiente_escalada_es_409(make_usuario: HacerUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    pend = _crear(tecnico, "g-lab", estado="pendiente")
    with SessionLocal() as db:
        lab = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.atenciones (descripcion) "
                    + "values (:d) returning id"
                ),
                {"d": f"{MARK}lab"},
            ).scalar_one(),
        )
        _ = db.execute(
            text('update "Atenciones" set "AtencionLabId" = :lab where "Id" = :id'),
            {"lab": lab, "id": pend},
        )
        db.commit()
    try:
        r = client.delete(f"/api/atenciones/{pend}", headers=_auth(tecnico))
        assert r.status_code == 409, r.text
        assert _fila("g-lab")["AtencionLabId"] == lab
    finally:
        with SessionLocal() as db:
            _ = db.execute(
                text('delete from "Atenciones" where "Id" = :id'), {"id": pend}
            )
            _ = db.execute(
                text("delete from horarios.atenciones where id = :id"), {"id": lab}
            )
            db.commit()

    otra = _crear(tecnico, "g-sin-lab", estado="pendiente")
    r = client.delete(f"/api/atenciones/{otra}", headers=_auth(tecnico))
    assert r.status_code == 204, r.text

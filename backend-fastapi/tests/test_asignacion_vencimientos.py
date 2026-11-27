"""Expirations tracking (migration 0043, routers/asignacion/vencimientos.py).

- CRUD of items (licencia, certificado, garantia, contrato, dominio, otro),
  renewal with history, archive/unarchive, delete only without renewals;
- urgency buckets by La Paz date: vencido, en_7, en_15, en_30, mas_adelante;
- module `vencimientos`: Jefe editar, everyone else sin_acceso (403), a
  per-user exception grants access;
- bell warnings: reading `/avisos` (or the count) warns the reader once per
  item, expiry date and window (30/15/7 days, expired).
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, date, datetime, timedelta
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
URL = f"{API}/vencimientos"
DOMAIN = "test-asignacion-vencimientos.local"
PREFIX = "zzvenc-"

MakeUsuario = Callable[..., Usuario]


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


def _limpiar_items() -> None:
    with SessionLocal() as db:
        ids = list(
            db.execute(
                text(
                    "select id from horarios.vencimientos where nombre like :p || '%'"
                ),
                {"p": PREFIX},
            ).scalars()
        )
        if ids:
            params = {"ids": ids}
            db.execute(
                text(
                    "delete from horarios.vencimientos_renovaciones"
                    " where vencimiento_id = any(:ids)"
                ),
                params,
            )
            db.execute(
                text("delete from horarios.vencimientos where id = any(:ids)"), params
            )
            db.execute(
                text(
                    "delete from horarios.auditoria_catalogos where tabla = 'vencimientos'"
                    " and registro = any(:r)"
                ),
                {"r": [str(i) for i in ids]},
            )
        db.commit()


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    created: list[int] = []
    _limpiar_items()

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prueba {role}",
                role=role,
                can_view_dashboard=False,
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

    _limpiar_items()
    with SessionLocal() as db:
        for uid in created:
            params = {"uid": uid}
            db.execute(
                text("delete from horarios.permisos_usuario where usuario_id = :uid"),
                params,
            )
            db.execute(
                text("delete from horarios.perfiles where usuario_id = :uid"), params
            )
            db.execute(text('delete from "Usuarios" where "Id" = :uid'), params)
        db.commit()


def _override(usuario: Usuario, nivel: str) -> None:
    with SessionLocal() as db:
        db.execute(
            text(
                "insert into horarios.permisos_usuario (usuario_id, modulo, nivel)"
                " values (:u, 'vencimientos', :n)"
                " on conflict (usuario_id, modulo) do update set nivel = excluded.nivel"
            ),
            {"u": usuario.id, "n": nivel},
        )
        db.commit()


def _hoy() -> date:
    with SessionLocal() as db:
        return db.execute(
            text("select (now() at time zone 'America/La_Paz')::date")
        ).scalar_one()


def _crear(usuario: Usuario, nombre: str, dias: int, **extra) -> dict:
    body = {
        "tipo": "licencia",
        "nombre": f"{PREFIX}{nombre}",
        "fecha_vencimiento": (_hoy() + timedelta(days=dias)).isoformat(),
        **extra,
    }
    r = client.post(URL, json=body, headers=_auth(usuario))
    assert r.status_code == 201, r.text
    return r.json()


def _avisos_vencimiento(usuario: Usuario) -> list[dict]:
    r = client.get(f"{API}/avisos", params={"limite": 100}, headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return [a for a in r.json() if a["tipo"] == "vencimiento"]


# --- module and permissions -----------------------------------------------------


def test_me_includes_vencimientos_module(make_usuario: MakeUsuario) -> None:
    jefe = client.get(f"{API}/me", headers=_auth(make_usuario("Jefe"))).json()
    assert jefe["permisos"]["vencimientos"] == "editar"
    assert len(jefe["permisos"]) == 20  # 0060 dropped novedades
    for role in ("Encargado", "Auxiliar", "Tecnico", "Decano"):
        me = client.get(f"{API}/me", headers=_auth(make_usuario(role))).json()
        assert me["permisos"]["vencimientos"] == "sin_acceso", role


@pytest.mark.parametrize("role", ["Encargado", "Auxiliar", "Tecnico"])
def test_other_roles_get_403(role: str, make_usuario: MakeUsuario) -> None:
    item = _crear(make_usuario("Jefe"), "antivirus", 40)
    h = _auth(make_usuario(role))
    assert client.get(URL, headers=h).status_code == 403
    assert client.get(f"{URL}/proximos", headers=h).status_code == 403
    assert client.get(f"{URL}/{item['id']}", headers=h).status_code == 403
    body = {"tipo": "otro", "nombre": f"{PREFIX}x", "fecha_vencimiento": "2030-01-01"}
    assert client.post(URL, json=body, headers=h).status_code == 403
    r = client.post(
        f"{URL}/{item['id']}/renovar", json={"fecha_nueva": "2031-01-01"}, headers=h
    )
    assert r.status_code == 403


def test_exception_grants_access(make_usuario: MakeUsuario) -> None:
    _crear(make_usuario("Jefe"), "office", 40)
    enc = make_usuario("Encargado")
    h = _auth(enc)
    _override(enc, "ver")
    assert client.get(URL, headers=h).status_code == 200
    body = {"tipo": "otro", "nombre": f"{PREFIX}x", "fecha_vencimiento": "2030-01-01"}
    assert client.post(URL, json=body, headers=h).status_code == 403
    _override(enc, "editar")
    assert client.post(URL, json=body, headers=h).status_code == 201


# --- CRUD, renewal, archive ------------------------------------------------------


def test_crud_renew_and_history(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    h = _auth(jefe)
    item = _crear(
        jefe,
        "fortigate",
        20,
        tipo="contrato",
        proveedor="Fortinet",
        costo=1500.5,
        responsable_id=jefe.id,
        notas="Soporte anual",
        renovacion_automatica=True,
    )
    assert item["tipo"] == "contrato" and item["proveedor"] == "Fortinet"
    assert item["moneda"] == "BOB" and float(item["costo"]) == 1500.5
    assert item["responsable"] == "Prueba Jefe"
    assert item["dias_restantes"] == 20 and item["tramo"] == "en_30"
    assert item["archivado"] is False and item["renovaciones"] == []

    r = client.put(
        f"{URL}/{item['id']}",
        json={
            **{k: item[k] for k in ("tipo", "nombre", "fecha_vencimiento")},
            "proveedor": "Fortinet Bolivia",
            "moneda": "USD",
        },
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["proveedor"] == "Fortinet Bolivia" and r.json()["moneda"] == "USD"
    assert r.json()["responsable_id"] is None

    anterior = item["fecha_vencimiento"]
    nueva = (_hoy() + timedelta(days=385)).isoformat()
    # The new date must be after the current one
    r = client.post(
        f"{URL}/{item['id']}/renovar", json={"fecha_nueva": anterior}, headers=h
    )
    assert r.status_code == 422, r.text
    r = client.post(
        f"{URL}/{item['id']}/renovar",
        json={"fecha_nueva": nueva, "costo": 1600, "nota": "Renovado 1 año"},
        headers=h,
    )
    assert r.status_code == 200, r.text
    renovado = r.json()
    assert renovado["fecha_vencimiento"] == nueva
    assert float(renovado["costo"]) == 1600 and renovado["tramo"] == "mas_adelante"
    [hist] = renovado["renovaciones"]
    assert hist["fecha_anterior"] == anterior and hist["fecha_nueva"] == nueva
    assert float(hist["costo"]) == 1600 and hist["nota"] == "Renovado 1 año"
    assert hist["renovado_por"] == "Prueba Jefe"
    assert client.get(f"{URL}/{item['id']}", headers=h).json()["renovaciones"] == [hist]

    # With renewals it cannot be deleted, only archived
    assert client.delete(f"{URL}/{item['id']}", headers=h).status_code == 409
    r = client.post(f"{URL}/{item['id']}/archivar", headers=h)
    assert r.status_code == 200 and r.json()["archivado"] is True
    assert item["id"] not in [v["id"] for v in client.get(URL, headers=h).json()]
    archivados = client.get(URL, params={"estado": "archivado"}, headers=h).json()
    assert [v["id"] for v in archivados] == [item["id"]]
    r = client.post(f"{URL}/{item['id']}/desarchivar", headers=h)
    assert r.status_code == 200 and r.json()["archivado"] is False

    otro = _crear(jefe, "dominio", 100, tipo="dominio")
    assert client.delete(f"{URL}/{otro['id']}", headers=h).status_code == 204
    assert client.get(f"{URL}/{otro['id']}", headers=h).status_code == 404

    with SessionLocal() as db:
        acciones = (
            db.execute(
                text(
                    "select accion from horarios.auditoria_catalogos"
                    " where tabla = 'vencimientos' and registro = :r order by id"
                ),
                {"r": str(item["id"])},
            )
            .scalars()
            .all()
        )
    assert acciones[0] == "insert" and "update" in acciones


def test_validation(make_usuario: MakeUsuario) -> None:
    h = _auth(make_usuario("Jefe"))
    base = {
        "tipo": "licencia",
        "nombre": f"{PREFIX}x",
        "fecha_vencimiento": "2030-01-01",
    }
    assert (
        client.post(URL, json={**base, "tipo": "vehiculo"}, headers=h).status_code
        == 422
    )
    assert client.post(URL, json={**base, "nombre": "  "}, headers=h).status_code == 422
    assert client.post(URL, json={**base, "costo": -1}, headers=h).status_code == 422
    assert client.post(URL, json={**base, "moneda": "bs"}, headers=h).status_code == 422
    assert client.get(f"{URL}/999999999", headers=h).status_code == 404


def test_list_filters(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    h = _auth(jefe)
    _crear(jefe, "Windows Server", 50, proveedor="Microsoft")
    cert = _crear(jefe, "ssl upds.edu.bo", 10, tipo="certificado", proveedor="Sectigo")
    nombres = [v["nombre"] for v in client.get(URL, headers=h).json()]
    # Ordered by expiry date
    assert nombres == [f"{PREFIX}ssl upds.edu.bo", f"{PREFIX}Windows Server"]
    r = client.get(URL, params={"tipo": "certificado"}, headers=h).json()
    assert [v["id"] for v in r] == [cert["id"]]
    r = client.get(URL, params={"q": "sectígo"}, headers=h).json()
    assert [v["id"] for v in r] == [cert["id"]]
    assert len(client.get(URL, params={"estado": "todos"}, headers=h).json()) == 2


def test_proximos_buckets(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    h = _auth(jefe)
    for nombre, dias in (
        ("a", -3),
        ("b", 0),
        ("c", 7),
        ("d", 8),
        ("e", 15),
        ("f", 16),
        ("g", 30),
        ("h", 31),
    ):
        _crear(jefe, nombre, dias)
    archivado = _crear(jefe, "z", 2)
    client.post(f"{URL}/{archivado['id']}/archivar", headers=h)

    tramos = {
        v["nombre"][len(PREFIX) :]: v["tramo"]
        for v in client.get(URL, headers=h).json()
    }
    assert tramos == {
        "a": "vencido",
        "b": "en_7",
        "c": "en_7",
        "d": "en_15",
        "e": "en_15",
        "f": "en_30",
        "g": "en_30",
        "h": "mas_adelante",
    }
    r = client.get(f"{URL}/proximos", params={"limite": 3}, headers=h)
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["conteo"] == {"vencido": 1, "en_7": 2, "en_15": 2, "en_30": 2}
    assert [v["nombre"][len(PREFIX) :] for v in data["items"]] == ["b", "c", "d"]
    assert data["items"][0]["dias_restantes"] == 0
    data = client.get(f"{URL}/proximos", params={"dias": 7}, headers=h).json()
    assert [v["nombre"][len(PREFIX) :] for v in data["items"]] == ["b", "c"]


def test_responsables_lists_active_users(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    r = client.get(f"{URL}/responsables", headers=_auth(jefe))
    assert r.status_code == 200, r.text
    assert {"id": jefe.id, "nombre": "Prueba Jefe"} in r.json()


# --- warnings in the bell ----------------------------------------------------------


def test_warnings_once_per_window(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    h = _auth(jefe)
    vencido = _crear(jefe, "vencido", -2)
    siete = _crear(jefe, "siete", 5, proveedor="Sectigo")
    quince = _crear(jefe, "quince", 12)
    treinta = _crear(jefe, "treinta", 25)
    _crear(jefe, "lejos", 60)
    archivado = _crear(jefe, "archivado", 3)
    client.post(f"{URL}/{archivado['id']}/archivar", headers=h)

    # The bell count triggers the warnings too
    assert client.get(f"{API}/avisos/conteo", headers=h).json()["no_leidos"] == 4
    avisos = _avisos_vencimiento(jefe)
    assert len(avisos) == 4
    # Each warning links to its item (that link also closes stale warnings)
    assert {a["enlace"] for a in avisos} == {
        f"/vencimientos?id={v['id']}" for v in (vencido, siete, quince, treinta)
    }
    titulos = " | ".join(a["titulo"] for a in avisos)
    assert "Vencido el" in titulos and "Vence en 5 días" in titulos
    assert f"{PREFIX}siete — Sectigo" in titulos
    # Reading again does not repeat them
    assert len(_avisos_vencimiento(jefe)) == 4

    # Entering a tighter window warns again; staying in it does not
    body = {k: treinta[k] for k in ("tipo", "nombre")}
    body["fecha_vencimiento"] = (_hoy() + timedelta(days=6)).isoformat()
    assert client.put(f"{URL}/{treinta['id']}", json=body, headers=h).status_code == 200
    assert len(_avisos_vencimiento(jefe)) == 5
    # A renewal starts a new cycle for the new date
    nueva = (_hoy() + timedelta(days=20)).isoformat()
    r = client.post(
        f"{URL}/{siete['id']}/renovar", json={"fecha_nueva": nueva}, headers=h
    )
    assert r.status_code == 200, r.text
    assert len(_avisos_vencimiento(jefe)) == 6
    # Renewing far ahead: no warning
    lejos = (_hoy() + timedelta(days=400)).isoformat()
    client.post(
        f"{URL}/{vencido['id']}/renovar", json={"fecha_nueva": lejos}, headers=h
    )
    assert len(_avisos_vencimiento(jefe)) == 6

    # Without the module: no warnings; with an exception: warned
    enc = make_usuario("Encargado")
    assert _avisos_vencimiento(enc) == []
    _override(enc, "ver")
    assert len(_avisos_vencimiento(enc)) == 3


def _no_leidos(usuario: Usuario, item: dict) -> list[dict]:
    """Unread warnings of `usuario` about `item`."""
    enlace = f"/vencimientos?id={item['id']}"
    return [
        a
        for a in _avisos_vencimiento(usuario)
        if a["enlace"] == enlace and not a["leido"]
    ]


def test_stale_warnings_are_marked_read(make_usuario: MakeUsuario) -> None:
    jefe, otro = make_usuario("Jefe"), make_usuario("Jefe")
    h = _auth(jefe)
    renovado = _crear(jefe, "renovado", 5)
    archivado = _crear(jefe, "archivado", 5)
    movido = _crear(jefe, "movido", 5)
    editado = _crear(jefe, "editado", 5)
    borrado = _crear(jefe, "borrado", 5)
    for usuario in (jefe, otro):
        assert client.get(f"{API}/avisos/conteo", headers=_auth(usuario)).json() == {
            "no_leidos": 5
        }

    # Renewal: the old warning is read for everyone; the new date warns again (30 days)
    nueva = (_hoy() + timedelta(days=20)).isoformat()
    r = client.post(
        f"{URL}/{renovado['id']}/renovar", json={"fecha_nueva": nueva}, headers=h
    )
    assert r.status_code == 200, r.text
    for usuario in (jefe, otro):
        [nuevo] = _no_leidos(usuario, renovado)
        assert "Vence en 20 días" in nuevo["titulo"]

    # Archive: read; unarchive with the same date warns again
    client.post(f"{URL}/{archivado['id']}/archivar", headers=h)
    assert _no_leidos(otro, archivado) == []
    client.post(f"{URL}/{archivado['id']}/desarchivar", headers=h)
    assert len(_no_leidos(otro, archivado)) == 1

    # PUT: only a new expiry date closes the warnings
    body = {k: editado[k] for k in ("tipo", "nombre", "fecha_vencimiento")}
    r = client.put(f"{URL}/{editado['id']}", json={**body, "notas": "x"}, headers=h)
    assert r.status_code == 200, r.text
    assert len(_no_leidos(otro, editado)) == 1
    body = {k: movido[k] for k in ("tipo", "nombre")}
    body["fecha_vencimiento"] = (_hoy() + timedelta(days=100)).isoformat()
    assert client.put(f"{URL}/{movido['id']}", json=body, headers=h).status_code == 200
    assert _no_leidos(otro, movido) == []

    # Delete: read too
    assert client.delete(f"{URL}/{borrado['id']}", headers=h).status_code == 204
    assert _no_leidos(otro, borrado) == []
    assert client.get(f"{API}/avisos/conteo", headers=_auth(otro)).json() == {
        "no_leidos": 3
    }

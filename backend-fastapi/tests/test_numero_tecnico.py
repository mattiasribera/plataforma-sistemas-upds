"""numero_tecnico: each técnico's own running ticket number (migration 0063).

The number is stored, assigned by the database on insert from a per-técnico
counter, so it never changes and is never reused, even after a delete.
"""

import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app

UID_ADMIN = 1
UID_JEFE = 8
MARK = "TEST-NUMTEC-"

client = TestClient(app)

EMAILS = {
    1: "rodrigo.saavedra@demo.upds.test",
    8: "julio.mamani@demo.upds.test",
}
_tokens: dict[int, str] = {}


def h(uid: int) -> dict[str, str]:
    if uid not in _tokens:
        r = client.post(
            "/api/auth/login",
            json={"email": EMAILS[uid], "password": os.environ["SEED_PASSWORD"]},
        )
        assert r.status_code == 200, r.text
        _tokens[uid] = r.json()["token"]
    return {"Authorization": f"Bearer {_tokens[uid]}"}


def _item(descripcion: str) -> dict[str, object]:
    return {
        "area_solicitante": "Administrativos",
        "medio_solicitud": "Interno",
        "usuario_solicitante": "ADM",
        "categoria": "Hardware",
        "descripcion": descripcion,
        "solucion": "Reinicio",
    }


def _crear(uid: int, *descripciones: str) -> list[dict[str, object]]:
    """Create through the batch endpoint and return the new rows, oldest first."""
    r = client.post(
        "/api/atenciones/batch",
        json={"atenciones": [_item(f"{MARK}{d}") for d in descripciones]},
        headers=h(uid),
    )
    assert r.status_code == 200, r.text
    todas = client.get("/api/atenciones", headers=h(UID_JEFE)).json()
    nuevas = [
        a
        for a in todas
        if a["usuario_id"] == uid
        and a["descripcion"] in {f"{MARK}{d}" for d in descripciones}
    ]
    assert len(nuevas) == len(descripciones)
    return sorted(nuevas, key=lambda a: a["id"])


def _ultimo(uid: int) -> int:
    with SessionLocal() as db:
        return db.execute(
            text(
                'select coalesce((select "Ultimo" from "ContadoresTecnico" '
                'where "UsuarioId" = :u), 0)'
            ),
            {"u": uid},
        ).scalar_one()


@pytest.fixture(autouse=True)
def limpiar():
    yield
    todas = client.get("/api/atenciones", headers=h(UID_JEFE)).json()
    for a in todas:
        if a["descripcion"].startswith(MARK):
            client.delete(f"/api/atenciones/{a['id']}", headers=h(a["usuario_id"]))


def test_nuevas_siguen_la_numeracion_del_tecnico():
    antes = _ultimo(UID_ADMIN)
    a, b = _crear(UID_ADMIN, "a", "b")
    assert (a["numero_tecnico"], b["numero_tecnico"]) == (antes + 1, antes + 2)


def test_cada_tecnico_tiene_su_propia_numeracion():
    antes_m, antes_j = _ultimo(UID_ADMIN), _ultimo(UID_JEFE)
    (j,) = _crear(UID_JEFE, "jefe")
    (m,) = _crear(UID_ADMIN, "admin")
    assert j["numero_tecnico"] == antes_j + 1
    assert m["numero_tecnico"] == antes_m + 1


def test_borrar_no_renumera_ni_reutiliza():
    a, b = _crear(UID_ADMIN, "x", "y")
    r = client.delete(f"/api/atenciones/{a['id']}", headers=h(UID_ADMIN))
    assert r.status_code == 204
    r = client.delete(f"/api/atenciones/{b['id']}", headers=h(UID_ADMIN))
    assert r.status_code == 204
    (c,) = _crear(UID_ADMIN, "z")
    # b's number is gone for good: a printed ticket never points to another one
    assert c["numero_tecnico"] == int(str(b["numero_tecnico"])) + 1


def test_el_numero_viaja_en_lista_pagina_y_detalle():
    (a,) = _crear(UID_ADMIN, "detalle")
    pagina = client.get(
        "/api/atenciones/pagina", params={"q": f"{MARK}detalle"}, headers=h(UID_ADMIN)
    )
    assert pagina.status_code == 200, pagina.text
    items = [i for i in pagina.json()["items"] if i["id"] == a["id"]]
    assert items and items[0]["numero_tecnico"] == a["numero_tecnico"]
    r = client.put(
        f"/api/atenciones/{a['id']}",
        json={"observaciones": "editada"},
        headers=h(UID_ADMIN),
    )
    assert r.status_code == 204, r.text
    todas = client.get("/api/atenciones", headers=h(UID_ADMIN)).json()
    editada = next(i for i in todas if i["id"] == a["id"])
    assert editada["numero_tecnico"] == a["numero_tecnico"]


def test_todas_las_atenciones_tienen_numero_unico_por_tecnico():
    with SessionLocal() as db:
        sin_numero = db.execute(
            text('select count(*) from "Atenciones" where "NumeroTecnico" is null')
        ).scalar_one()
        repetidos = db.execute(
            text(
                'select count(*) from (select 1 from "Atenciones" '
                'group by "UsuarioId", "NumeroTecnico" having count(*) > 1) d'
            )
        ).scalar_one()
    assert (sin_numero, repetidos) == (0, 0)

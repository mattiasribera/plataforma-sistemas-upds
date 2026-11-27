"""Ficha de PC: full state history, inventory fields and the PC page endpoint.

- P1: `horarios.pc_estado_historial` gets one row per state change, whatever path
  made it (croquis RPC, correctivo ticket, baja request approval, insert), filled
  by a trigger on `ambiente_pcs`, plus a backfill (`origen = 'migrado'`).
- P2: inventory columns on `ambiente_pcs` (asset tag unique when present, serial,
  brand, model, monitor, peripherals, purchase/warranty dates, MAC, IP), edited
  with the same OPERAR rule as the PC specs.
- P3: `GET /ambiente-pcs/{id}/ficha` returns the PC, its software and one merged
  timeline (attentions, state changes, software marks, baja requests), newest
  first and paginated; read access is VER.
Every row the tests create is tagged (lab code prefix) and removed at teardown.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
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
DOMAIN = "test-ficha-pc.local"
PREFIX = "ZZFP-"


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
    return r.json()["perfil_id"]


def _cleanup() -> None:
    labs = "select id from horarios.ambientes where codigo like :p"
    pcs = f"select id from horarios.ambiente_pcs where ambiente_id in ({labs})"
    params = {"p": f"{PREFIX}%"}
    with SessionLocal() as db:
        db.execute(
            text(f"delete from horarios.solicitudes_baja where pc_id in ({pcs})"),
            params,
        )
        db.execute(
            text(f"delete from horarios.pc_software where pc_id in ({pcs})"), params
        )
        for table in ("atenciones", "ambiente_pcs"):
            db.execute(
                text(f"delete from horarios.{table} where ambiente_id in ({labs})"),
                params,
            )
        db.execute(text("delete from horarios.ambientes where codigo like :p"), params)
        db.execute(text("delete from horarios.software where nombre like :p"), params)
        db.execute(text("delete from horarios.fallas_pc where nombre like :p"), params)
        db.commit()


@pytest.fixture
def make_usuario() -> Iterator[Callable[..., Usuario]]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prueba {role}",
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

    _cleanup()
    with SessionLocal() as db:
        for uid in created:
            db.execute(
                text("delete from horarios.perfiles where usuario_id = :uid"),
                {"uid": uid},
            )
            db.execute(text('delete from "Usuarios" where "Id" = :uid'), {"uid": uid})
        db.commit()


@pytest.fixture
def lab(make_usuario) -> dict:
    """A test laboratory with two active PCs, plus auxiliar/encargado/invitado."""
    codigo = f"{PREFIX}{uuid4().hex[:6]}"
    with SessionLocal() as db:
        lab_id = db.execute(
            text(
                "insert into horarios.ambientes (codigo, nombre)"
                " values (:c, 'Lab de prueba') returning id"
            ),
            {"c": codigo},
        ).scalar_one()
        pcs = [
            db.execute(
                text(
                    "insert into horarios.ambiente_pcs (ambiente_id, etiqueta, orden)"
                    " values (:a, :e, :o) returning id"
                ),
                {"a": lab_id, "e": f"PC-{n}", "o": n},
            ).scalar_one()
            for n in (1, 2)
        ]
        db.commit()
    return {
        "id": lab_id,
        "codigo": codigo,
        "pcs": pcs,
        "aux": make_usuario("Auxiliar"),
        "enc": make_usuario("Encargado"),
        "inv": make_usuario("Invitado"),
    }


def _historial(pc_id: int) -> list[dict]:
    with SessionLocal() as db:
        return [
            dict(r)
            for r in db.execute(
                text(
                    "select * from horarios.pc_estado_historial"
                    " where pc_id = :id order by en, id"
                ),
                {"id": pc_id},
            ).mappings()
        ]


def _cambios(pc_id: int) -> list[dict]:
    """History rows that are real transitions (the insert row has no before)."""
    return [h for h in _historial(pc_id) if h["origen"] != "alta"]


# --- P1: state history -----------------------------------------------------------


def test_new_pc_starts_its_history_with_an_alta_row(lab) -> None:
    filas = _historial(lab["pcs"][0])
    assert [(f["origen"], f["estado_anterior"], f["estado_nuevo"]) for f in filas] == [
        ("alta", None, "operativa")
    ]


def test_croquis_state_change_is_recorded_with_its_ticket(lab) -> None:
    aux = lab["aux"]
    pc = lab["pcs"][0]
    body = {"ids": [pc], "estado": "inactiva", "detalle": "sin teclado"}
    r = client.post(f"{API}/ambiente-pcs/estado", json=body, headers=_auth(aux))
    assert r.status_code == 200, r.text

    (fila,) = _cambios(pc)
    assert fila["estado_anterior"] == "operativa"
    assert fila["estado_nuevo"] == "inactiva"
    assert fila["detalle"] == "sin teclado"
    assert str(fila["por"]) == _perfil_id(aux)
    assert fila["origen"] == "manual"
    with SessionLocal() as db:
        tipo = db.execute(
            text("select tipo from horarios.atenciones where id = :id"),
            {"id": fila["atencion_id"]},
        ).scalar_one()
    assert tipo == "cambio_estado"

    # Without a ticket the change is still recorded, just not linked.
    body = {"ids": [pc], "estado": "operativa", "detalle": "teclado nuevo"}
    body["ticket"] = False
    r = client.post(f"{API}/ambiente-pcs/estado", json=body, headers=_auth(aux))
    assert r.status_code == 200, r.text
    ultima = _cambios(pc)[-1]
    assert (ultima["estado_anterior"], ultima["estado_nuevo"]) == (
        "inactiva",
        "operativa",
    )
    assert ultima["origen"] == "manual"
    assert ultima["atencion_id"] is None


def test_correctivo_ticket_state_change_is_recorded_as_ticket(lab) -> None:
    aux, enc = lab["aux"], lab["enc"]
    falla = {"nombre": f"{PREFIX}fuente", "categoria": "hardware", "orden": 1}
    falla_id = client.post(f"{API}/fallas-pc", json=falla, headers=_auth(enc)).json()[
        "id"
    ]
    pc = lab["pcs"][1]
    ficha = {
        "pc_id": pc,
        "fallas": [falla_id],
        "diagnostico": "no enciende",
        "correccion": "",
        "estado_final": "mantenimiento",
    }
    body = {"fichas": [ficha], "colaboradores": [], "prioridad": 2}
    r = client.post(f"{API}/reparaciones", json=body, headers=_auth(aux))
    assert r.status_code == 200, r.text

    (fila,) = _cambios(pc)
    assert (fila["estado_anterior"], fila["estado_nuevo"]) == (
        "operativa",
        "mantenimiento",
    )
    assert fila["origen"] == "ticket"
    assert fila["atencion_id"] is not None
    assert fila["detalle"] == "no enciende"

    # A repair that leaves the PC as it was adds no history row.
    ficha["estado_final"] = "mantenimiento"
    r = client.post(f"{API}/reparaciones", json=body, headers=_auth(aux))
    assert r.status_code == 200, r.text
    assert len(_cambios(pc)) == 1


def test_baja_request_approval_is_recorded_as_baja(lab) -> None:
    aux, enc = lab["aux"], lab["enc"]
    pc = lab["pcs"][0]
    r = client.post(
        f"{API}/solicitudes-baja",
        json=[{"pc_id": pc, "motivo": "placa quemada"}],
        headers=_auth(aux),
    )
    assert r.status_code == 201, r.text
    solicitud_id = r.json()[0]["id"]
    r = client.post(
        f"{API}/solicitudes-baja/{solicitud_id}/resolver",
        json={"aprobar": True, "respuesta": None},
        headers=_auth(enc),
    )
    assert r.status_code == 200, r.text

    (fila,) = _cambios(pc)
    assert (fila["estado_anterior"], fila["estado_nuevo"]) == ("operativa", "baja")
    assert fila["origen"] == "baja"
    assert fila["solicitud_baja_id"] == solicitud_id
    assert fila["detalle"] == "placa quemada"
    assert str(fila["por"]) == _perfil_id(enc)


def test_refused_direct_update_leaves_no_history(lab) -> None:
    pc = lab["pcs"][0]
    r = client.patch(
        f"{API}/ambiente-pcs/{pc}",
        json={"estado": "inactiva"},
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 422, r.text
    assert _cambios(pc) == []


def test_every_existing_pc_has_history() -> None:
    """The backfill gave every PC that predates the trigger a 'migrado' row."""
    with SessionLocal() as db:
        sin_historial = db.execute(
            text(
                "select count(*) from horarios.ambiente_pcs p where not exists"
                " (select 1 from horarios.pc_estado_historial h where h.pc_id = p.id)"
            )
        ).scalar_one()
    assert sin_historial == 0


# --- P2: inventory fields --------------------------------------------------------

INVENTARIO = {
    "codigo_activo": "UPDS-000123",
    "numero_serie": "SN-ABC-987",
    "marca": "Dell",
    "modelo": "OptiPlex 7090",
    "monitor": "Dell P2219H 22in",
    "perifericos": "Teclado y mouse Logitech",
    "fecha_compra": "2023-02-15",
    "garantia_hasta": "2026-02-15",
    "mac": "A4:BB:6D:01:02:0F",
    "ip": "10.10.4.21",
}


def _codigo_unico() -> str:
    return f"{PREFIX}{uuid4().hex[:8]}"


def test_operar_edits_inventory_and_it_is_listed(lab) -> None:
    pc = lab["pcs"][0]
    datos = {**INVENTARIO, "codigo_activo": _codigo_unico()}
    r = client.patch(f"{API}/ambiente-pcs/{pc}", json=datos, headers=_auth(lab["inv"]))
    assert r.status_code == 403, r.text
    r = client.patch(f"{API}/ambiente-pcs/{pc}", json=datos, headers=_auth(lab["aux"]))
    assert r.status_code == 200, r.text
    assert {k: r.json()[k] for k in datos} == datos

    listado = client.get(
        f"{API}/ambiente-pcs",
        params={"ambiente_id": lab["id"]},
        headers=_auth(lab["aux"]),
    ).json()
    (fila,) = [p for p in listado if p["id"] == pc]
    assert fila["marca"] == "Dell" and fila["fecha_compra"] == "2023-02-15"


def test_blank_inventory_text_is_stored_as_null(lab) -> None:
    pc = lab["pcs"][0]
    r = client.patch(
        f"{API}/ambiente-pcs/{pc}",
        json={"codigo_activo": "  ", "marca": ""},
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["codigo_activo"] is None and r.json()["marca"] is None


def test_asset_code_is_unique_when_present(lab) -> None:
    pc1, pc2 = lab["pcs"]
    aux = _auth(lab["aux"])
    codigo = _codigo_unico()
    r = client.patch(
        f"{API}/ambiente-pcs/{pc1}", json={"codigo_activo": codigo}, headers=aux
    )
    assert r.status_code == 200, r.text
    r = client.patch(
        f"{API}/ambiente-pcs/{pc2}", json={"codigo_activo": codigo}, headers=aux
    )
    assert r.status_code == 409, r.text
    # Several PCs without an asset code are fine.
    for pc in (pc1, pc2):
        r = client.patch(
            f"{API}/ambiente-pcs/{pc}", json={"codigo_activo": None}, headers=aux
        )
        assert r.status_code == 200, r.text


@pytest.mark.parametrize(
    "cambio",
    [
        {"numero_serie": "x" * 61},
        {"marca": "x" * 61},
        {"perifericos": "x" * 301},
        {"mac": "no-es-una-mac"},
        {"ip": "999.1.1.1"},
        {"fecha_compra": "2024-05-01", "garantia_hasta": "2024-04-30"},
    ],
)
def test_inventory_values_are_checked(lab, cambio: dict) -> None:
    r = client.patch(
        f"{API}/ambiente-pcs/{lab['pcs'][0]}", json=cambio, headers=_auth(lab["aux"])
    )
    assert r.status_code == 422, r.text


# --- P3: ficha endpoint ----------------------------------------------------------


def _ficha(usuario: Usuario, pc_id: int, **params) -> dict:
    r = client.get(
        f"{API}/ambiente-pcs/{pc_id}/ficha", params=params, headers=_auth(usuario)
    )
    assert r.status_code == 200, r.text
    return r.json()


def _historia_completa(lab: dict) -> int:
    """One attention, one state change, one software mark and one baja request."""
    aux, enc = lab["aux"], lab["enc"]
    pc = lab["pcs"][0]
    ticket = {
        "ambiente_id": lab["id"],
        "pc_id": pc,
        "tipo": "docente",
        "descripcion": f"{PREFIX}no prende el monitor",
        "estado": "pendiente",
    }
    r = client.post(f"{API}/atenciones", json=[ticket], headers=_auth(aux))
    assert r.status_code == 201, r.text

    r = client.post(
        f"{API}/software",
        json={"nombre": f"{PREFIX}LibreOffice"},
        headers=_auth(enc),
    )
    assert r.status_code == 201, r.text
    sw = r.json()["id"]
    r = client.put(
        f"{API}/ambientes/{lab['id']}/software",
        json={"software_ids": [sw]},
        headers=_auth(enc),
    )
    assert r.status_code == 200, r.text
    r = client.put(
        f"{API}/ambiente-pcs/{pc}/software/{sw}",
        json={"estado": "instalado"},
        headers=_auth(aux),
    )
    assert r.status_code == 200, r.text

    body = {
        "ids": [pc],
        "estado": "inactiva",
        "detalle": "sin teclado",
        "ticket": False,
    }
    r = client.post(f"{API}/ambiente-pcs/estado", json=body, headers=_auth(aux))
    assert r.status_code == 200, r.text

    r = client.post(
        f"{API}/solicitudes-baja",
        json=[{"pc_id": pc, "motivo": "placa quemada"}],
        headers=_auth(aux),
    )
    assert r.status_code == 201, r.text
    return pc


def test_ficha_needs_ver_and_an_existing_pc(lab) -> None:
    url = f"{API}/ambiente-pcs/{lab['pcs'][0]}/ficha"
    assert client.get(url).status_code == 401
    assert client.get(url, headers=_auth(lab["inv"])).status_code == 403
    r = client.get(f"{API}/ambiente-pcs/0/ficha", headers=_auth(lab["aux"]))
    assert r.status_code == 404


def test_ficha_returns_pc_software_and_merged_timeline(lab) -> None:
    pc = _historia_completa(lab)
    ficha = _ficha(lab["aux"], pc)

    assert ficha["pc"]["id"] == pc
    assert ficha["pc"]["etiqueta"] == "PC-1"
    assert ficha["pc"]["estado"] == "inactiva"
    assert ficha["pc"]["ambiente"]["codigo"] == lab["codigo"]
    assert "codigo_activo" in ficha["pc"]
    assert [(s["nombre"], s["estado"]) for s in ficha["software"]] == [
        (f"{PREFIX}LibreOffice", "instalado")
    ]

    linea = ficha["linea"]
    tipos = [e["tipo"] for e in linea["items"]]
    # Newest first: baja request, state change, software mark (+ its 'programas'
    # attention), the first attention, and the 'alta' state row at the bottom.
    assert tipos[0] == "baja"
    assert tipos[1] == "estado"
    assert {"atencion", "software"} <= set(tipos)
    assert tipos[-1] == "estado" and linea["items"][-1]["subtipo"] == "alta"
    fechas = [e["en"] for e in linea["items"]]
    assert fechas == sorted(fechas, reverse=True)
    assert linea["total"] == len(tipos)
    assert ficha["conteos"]["estado"] == 2 and ficha["conteos"]["baja"] == 1

    cambio = linea["items"][1]
    assert cambio["estado_anterior"] == "operativa"
    assert cambio["estado_nuevo"] == "inactiva"
    assert cambio["detalle"] == "sin teclado"
    assert cambio["por"] == "Prueba Auxiliar"


def test_ficha_timeline_filters_by_type_and_paginates(lab) -> None:
    pc = _historia_completa(lab)
    solo_estado = _ficha(lab["aux"], pc, tipo="estado")["linea"]
    assert {e["tipo"] for e in solo_estado["items"]} == {"estado"}
    assert solo_estado["total"] == 2

    varios = _ficha(lab["aux"], pc, tipo=["estado", "baja"])["linea"]
    assert {e["tipo"] for e in varios["items"]} == {"estado", "baja"}

    todo = _ficha(lab["aux"], pc)["linea"]
    pagina1 = _ficha(lab["aux"], pc, por_pagina=2, pagina=1)["linea"]
    pagina2 = _ficha(lab["aux"], pc, por_pagina=2, pagina=2)["linea"]
    assert len(pagina1["items"]) == 2 and pagina1["total"] == todo["total"]
    assert pagina1["items"] + pagina2["items"] == todo["items"][:4]

    r = client.get(
        f"{API}/ambiente-pcs/{pc}/ficha",
        params={"tipo": "otro"},
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 422

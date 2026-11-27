"""Return / withdrawal actas (tipo `devolucion`, migration 0054, feature actas-devolucion).

- assets only (an insumo line -> 422), each with `estado_destino` (en_deposito | baja);
- emit: snapshot of área/responsable/ubicación/estado; en_deposito moves to the acta área
  (and ubicación destino when set), baja keeps its área; responsable released (NULL);
  history rows carry the acta with origen `acta_devolucion`; same ACTA-YYYY-NNN sequence;
- annul (Jefe): restores the four fields; 409 when the asset changed after the acta;
- PDF title, item estado destino and swapped signature labels; list filter by tipo.
"""

from collections.abc import Iterator
from typing import cast

import pytest

from app.models.usuario import Usuario
from app.services import actas_pdf
from tests.actas_util import URL, EntornoActas, activo
from tests.activos_util import API, auth, client, cuerpo, filas
from tests.insumos_util import insumo


@pytest.fixture
def entorno(monkeypatch: pytest.MonkeyPatch) -> Iterator[EntornoActas]:
    monkeypatch.setattr(actas_pdf, "COMPRIMIR", False)
    e = EntornoActas()
    yield e
    e.limpiar()


def _crear(usuario: Usuario, body: dict[str, object]) -> tuple[int, dict[str, object]]:
    r = client.post(URL, json=body, headers=auth(usuario))
    return r.status_code, cuerpo(r)


def _devolucion(
    area: int, items: list[dict[str, object]], **extra: object
) -> dict[str, object]:
    return {
        "tipo": "devolucion",
        "area_id": area,
        "receptor_nombre": "Carla Rojas",
        "receptor_ci": "7788990",
        "receptor_cargo": "Contadora",
        "items": items,
        **extra,
    }


def _emitir(usuario: Usuario, acta_id: object) -> tuple[int, dict[str, object]]:
    r = client.post(f"{URL}/{acta_id}/emitir", headers=auth(usuario))
    return r.status_code, cuerpo(r)


def _activo(activo_id: int) -> dict[str, object]:
    return filas(
        "select area_id, responsable, ubicacion, estado from horarios.activos where id = :i",
        {"i": activo_id},
    )[0]


def _historial(activo_id: int) -> list[tuple[object, object, object]]:
    return [
        (f["campo"], f["origen"], f["acta_id"])
        for f in filas(
            "select campo, origen, acta_id from horarios.activos_historial"
            + " where activo_id = :i and campo <> 'alta' order by id",
            {"i": activo_id},
        )
    ]


def test_devolucion_lines_are_assets_with_a_destination_state(
    entorno: EntornoActas,
) -> None:
    tecnico = entorno.usuario("Tecnico")
    deposito = entorno.area("Deposito")
    oficina = entorno.area("Contabilidad")
    pc = activo(oficina, "DV1", responsable="Carla Rojas")
    ins = insumo("DV1")

    estado, _ = _crear(
        tecnico, _devolucion(deposito, [{"insumo_id": ins, "cantidad": 1}])
    )
    assert estado == 422
    estado, _ = _crear(tecnico, _devolucion(deposito, [{"activo_id": pc}]))
    assert estado == 422
    estado, _ = _crear(
        tecnico, _devolucion(deposito, [{"activo_id": pc, "estado_destino": "roto"}])
    )
    assert estado == 422
    # An entrega line never carries an estado destino
    entrega: dict[str, object] = {
        "area_id": oficina,
        "receptor_nombre": "Ana",
        "items": [{"activo_id": pc, "estado_destino": "baja"}],
    }
    estado, _ = _crear(tecnico, entrega)
    assert estado == 422

    estado, acta = _crear(
        tecnico,
        _devolucion(deposito, [{"activo_id": pc, "estado_destino": "en_deposito"}]),
    )
    assert estado == 201, acta
    assert acta["tipo"] == "devolucion"
    # PATCH validates the lines against the acta tipo
    r = client.patch(
        f"{URL}/{acta['id']}",
        json={"items": [{"insumo_id": ins, "cantidad": 1}]},
        headers=auth(tecnico),
    )
    assert r.status_code == 422
    r = client.patch(
        f"{URL}/{acta['id']}",
        json={"items": [{"activo_id": pc}]},
        headers=auth(tecnico),
    )
    assert r.status_code == 422


def test_emit_devolucion_to_deposit_and_to_baja(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    deposito = entorno.area("Deposito")
    oficina = entorno.area("Contabilidad")
    vuelve = activo(
        oficina,
        "DV2",
        responsable="Carla Rojas",
        ubicacion="Of. 12",
        estado="operativo",
    )
    roto = activo(
        oficina,
        "DV3",
        responsable="Carla Rojas",
        ubicacion="Of. 12",
        estado="mantenimiento",
    )
    items: list[dict[str, object]] = [
        {"activo_id": vuelve, "estado_destino": "en_deposito"},
        {"activo_id": roto, "estado_destino": "baja"},
    ]
    estado, acta = _crear(
        tecnico, _devolucion(deposito, items, ubicacion_destino="Estante 2")
    )
    assert estado == 201, acta
    estado, emitida = _emitir(tecnico, acta["id"])
    assert estado == 200, emitida
    assert emitida["estado"] == "emitida" and str(emitida["numero"]).startswith("ACTA-")

    assert _activo(vuelve) == {
        "area_id": deposito,
        "responsable": None,
        "ubicacion": "Estante 2",
        "estado": "en_deposito",
    }
    # baja keeps its área and ubicación, the responsable is released
    assert _activo(roto) == {
        "area_id": oficina,
        "responsable": None,
        "ubicacion": "Of. 12",
        "estado": "baja",
    }

    lineas = {
        i["activo_id"]: i
        for i in filas(
            "select activo_id, area_anterior_id, responsable_anterior, ubicacion_anterior, estado_anterior,"
            + " estado_destino from horarios.actas_items where acta_id = :a",
            {"a": acta["id"]},
        )
    }
    assert lineas[vuelve]["estado_anterior"] == "operativo"
    assert lineas[roto]["estado_anterior"] == "mantenimiento"
    assert lineas[roto]["responsable_anterior"] == "Carla Rojas"
    assert lineas[roto]["estado_destino"] == "baja"

    assert set(_historial(vuelve)) == {
        ("area", "acta_devolucion", acta["id"]),
        ("responsable", "acta_devolucion", acta["id"]),
        ("estado", "acta_devolucion", acta["id"]),
    }
    assert set(_historial(roto)) == {
        ("responsable", "acta_devolucion", acta["id"]),
        ("estado", "acta_devolucion", acta["id"]),
    }
    r = client.get(
        f"{API}/activos/{vuelve}/historial",
        params={"por_pagina": 50},
        headers=auth(tecnico),
    )
    assert r.status_code == 200, r.text
    todos = cast(list[dict[str, object]], cuerpo(r)["items"])
    eventos = [e for e in todos if e.get("acta_id") == acta["id"]]
    assert eventos and {e["origen_acta"] for e in eventos} == {"acta_devolucion"}
    assert {e["acta_numero"] for e in eventos} == {emitida["numero"]}

    # The asset is now de baja: a new acta with it is refused (existing rule)
    estado, _ = _crear(
        tecnico,
        _devolucion(deposito, [{"activo_id": roto, "estado_destino": "en_deposito"}]),
    )
    assert estado == 409

    # The list filters by tipo
    r = client.get(
        URL, params={"tipo": "devolucion", "area_id": deposito}, headers=auth(tecnico)
    )
    assert r.status_code == 200, r.text
    assert [a["id"] for a in cast(list[dict[str, object]], cuerpo(r)["items"])] == [
        acta["id"]
    ]
    r = client.get(
        URL, params={"tipo": "entrega", "area_id": deposito}, headers=auth(tecnico)
    )
    assert r.json()["items"] == []


def test_annul_devolucion_restores_four_fields_and_refuses_after_a_change(
    entorno: EntornoActas,
) -> None:
    jefe = entorno.usuario("Jefe")
    tecnico = entorno.usuario("Tecnico")
    deposito = entorno.area("Deposito")
    oficina = entorno.area("Contabilidad")
    pc = activo(
        oficina,
        "DV4",
        responsable="Carla Rojas",
        ubicacion="Of. 12",
        estado="operativo",
    )
    otro = activo(
        oficina,
        "DV5",
        responsable="Carla Rojas",
        ubicacion="Of. 12",
        estado="operativo",
    )

    estado, acta = _crear(
        tecnico, _devolucion(deposito, [{"activo_id": pc, "estado_destino": "baja"}])
    )
    assert estado == 201, acta
    assert _emitir(tecnico, acta["id"])[0] == 200
    r = client.post(
        f"{URL}/{acta['id']}/anular",
        json={"motivo": "Equipo equivocado"},
        headers=auth(jefe),
    )
    assert r.status_code == 200, r.text
    assert _activo(pc) == {
        "area_id": oficina,
        "responsable": "Carla Rojas",
        "ubicacion": "Of. 12",
        "estado": "operativo",
    }
    assert ("estado", "acta_anulacion", acta["id"]) in _historial(pc)

    # A later change of only the estado blocks the annulment
    estado, acta2 = _crear(
        tecnico,
        _devolucion(deposito, [{"activo_id": otro, "estado_destino": "en_deposito"}]),
    )
    assert estado == 201, acta2
    assert _emitir(tecnico, acta2["id"])[0] == 200
    r = client.patch(
        f"{API}/activos/{otro}", json={"estado": "mantenimiento"}, headers=auth(tecnico)
    )
    assert r.status_code == 200, r.text
    r = client.post(
        f"{URL}/{acta2['id']}/anular",
        json={"motivo": "Equipo equivocado"},
        headers=auth(jefe),
    )
    assert r.status_code == 409
    assert _activo(otro)["estado"] == "mantenimiento"


def test_pdf_title_states_and_signature_labels_per_tipo(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    deposito = entorno.area("Deposito")
    oficina = entorno.area("Contabilidad")
    pc = activo(oficina, "DV6", responsable="Carla Rojas")
    estado, dev = _crear(
        tecnico, _devolucion(deposito, [{"activo_id": pc, "estado_destino": "baja"}])
    )
    assert estado == 201, dev
    r = client.get(f"{URL}/{dev['id']}/pdf", headers=auth(tecnico))
    assert r.status_code == 200, r.text
    pdf = r.content
    assert b"ACTA DE DEVOLUCI" in pdf and b"RETIRO DE EQUIPO" in pdf
    assert b"ACTA DE ENTREGA DE ACTIVOS" not in pdf
    assert b"Estado destino" in pdf and b"Baja" in pdf
    assert b"Carla Rojas" in pdf
    # "Entregué conforme" is the funcionario returning the equipment; it comes first
    assert pdf.index(b"Entregu") < pdf.index(b"Carla Rojas", pdf.index(b"Entregu"))
    assert b"Recib" in pdf

    estado, ent = _crear(
        tecnico, {"area_id": oficina, "receptor_nombre": "Ana Quispe", "items": []}
    )
    assert estado == 201, ent
    r = client.get(f"{URL}/{ent['id']}/pdf", headers=auth(tecnico))
    pdf = r.content
    assert b"ACTA DE ENTREGA DE ACTIVOS E INSUMOS" in pdf
    assert b"RETIRO DE EQUIPO" not in pdf
    assert b"Estado destino" not in pdf

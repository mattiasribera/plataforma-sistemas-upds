"""Asset history rows caused by an acta (migration 0052, fn_trg_activos_historial).

- emitting an acta writes the área/responsable rows with origen
  `acta_emision` and the acta_id; the asset timeline exposes the número;
- annulling writes origen `acta_anulacion` with the same acta;
- a manual edit after that has no acta (origen `manual`), and the acta
  context does not leak to later statements of the same session.
"""

from collections.abc import Iterator
from typing import cast

import pytest

from app.models.usuario import Usuario
from tests.actas_util import URL, EntornoActas, activo
from tests.activos_util import API, auth, client, cuerpo, filas


@pytest.fixture
def entorno() -> Iterator[EntornoActas]:
    e = EntornoActas()
    yield e
    e.limpiar()


def _emitida(usuario: Usuario, area: int, activo_id: int) -> dict[str, object]:
    body: dict[str, object] = {
        "area_id": area,
        "receptor_nombre": "Ana Pérez",
        "items": [{"activo_id": activo_id}],
    }
    r = client.post(URL, json=body, headers=auth(usuario))
    assert r.status_code == 201, r.text
    r = client.post(f"{URL}/{cuerpo(r)['id']}/emitir", headers=auth(usuario))
    assert r.status_code == 200, r.text
    return cuerpo(r)


def _historial(activo_id: int) -> list[dict[str, object]]:
    return filas(
        """
        select campo, origen, acta_id from horarios.activos_historial
         where activo_id = :i and campo <> 'alta' order by id
        """,
        {"i": activo_id},
    )


def _linea(usuario: Usuario, activo_id: int) -> list[dict[str, object]]:
    r = client.get(
        f"{API}/activos/{activo_id}/historial", params={"por_pagina": 50}, headers=auth(usuario)
    )
    assert r.status_code == 200, r.text
    eventos = cast(list[dict[str, object]], cuerpo(r)["items"])
    return [e for e in eventos if e["tipo"] == "historial" and e["subtipo"] != "alta"]


def test_emit_and_annul_record_the_acta_in_the_history(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    tecnico = entorno.usuario("Tecnico")
    origen = entorno.area("Deposito")
    destino = entorno.area("Contabilidad")
    pc = activo(origen, "HI1", responsable="Juan Mamani")

    acta = _emitida(tecnico, destino, pc)
    assert _historial(pc) == [
        {"campo": "area", "origen": "acta_emision", "acta_id": acta["id"]},
        {"campo": "responsable", "origen": "acta_emision", "acta_id": acta["id"]},
    ]
    eventos = _linea(tecnico, pc)
    assert {(e["origen_acta"], e["acta_id"], e["acta_numero"]) for e in eventos} == {
        ("acta_emision", acta["id"], acta["numero"])
    }

    r = client.post(f"{URL}/{acta['id']}/anular", json={"motivo": "Área equivocada"}, headers=auth(jefe))
    assert r.status_code == 200, r.text
    filas_anulacion = _historial(pc)[2:]
    assert filas_anulacion == [
        {"campo": "area", "origen": "acta_anulacion", "acta_id": acta["id"]},
        {"campo": "responsable", "origen": "acta_anulacion", "acta_id": acta["id"]},
    ]
    eventos = _linea(jefe, pc)
    anulacion = [e for e in eventos if e["origen_acta"] == "acta_anulacion"]
    assert len(anulacion) == 2
    assert {e["acta_numero"] for e in anulacion} == {acta["numero"]}

    # a manual edit afterwards carries no acta
    r = client.patch(f"{API}/activos/{pc}", json={"responsable": "Luis Rojas"}, headers=auth(tecnico))
    assert r.status_code == 200, r.text
    assert _historial(pc)[-1] == {"campo": "responsable", "origen": "manual", "acta_id": None}
    ultimo = _linea(tecnico, pc)[0]
    assert (ultimo["estado"], ultimo["acta_id"], ultimo["acta_numero"], ultimo["origen_acta"]) == (
        "manual",
        None,
        None,
        None,
    )


def test_manual_edits_have_no_acta(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    origen = entorno.area("Deposito")
    destino = entorno.area("Contabilidad")
    pc = activo(origen, "HI2")
    r = client.patch(
        f"{API}/activos/{pc}", json={"area_id": destino, "estado": "mantenimiento"}, headers=auth(tecnico)
    )
    assert r.status_code == 200, r.text
    assert {(f["origen"], f["acta_id"]) for f in _historial(pc)} == {("manual", None)}

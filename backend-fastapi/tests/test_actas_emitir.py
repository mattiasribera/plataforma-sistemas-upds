"""Emitting an acta (POST /actas/{id}/emitir): one transaction.

- the number ACTA-YYYY-NNN comes from the per-year counter, sequential;
- assets move to the área / receptor / ubicación destino with history rows
  attributed to the caller, and the item keeps the previous values;
- insumos leave the stock through a salida linked to the acta;
- insufficient stock answers 409 and nothing is emitted: no number consumed;
- an asset that became baja after drafting answers 409; an empty acta 422;
- the same asset can be delivered by several actas, one after another.
"""

from collections.abc import Iterator
from typing import cast

import pytest

from app.models.usuario import Usuario
from tests.actas_util import URL, EntornoActas, activo, correlativo
from tests.activos_util import auth, client, cuerpo, filas, valor
from tests.insumos_util import insumo, movimiento


@pytest.fixture
def entorno() -> Iterator[EntornoActas]:
    e = EntornoActas()
    yield e
    e.limpiar()


def _borrador(usuario: Usuario, area: int, items: list[dict[str, object]], **extra: object) -> int:
    body: dict[str, object] = {"area_id": area, "receptor_nombre": "Ana Pérez", "items": items, **extra}
    r = client.post(URL, json=body, headers=auth(usuario))
    assert r.status_code == 201, r.text
    dato = cuerpo(r)["id"]
    assert isinstance(dato, int)
    return dato


def _emitir(usuario: Usuario, acta_id: int, esperado: int = 200) -> dict[str, object]:
    r = client.post(f"{URL}/{acta_id}/emitir", headers=auth(usuario))
    assert r.status_code == esperado, r.text
    return cuerpo(r)


def _numero(entorno: EntornoActas, n: int) -> str:
    return f"ACTA-{entorno.anio}-{n:03d}"


def test_emit_numbers_moves_assets_and_takes_insumos(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    origen = entorno.area("Deposito")
    destino = entorno.area("Contabilidad")
    pc = activo(origen, "EM1", responsable="Juan Mamani", ubicacion="Estante 3")
    sin_ubicacion = activo(origen, "EM2", ubicacion="Caja 9")
    ins = insumo("EM1")
    _ = movimiento(None, ins, "entrada", 5)
    acta_id = _borrador(
        tecnico,
        destino,
        [{"activo_id": pc}, {"insumo_id": ins, "cantidad": 2}],
        ubicacion_destino="Oficina 12",
    )
    antes = entorno.correlativo_inicial or 0
    emitida = _emitir(tecnico, acta_id)
    assert emitida["estado"] == "emitida"
    assert emitida["numero"] == _numero(entorno, antes + 1)
    assert (emitida["anio"], emitida["emitida_por"]) == (entorno.anio, tecnico.id)
    assert correlativo(entorno.anio) == antes + 1
    # asset moved, history attributed, snapshot kept in the item
    assert filas(
        "select area_id, responsable, ubicacion from horarios.activos where id = :i", {"i": pc}
    ) == [{"area_id": destino, "responsable": "Ana Pérez", "ubicacion": "Oficina 12"}]
    historia = filas(
        "select campo, usuario_id from horarios.activos_historial"
        + " where activo_id = :i and campo <> 'alta' order by campo",
        {"i": pc},
    )
    assert historia == [
        {"campo": "area", "usuario_id": tecnico.id},
        {"campo": "responsable", "usuario_id": tecnico.id},
    ]
    item = next(i for i in cast(list[dict[str, object]], emitida["items"]) if i["activo_id"] == pc)
    assert (item["area_anterior_id"], item["responsable_anterior"], item["ubicacion_anterior"]) == (
        origen,
        "Juan Mamani",
        "Estante 3",
    )
    # insumo salida linked to the acta
    salida = filas(
        "select tipo_movimiento, cantidad, area_id, acta_id, motivo, usuario_id"
        + " from horarios.insumos_movimientos where insumo_id = :i and tipo_movimiento = 'salida'",
        {"i": ins},
    )
    assert salida == [
        {
            "tipo_movimiento": "salida",
            "cantidad": 2,
            "area_id": destino,
            "acta_id": acta_id,
            "motivo": f"Entrega {emitida['numero']}",
            "usuario_id": tecnico.id,
        }
    ]
    assert valor("select stock from horarios.v_insumos_stock where id = :i", {"i": ins}) == 3
    assert valor(
        "select movimiento_id is not null from horarios.actas_items where acta_id = :a and insumo_id = :i",
        {"a": acta_id, "i": ins},
    )
    # emitted twice -> 409; audited
    _ = _emitir(tecnico, acta_id, 409)
    assert valor(
        "select count(*) from \"AuditoriaCambios\" where \"Entidad\" = 'acta' and \"Accion\" = 'emitir'"
        + ' and "EntidadId" = :a',
        {"a": acta_id},
    ) == 1
    # without ubicación destino the ubicación is kept
    segunda = _borrador(tecnico, destino, [{"activo_id": sin_ubicacion}])
    emitida = _emitir(tecnico, segunda)
    assert emitida["numero"] == _numero(entorno, antes + 2)
    assert valor("select ubicacion from horarios.activos where id = :i", {"i": sin_ubicacion}) == "Caja 9"


def test_insufficient_stock_emits_nothing_and_consumes_no_number(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    origen = entorno.area("Deposito")
    destino = entorno.area("Caja")
    pc = activo(origen, "NS1")
    ins = insumo("NS1")
    _ = movimiento(None, ins, "entrada", 1)
    acta_id = _borrador(tecnico, destino, [{"activo_id": pc}, {"insumo_id": ins, "cantidad": 3}])
    antes = correlativo(entorno.anio)
    r = client.post(f"{URL}/{acta_id}/emitir", headers=auth(tecnico))
    assert r.status_code == 409, r.text
    assert cuerpo(r)["detail"] == {
        "message": "Stock insuficiente: quedan 1 unidad de ZZINS-NS1.",
        "code": "LS409",
        "hint": None,
    }
    assert correlativo(entorno.anio) == antes
    assert filas("select estado, numero from horarios.actas where id = :a", {"a": acta_id}) == [
        {"estado": "borrador", "numero": None}
    ]
    assert valor("select area_id from horarios.activos where id = :i", {"i": pc}) == origen
    assert valor("select stock from horarios.v_insumos_stock where id = :i", {"i": ins}) == 1
    # after a restock the same draft gets the next number: no gap
    _ = movimiento(None, ins, "entrada", 5)
    emitida = _emitir(tecnico, acta_id)
    assert emitida["numero"] == _numero(entorno, (antes or 0) + 1)


def test_baja_after_drafting_and_empty_acta(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    area = entorno.area("Caja")
    pc = activo(area, "BJ1")
    acta_id = _borrador(tecnico, area, [{"activo_id": pc}])
    r = client.patch(f"/api/asignacion/activos/{pc}", json={"estado": "baja"}, headers=auth(tecnico))
    assert r.status_code == 200, r.text
    r = client.post(f"{URL}/{acta_id}/emitir", headers=auth(tecnico))
    assert r.status_code == 409, r.text
    assert "ZZACT-BJ1" in str(cuerpo(r)["detail"])
    vacia = _borrador(tecnico, area, [])
    r = client.post(f"{URL}/{vacia}/emitir", headers=auth(tecnico))
    assert r.status_code == 422, r.text
    assert correlativo(entorno.anio) == entorno.correlativo_inicial


def test_same_asset_in_two_emitted_actas_one_after_another(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    origen = entorno.area("Deposito")
    uno = entorno.area("Uno")
    dos = entorno.area("Dos")
    pc = activo(origen, "SQ1")
    a = _emitir(jefe, _borrador(jefe, uno, [{"activo_id": pc}]))
    b = _emitir(jefe, _borrador(jefe, dos, [{"activo_id": pc}], receptor_nombre="Mario Flores"))
    assert a["numero"] != b["numero"]
    assert filas("select area_id, responsable from horarios.activos where id = :i", {"i": pc}) == [
        {"area_id": dos, "responsable": "Mario Flores"}
    ]


def test_emit_needs_actas_editar(entorno: EntornoActas) -> None:
    area = entorno.area("Caja")
    acta_id = _borrador(entorno.usuario("Tecnico"), area, [{"insumo_id": insumo("PR1"), "cantidad": 1}])
    r = client.post(f"{URL}/{acta_id}/emitir", headers=auth(entorno.usuario("Encargado")))
    assert r.status_code == 403, r.text

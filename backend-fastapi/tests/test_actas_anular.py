"""Annulling an acta (POST /actas/{id}/anular): Jefe only, one transaction.

- 403 for anyone but the Jefe role (Técnicos with actas editar included);
- only an emitida acta; the motivo is required (3..300);
- assets go back to the snapshot (área, responsable, ubicación) when they
  still hold what the acta set; compensating entradas give the insumos back;
- an asset moved later (e.g. by a newer acta) -> 409 and nothing changes.
"""

from collections.abc import Iterator

import pytest

from app.models.usuario import Usuario
from tests.actas_util import URL, EntornoActas, activo
from tests.activos_util import auth, client, cuerpo, filas, valor
from tests.insumos_util import insumo, movimiento


@pytest.fixture
def entorno() -> Iterator[EntornoActas]:
    e = EntornoActas()
    yield e
    e.limpiar()


def _emitida(usuario: Usuario, area: int, items: list[dict[str, object]], **extra: object) -> dict[str, object]:
    body: dict[str, object] = {"area_id": area, "receptor_nombre": "Ana Pérez", "items": items, **extra}
    r = client.post(URL, json=body, headers=auth(usuario))
    assert r.status_code == 201, r.text
    r = client.post(f"{URL}/{cuerpo(r)['id']}/emitir", headers=auth(usuario))
    assert r.status_code == 200, r.text
    return cuerpo(r)


def _anular(usuario: Usuario, acta_id: object, motivo: str = "Entrega duplicada") -> tuple[int, dict[str, object]]:
    r = client.post(f"{URL}/{acta_id}/anular", json={"motivo": motivo}, headers=auth(usuario))
    return r.status_code, cuerpo(r)


def _activo(activo_id: int) -> dict[str, object]:
    return filas(
        "select area_id, responsable, ubicacion from horarios.activos where id = :i", {"i": activo_id}
    )[0]


def test_jefe_annuls_and_everything_is_restored(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    tecnico = entorno.usuario("Tecnico")
    origen = entorno.area("Deposito")
    destino = entorno.area("Contabilidad")
    pc = activo(origen, "AN1", responsable="Juan Mamani", ubicacion="Estante 3")
    ins = insumo("AN1")
    _ = movimiento(None, ins, "entrada", 5)
    acta = _emitida(
        tecnico, destino, [{"activo_id": pc}, {"insumo_id": ins, "cantidad": 2}], ubicacion_destino="Of. 4"
    )
    # Técnico (actas editar) cannot annul; a bad motivo is 422
    estado, _cuerpo = _anular(tecnico, acta["id"])
    assert estado == 403
    estado, _cuerpo = _anular(jefe, acta["id"], motivo="no")
    assert estado == 422
    estado, anulada = _anular(jefe, acta["id"], motivo="  Área equivocada  ")
    assert estado == 200, anulada
    assert (anulada["estado"], anulada["numero"], anulada["motivo_anulacion"], anulada["anulada_por"]) == (
        "anulada",
        acta["numero"],
        "Área equivocada",
        jefe.id,
    )
    assert _activo(pc) == {"area_id": origen, "responsable": "Juan Mamani", "ubicacion": "Estante 3"}
    assert valor(
        "select count(*) from horarios.activos_historial where activo_id = :i and usuario_id = :u",
        {"i": pc, "u": jefe.id},
    ) == 2  # área and responsable back, attributed to the Jefe
    entrada = filas(
        "select cantidad, acta_id, motivo from horarios.insumos_movimientos"
        + " where insumo_id = :i and tipo_movimiento = 'entrada' and acta_id is not null",
        {"i": ins},
    )
    assert entrada == [{"cantidad": 2, "acta_id": acta["id"], "motivo": f"Anulación {acta['numero']}"}]
    assert valor("select stock from horarios.v_insumos_stock where id = :i", {"i": ins}) == 5
    assert valor(
        "select count(*) from horarios.insumos_movimientos where insumo_id = :i and tipo_movimiento = 'salida'",
        {"i": ins},
    ) == 1  # the original salida stays
    assert valor(
        "select \"Detalle\" from \"AuditoriaCambios\" where \"Entidad\" = 'acta' and \"Accion\" = 'anular'"
        + ' and "EntidadId" = :a',
        {"a": acta["id"]},
    ) == f"{acta['numero']}: Área equivocada"
    # only an emitida acta
    estado, _cuerpo = _anular(jefe, acta["id"])
    assert estado == 409


def test_annulling_an_older_acta_after_the_asset_moved_is_refused(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    origen = entorno.area("Deposito")
    uno = entorno.area("Uno")
    dos = entorno.area("Dos")
    pc = activo(origen, "AN2")
    ins = insumo("AN2")
    _ = movimiento(None, ins, "entrada", 5)
    a = _emitida(jefe, uno, [{"activo_id": pc}, {"insumo_id": ins, "cantidad": 1}])
    b = _emitida(jefe, dos, [{"activo_id": pc}], receptor_nombre="Mario Flores")
    estado, error = _anular(jefe, a["id"])
    assert estado == 409
    assert error["detail"] == {
        "message": "El activo ZZACT-AN2 cambió después de esta acta; no se puede anular.",
        "code": None,
        "hint": None,
    }
    assert valor("select estado from horarios.actas where id = :a", {"a": a["id"]}) == "emitida"
    assert _activo(pc)["area_id"] == dos
    assert valor("select stock from horarios.v_insumos_stock where id = :i", {"i": ins}) == 4
    # the newer acta can be annulled, then the older one too
    assert _anular(jefe, b["id"])[0] == 200
    assert _activo(pc)["area_id"] == uno
    assert _anular(jefe, a["id"])[0] == 200
    assert _activo(pc)["area_id"] == origen


def test_a_borrador_cannot_be_annulled(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Caja")
    r = client.post(URL, json={"area_id": area, "receptor_nombre": "Ana Pérez"}, headers=auth(jefe))
    assert r.status_code == 201, r.text
    assert _anular(jefe, cuerpo(r)["id"])[0] == 409
    assert _anular(jefe, 999999999)[0] == 404

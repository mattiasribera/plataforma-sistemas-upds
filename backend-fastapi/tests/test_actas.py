"""Actas de entrega schema (migration 0052): checks, open-draft rule, ledger link.

- estado/numero consistency checks and the item shape (asset XOR insumo);
- an asset is in at most one borrador (LS409), any number of emitted actas;
- `insumos_movimientos.acta_id`: set at insert, may only be nulled (FK SET NULL);
- an asset listed in an acta cannot be deleted (API 409, DB RESTRICT).
"""

from collections.abc import Iterator

import pytest
from sqlalchemy.exc import DBAPIError

from tests.actas_util import EntornoActas, acta, activo, item
from tests.activos_util import API, auth, client, cuerpo, ejecutar_como, entero, valor
from tests.insumos_util import insumo, movimiento


@pytest.fixture
def entorno() -> Iterator[EntornoActas]:
    e = EntornoActas()
    yield e
    e.limpiar()


def _sqlstate(exc: DBAPIError) -> str | None:
    estado = getattr(exc.orig, "sqlstate", None)
    return estado if isinstance(estado, str) else None


def _falla(sql: str, params: dict[str, object]) -> str | None:
    with pytest.raises(DBAPIError) as info:
        _ = ejecutar_como(None, sql, params)
    return _sqlstate(info.value)


def _emitir(acta_id: int, numero: str) -> None:
    _ = ejecutar_como(
        None,
        """
        update horarios.actas set estado = 'emitida', numero = :n, anio = 2099,
               emitida_en = now() where id = :i
        """,
        {"n": numero, "i": acta_id},
    )


def test_estado_and_numero_consistency_checks(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Destino")
    a = acta(jefe.id, area, receptor="  Ana Pérez  ")
    assert valor("select receptor_nombre from horarios.actas where id = :i", {"i": a}) == "Ana Pérez"
    sql = "update horarios.actas set {} where id = :i"
    # borrador with a number / emitida without one / malformed number
    assert _falla(sql.format("numero = 'ACTA-2099-001'"), {"i": a}) == "23514"
    assert _falla(sql.format("estado = 'emitida'"), {"i": a}) == "23514"
    assert (
        _falla(
            sql.format("estado = 'emitida', numero = 'ACTA-99-1', anio = 2099, emitida_en = now()"),
            {"i": a},
        )
        == "23514"
    )
    _emitir(a, "ACTA-2099-901")
    # anulada needs a motivo of 3..300 characters
    assert _falla(sql.format("estado = 'anulada', anulada_en = now()"), {"i": a}) == "23514"
    assert (
        _falla(sql.format("estado = 'anulada', anulada_en = now(), motivo_anulacion = 'x'"), {"i": a})
        == "23514"
    )
    _ = ejecutar_como(
        None,
        sql.format("estado = 'anulada', anulada_en = now(), motivo_anulacion = 'Error de área'"),
        {"i": a},
    )
    # back to borrador is impossible: the number is kept
    assert _falla(sql.format("estado = 'borrador'"), {"i": a}) == "23514"
    # a signature needs its type
    assert _falla(sql.format("firma_path = 'x.webp'"), {"i": a}) == "23514"
    # receptor too short
    assert _falla(sql.format("receptor_nombre = ' A '"), {"i": a}) == "23514"


def test_item_shape_checks(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Destino")
    a = acta(jefe.id, area)
    pc = activo(area, "SH1")
    ins = insumo("SH1")
    sql = """
        insert into horarios.actas_items (acta_id, activo_id, insumo_id, cantidad)
        values (:a, :ac, :ins, :c)
    """
    assert _falla(sql, {"a": a, "ac": pc, "ins": ins, "c": 1}) == "23514"  # both
    assert _falla(sql, {"a": a, "ac": None, "ins": None, "c": 1}) == "23514"  # none
    assert _falla(sql, {"a": a, "ac": pc, "ins": None, "c": 2}) == "23514"  # asset x2
    assert _falla(sql, {"a": a, "ac": None, "ins": ins, "c": 0}) == "23514"  # insumo 0
    _ = item(a, activo=pc)
    _ = item(a, insumo=ins, cantidad=3)
    assert _falla(sql, {"a": a, "ac": pc, "ins": None, "c": 1}) == "23505"  # duplicate
    assert _falla(sql, {"a": a, "ac": None, "ins": ins, "c": 1}) == "23505"


def test_an_asset_is_in_one_open_draft_only(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Destino")
    pc = activo(area, "BU1")
    a = acta(jefe.id, area)
    b = acta(jefe.id, area)
    _ = item(a, activo=pc)
    with pytest.raises(DBAPIError) as info:
        _ = item(b, activo=pc)
    assert _sqlstate(info.value) == "LS409"
    assert "ZZACT-BU1 ya está en otro borrador de acta" in str(info.value)
    # once A is emitted the asset can be drafted (and emitted) again
    _emitir(a, "ACTA-2099-902")
    _ = item(b, activo=pc)
    _emitir(b, "ACTA-2099-903")
    c = acta(jefe.id, area)
    _ = item(c, activo=pc)
    assert valor("select count(*) from horarios.actas_items where activo_id = :p", {"p": pc}) == 3


def test_ledger_acta_link_is_set_at_insert_and_only_nulled(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Destino")
    a = acta(jefe.id, area)
    b = acta(jefe.id, area)
    ins = insumo("LK1")
    _ = movimiento(None, ins, "entrada", 5)
    m = entero(
        ejecutar_como(
            None,
            """
            insert into horarios.insumos_movimientos (insumo_id, tipo_movimiento, cantidad, acta_id)
            values (:i, 'salida', 2, :a) returning id
            """,
            {"i": ins, "a": a},
        )
    )
    assert valor("select acta_id from horarios.insumos_movimientos where id = :m", {"m": m}) == a
    assert (
        _falla("update horarios.insumos_movimientos set acta_id = :b where id = :m", {"b": b, "m": m})
        == "P0001"
    )
    _ = ejecutar_como(None, "delete from horarios.actas where id = :a", {"a": a})
    assert valor("select acta_id from horarios.insumos_movimientos where id = :m", {"m": m}) is None


def test_asset_listed_in_an_acta_cannot_be_deleted(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    area = entorno.area("Destino")
    pc = activo(area, "DL1")
    a = acta(tecnico.id, area)
    _ = item(a, activo=pc)
    r = client.delete(f"{API}/activos/{pc}", headers=auth(tecnico))
    assert r.status_code == 409, r.text
    assert "Baja" in str(cuerpo(r)["detail"])
    assert _falla("delete from horarios.activos where id = :p", {"p": pc}) == "23503"

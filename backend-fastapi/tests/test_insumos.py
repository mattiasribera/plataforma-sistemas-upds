"""Insumos (migration 0051): catalogue checks, ledger rules, stock view, low-stock aviso.

- `horarios.insumos`: tipo/unidad/mínimo checks, trimmed unique código;
- `horarios.insumos_movimientos`: cantidad sign rules, ajuste needs a motivo,
  attribution from the session (`usuario_id`, `por`), immutable rows (only FK
  columns can be nulled by ON DELETE SET NULL);
- `horarios.v_insumos_stock`: stock = entradas - salidas + ajustes (signed),
  `bajo_minimo`;
- a salida above the stock fails with SQLSTATE LS409 (409 in the API), a
  negative ajuste may take the stock below zero;
- `stock_bajo` aviso to the admins once per crossing of the mínimo.
"""

from collections.abc import Iterator

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.db.base import SessionLocal
from tests.activos_util import API, auth, client, ejecutar_como, filas, valor
from tests.insumos_util import PREFIX, EntornoInsumos, insumo, movimiento


@pytest.fixture
def entorno() -> Iterator[EntornoInsumos]:
    e = EntornoInsumos()
    yield e
    e.limpiar()


def _sqlstate(exc: DBAPIError) -> str | None:
    estado = getattr(exc.orig, "sqlstate", None)
    return estado if isinstance(estado, str) else None


def _stock(insumo_id: int) -> dict[str, object]:
    return filas(
        "select stock, bajo_minimo from horarios.v_insumos_stock where id = :i",
        {"i": insumo_id},
    )[0]


def _avisos(codigo: str) -> int:
    dato = valor(
        "select count(*) from horarios.avisos where tipo = 'stock_bajo'"
        + " and titulo like '%' || :c || '%'",
        {"c": f"{PREFIX}{codigo}"},
    )
    assert isinstance(dato, int)
    return dato


# --- catalogue ------------------------------------------------------------------------


def test_catalogue_trims_and_checks(entorno: EntornoInsumos) -> None:
    del entorno
    nuevo = ejecutar_como(
        None,
        "insert into horarios.insumos (codigo, nombre, tipo) values (:c, :n, 'cable')"
        + " returning id",
        {"c": f"  {PREFIX}T1 ", "n": "  Cable HDMI 2 m "},
    )
    fila = filas(
        "select codigo, nombre, unidad, stock_minimo, activo from horarios.insumos where id = :i",
        {"i": nuevo},
    )[0]
    assert fila == {
        "codigo": f"{PREFIX}T1",
        "nombre": "Cable HDMI 2 m",
        "unidad": "unidad",
        "stock_minimo": 0,
        "activo": True,
    }
    malos: list[dict[str, object]] = [
        {"c": f"{PREFIX}T1", "n": "Repetido", "t": "cable", "u": "unidad", "m": 0},
        {"c": f"{PREFIX}T2", "n": "Tipo", "t": "papel", "u": "unidad", "m": 0},
        {"c": f"{PREFIX}T3", "n": "Unidad", "t": "cable", "u": "litro", "m": 0},
        {"c": f"{PREFIX}T4", "n": "Mínimo", "t": "cable", "u": "unidad", "m": -1},
        {"c": f"{PREFIX}T5", "n": "X", "t": "cable", "u": "unidad", "m": 0},
        {"c": "   ", "n": "Sin código", "t": "cable", "u": "unidad", "m": 0},
    ]
    for params in malos:
        with pytest.raises(DBAPIError):
            _ = ejecutar_como(
                None,
                "insert into horarios.insumos (codigo, nombre, tipo, unidad, stock_minimo)"
                + " values (:c, :n, :t, :u, :m)",
                params,
            )


def test_stock_aviso_type_is_allowed() -> None:
    definicion = valor(
        "select pg_get_constraintdef(oid) from pg_constraint where conname = 'avisos_tipo_check'"
    )
    assert isinstance(definicion, str)
    assert "stock_bajo" in definicion
    assert "suplencia_resuelta" in definicion


# --- ledger ---------------------------------------------------------------------------


def test_movement_sign_rules(entorno: EntornoInsumos) -> None:
    del entorno
    i = insumo("S1")
    for tipo, cantidad, motivo in [
        ("entrada", 0, None),
        ("entrada", -2, None),
        ("salida", 0, None),
        ("ajuste", 0, "Conteo"),
        ("ajuste", 3, None),
        ("ajuste", -3, "   "),
        ("prestamo", 1, None),
    ]:
        with pytest.raises(DBAPIError):
            _ = movimiento(None, i, tipo, cantidad, motivo)
    assert _stock(i) == {"stock": 0, "bajo_minimo": False}


def test_stock_math_with_signed_adjustments(entorno: EntornoInsumos) -> None:
    tecnico = entorno.usuario("Tecnico")
    _ = client.get(f"{API}/me", headers=auth(tecnico))  # creates the perfil
    i = insumo("M1")
    _ = movimiento(tecnico.id, i, "entrada", 5)
    _ = movimiento(tecnico.id, i, "salida", 2)
    _ = movimiento(tecnico.id, i, "ajuste", -1, "Conteo físico")
    _ = movimiento(tecnico.id, i, "ajuste", 3, "Encontrados en depósito")
    assert _stock(i) == {"stock": 5, "bajo_minimo": False}
    atribucion = filas(
        """
        select m.usuario_id, p.usuario_id as perfil_usuario
          from horarios.insumos_movimientos m
          left join horarios.perfiles p on p.id = m.por
         where m.insumo_id = :i
        """,
        {"i": i},
    )
    assert len(atribucion) == 4
    assert all(
        f == {"usuario_id": tecnico.id, "perfil_usuario": tecnico.id}
        for f in atribucion
    )


def test_salida_above_stock_is_refused_but_negative_ajuste_is_not(
    entorno: EntornoInsumos,
) -> None:
    del entorno
    i = insumo("N1")
    _ = movimiento(None, i, "entrada", 5)
    with pytest.raises(DBAPIError) as error:
        _ = movimiento(None, i, "salida", 6)
    assert _sqlstate(error.value) == "LS409"
    assert "Stock insuficiente: quedan 5 unidades" in str(error.value.orig)
    _ = movimiento(None, i, "salida", 5)
    with pytest.raises(DBAPIError) as error:
        _ = movimiento(None, i, "salida", 1)
    assert "quedan 0 unidades" in str(error.value.orig)
    _ = movimiento(None, i, "ajuste", -2, "Faltante en inventario")
    assert _stock(i)["stock"] == -2

    metro = insumo("N2", unidad="metro", tipo="cable")
    _ = movimiento(None, metro, "entrada", 1)
    with pytest.raises(DBAPIError) as error:
        _ = movimiento(None, metro, "salida", 2)
    assert "quedan 1 metro" in str(error.value.orig)
    assert "metros" not in str(error.value.orig)


def test_salida_locks_the_insumo_row(entorno: EntornoInsumos) -> None:
    """Two transactions: the second salida waits for the first (row lock) and
    then sees its stock, so it cannot overdraw."""
    del entorno
    i = insumo("L1")
    _ = movimiento(None, i, "entrada", 3)
    salida = text(
        "insert into horarios.insumos_movimientos (insumo_id, tipo_movimiento, cantidad)"
        + " values (:i, 'salida', 2)"
    )
    with SessionLocal() as primera, SessionLocal() as segunda:
        _ = primera.execute(salida, {"i": i})  # uncommitted: holds the insumo row lock
        _ = segunda.execute(text("set local lock_timeout = '300ms'"))
        with pytest.raises(DBAPIError) as espera:
            _ = segunda.execute(salida, {"i": i})
        assert _sqlstate(espera.value) == "55P03"  # it had to wait for the lock
        segunda.rollback()
        primera.commit()
    with pytest.raises(DBAPIError) as error:
        _ = movimiento(None, i, "salida", 2)
    assert _sqlstate(error.value) == "LS409"
    assert _stock(i)["stock"] == 1


def test_movements_are_immutable_but_fk_can_be_nulled(entorno: EntornoInsumos) -> None:
    area = entorno.area("Deposito")
    i = insumo("I1")
    m = movimiento(None, i, "entrada", 4, area=area)
    for sql in [
        "update horarios.insumos_movimientos set cantidad = 9 where id = :m",
        "update horarios.insumos_movimientos set tipo_movimiento = 'salida' where id = :m",
        "delete from horarios.insumos_movimientos where id = :m",
    ]:
        with pytest.raises(DBAPIError):
            _ = ejecutar_como(None, sql, {"m": m})
    with pytest.raises(DBAPIError):
        _ = ejecutar_como(None, "delete from horarios.insumos where id = :i", {"i": i})
    _ = ejecutar_como(None, 'delete from "Areas" where "Id" = :a', {"a": area})
    assert (
        valor(
            "select area_id from horarios.insumos_movimientos where id = :m", {"m": m}
        )
        is None
    )
    assert _stock(i)["stock"] == 4


# --- low-stock aviso --------------------------------------------------------------------


def test_low_stock_aviso_once_per_crossing(entorno: EntornoInsumos) -> None:
    jefe = entorno.usuario("Jefe")
    _ = client.get(f"{API}/me", headers=auth(jefe))  # admin perfil
    tecnico = entorno.usuario("Tecnico")
    i = insumo("A1", minimo=3)
    _ = movimiento(tecnico.id, i, "entrada", 5)
    _ = movimiento(tecnico.id, i, "salida", 2)  # 3: not below
    assert _avisos("A1") == 0
    assert _stock(i) == {"stock": 3, "bajo_minimo": False}
    _ = movimiento(tecnico.id, i, "salida", 1)  # 2: crossing
    assert _stock(i) == {"stock": 2, "bajo_minimo": True}
    recibidos = filas(
        """
        select a.titulo, a.enlace from horarios.avisos a
          join horarios.perfiles p on p.id = a.destinatario_id
         where a.tipo = 'stock_bajo' and p.usuario_id = :u
        """,
        {"u": jefe.id},
    )
    assert recibidos == [
        {
            "titulo": f"Stock bajo: Insumo A1 ({PREFIX}A1), quedan 2 unidades (mínimo 3)",
            "enlace": "/inventario/insumos?bajo_minimo=1",
        }
    ]
    total = _avisos("A1")
    _ = movimiento(tecnico.id, i, "salida", 1)  # still below: no new aviso
    _ = movimiento(tecnico.id, i, "ajuste", -1, "Conteo")
    assert _avisos("A1") == total
    _ = movimiento(tecnico.id, i, "entrada", 6)  # 6: re-armed
    assert _avisos("A1") == total
    _ = movimiento(tecnico.id, i, "salida", 4)  # 2: new crossing
    assert _avisos("A1") == total * 2


def test_no_aviso_for_inactive_or_without_minimum(entorno: EntornoInsumos) -> None:
    del entorno
    sin_minimo = insumo("A2")
    _ = movimiento(None, sin_minimo, "entrada", 1)
    _ = movimiento(None, sin_minimo, "salida", 1)
    inactivo = insumo("A3", minimo=2)
    _ = movimiento(None, inactivo, "entrada", 3)
    _ = ejecutar_como(
        None,
        "update horarios.insumos set activo = false where id = :i",
        {"i": inactivo},
    )
    _ = movimiento(None, inactivo, "salida", 2)
    assert _avisos("A2") == 0
    assert _avisos("A3") == 0
    assert _stock(inactivo) == {"stock": 1, "bajo_minimo": False}

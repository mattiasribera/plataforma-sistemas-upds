"""Adjustments to the inventory brought by migration 0052 (actas de entrega).

- raising `stock_minimo` above the current stock sends the `stock_bajo` aviso
  once (same re-arm semantics as a movement crossing), from any editing path;
  lowering it never notifies;
- `DELETE /activos/{id}` answers 409 (suggesting «Baja») when insumo movements
  point at the asset.
"""

from collections.abc import Iterator

import pytest

from tests.activos_util import API, auth, client, cuerpo, ejecutar_como, entero, valor
from tests.insumos_util import PREFIX, EntornoInsumos, insumo, movimiento


@pytest.fixture
def entorno() -> Iterator[EntornoInsumos]:
    e = EntornoInsumos()
    yield e
    e.limpiar()


def _avisos(codigo: str) -> int:
    dato = valor(
        "select count(*) from horarios.avisos where tipo = 'stock_bajo'"
        + " and titulo like '%' || :c || '%'",
        {"c": f"{PREFIX}{codigo}"},
    )
    assert isinstance(dato, int)
    return dato


def _minimo(insumo_id: int, minimo: int) -> None:
    _ = ejecutar_como(
        None,
        "update horarios.insumos set stock_minimo = :m where id = :i",
        {"m": minimo, "i": insumo_id},
    )


def test_raising_the_minimum_above_the_stock_warns_once(entorno: EntornoInsumos) -> None:
    jefe = entorno.usuario("Jefe")
    _ = client.get(f"{API}/me", headers=auth(jefe))  # admin perfil
    i = insumo("M1", minimo=0)
    _ = movimiento(None, i, "entrada", 4)
    _minimo(i, 4)  # 4 >= 4: not below
    assert _avisos("M1") == 0
    _minimo(i, 6)  # old mínimo 4 <= stock, new mínimo 6 > stock: crossing
    titulos = valor(
        """
        select string_agg(distinct a.titulo, '|') from horarios.avisos a
          join horarios.perfiles p on p.id = a.destinatario_id
         where a.tipo = 'stock_bajo' and p.usuario_id = :u
        """,
        {"u": jefe.id},
    )
    assert titulos == f"Stock bajo: Insumo M1 ({PREFIX}M1), quedan 4 unidades (mínimo 6)"
    total = _avisos("M1")
    assert total >= 1
    _minimo(i, 8)  # already below: no new aviso
    _minimo(i, 5)  # lowering never notifies (still below)
    _minimo(i, 2)  # lowering, now above: re-armed, no aviso
    assert _avisos("M1") == total
    _minimo(i, 5)  # a new crossing
    assert _avisos("M1") == total * 2


def test_raising_the_minimum_from_zero_warns_and_api_path_too(
    entorno: EntornoInsumos,
) -> None:
    jefe = entorno.usuario("Jefe")
    _ = client.get(f"{API}/me", headers=auth(jefe))
    tecnico = entorno.usuario("Tecnico")
    i = insumo("M2", minimo=0)
    _ = movimiento(None, i, "entrada", 1)
    r = client.patch(
        f"{API}/insumos/{i}", json={"stock_minimo": 3}, headers=auth(tecnico)
    )
    assert r.status_code == 200, r.text
    total = _avisos("M2")
    assert total >= 1
    # Only the mínimo matters: an unrelated edit does not warn again
    r = client.patch(f"{API}/insumos/{i}", json={"notas": "Repisa 2"}, headers=auth(tecnico))
    assert r.status_code == 200, r.text
    assert _avisos("M2") == total


def test_no_minimum_aviso_for_an_inactive_insumo(entorno: EntornoInsumos) -> None:
    del entorno
    i = insumo("M3", minimo=0)
    _ = ejecutar_como(
        None, "update horarios.insumos set activo = false where id = :i", {"i": i}
    )
    _minimo(i, 5)
    assert _avisos("M3") == 0


def test_asset_with_insumo_movements_cannot_be_deleted(entorno: EntornoInsumos) -> None:
    tecnico = entorno.usuario("Tecnico")
    area = entorno.area("Oficina")
    h = auth(tecnico)
    r = client.post(
        f"{API}/activos",
        json={"codigo_activo": "ZZACT-AJ1", "tipo": "impresora", "area_id": area},
        headers=h,
    )
    assert r.status_code == 201, r.text
    activo_id = entero(cuerpo(r)["id"])
    i = insumo("M4")
    _ = movimiento(None, i, "entrada", 2)
    _ = movimiento(tecnico.id, i, "salida", 1, activo=activo_id)
    r = client.delete(f"{API}/activos/{activo_id}", headers=h)
    assert r.status_code == 409, r.text
    assert "Baja" in str(cuerpo(r)["detail"])
    assert valor("select count(*) from horarios.activos where id = :i", {"i": activo_id}) == 1

"""Insumos API (routers/asignacion/insumos.py): catalogue, movements, panels.

- catalogue CRUD under module `inventario`: Técnico and Jefe editar;
  Encargado, Auxiliar and Decano 403; 422 field errors; unique código;
- list filters (tipo, texto, bajo_minimo, incluir_inactivos) with stock;
- delete only without movements (409 suggests desactivar); audited;
- movements: 422 for bad combos, 409 when a salida exceeds the stock,
  signed ajustes, filters, the new stock in the answer;
- `/insumos/bajo-minimo` for panels, `/insumos/opciones` for pickers;
- the office asset timeline lists the movements linked to it.
"""

from collections.abc import Iterator
from typing import cast

import pytest

from app.models.usuario import Usuario
from tests.activos_util import API, auth, client, cuerpo, entero, lista, valor
from tests.insumos_util import PREFIX, URL, EntornoInsumos


@pytest.fixture
def entorno() -> Iterator[EntornoInsumos]:
    e = EntornoInsumos()
    yield e
    e.limpiar()


def _crear(usuario: Usuario, codigo: str, **extra: object) -> dict[str, object]:
    body: dict[str, object] = {
        "codigo": f"{PREFIX}{codigo}",
        "nombre": f"Insumo {codigo}",
        "tipo": "toner",
        **extra,
    }
    r = client.post(URL, json=body, headers=auth(usuario))
    assert r.status_code == 201, r.text
    return cuerpo(r)


def _mover(usuario: Usuario, insumo_id: object, **body: object) -> dict[str, object]:
    r = client.post(f"{URL}/{insumo_id}/movimientos", json=body, headers=auth(usuario))
    assert r.status_code == 201, r.text
    return cuerpo(r)


def _items(respuesta_json: dict[str, object]) -> list[dict[str, object]]:
    return cast(list[dict[str, object]], respuesta_json["items"])


# --- catalogue ------------------------------------------------------------------------


def test_tecnico_manages_the_catalogue(entorno: EntornoInsumos) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    nuevo = _crear(
        tecnico,
        "C1",
        nombre="  Tóner HP 85A ",
        unidad="unidad",
        stock_minimo=3,
        compatible_con="HP LaserJet P1102",
    )
    assert nuevo["nombre"] == "Tóner HP 85A"
    assert (nuevo["stock"], nuevo["bajo_minimo"], nuevo["activo"]) == (
        0,
        True,
        True,
    )  # 0 < 3
    r = client.patch(
        f"{URL}/{nuevo['id']}",
        json={"stock_minimo": 5, "notas": "Caja azul"},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert (cuerpo(r)["stock_minimo"], cuerpo(r)["notas"]) == (5, "Caja azul")
    detalle = cuerpo(client.get(f"{URL}/{nuevo['id']}", headers=h))
    assert detalle["codigo"] == f"{PREFIX}C1"
    assert detalle["movimientos"] == []
    auditoria = valor(
        'select count(*) from "AuditoriaCambios" where "Entidad" = \'Insumo\' and "UsuarioId" = :u',
        {"u": tecnico.id},
    )
    assert auditoria == 2  # crear + editar
    assert client.delete(f"{URL}/{nuevo['id']}", headers=h).status_code == 204
    assert client.get(f"{URL}/{nuevo['id']}", headers=h).status_code == 404
    assert (
        valor(
            'select "Accion" from "AuditoriaCambios" where "Entidad" = \'Insumo\''
            + ' and "UsuarioId" = :u order by "Id" desc limit 1',
            {"u": tecnico.id},
        )
        == "eliminar"
    )


@pytest.mark.parametrize("role", ["Encargado", "Auxiliar", "Decano"])
def test_other_roles_get_403(role: str, entorno: EntornoInsumos) -> None:
    usuario = entorno.usuario(role)
    h = auth(usuario)
    assert client.get(URL, headers=h).status_code == 403
    assert client.get(f"{URL}/bajo-minimo", headers=h).status_code == 403
    assert client.get(f"{URL}/movimientos", headers=h).status_code == 403
    r = client.post(
        URL, json={"codigo": f"{PREFIX}X", "nombre": "Nada", "tipo": "otro"}, headers=h
    )
    assert r.status_code == 403


@pytest.mark.parametrize(
    "extra",
    [
        {"tipo": "papel"},
        {"unidad": "litro"},
        {"stock_minimo": -1},
        {"codigo": "   "},
        {"codigo": "x" * 41},
        {"nombre": "X"},
        {"compatible_con": "x" * 201},
        {"notas": "x" * 501},
        {"color": "rojo"},
    ],
)
def test_create_validation_422(
    extra: dict[str, object], entorno: EntornoInsumos
) -> None:
    jefe = entorno.usuario("Jefe")
    body: dict[str, object] = {
        "codigo": f"{PREFIX}V1",
        "nombre": "Válido",
        "tipo": "otro",
        **extra,
    }
    r = client.post(URL, json=body, headers=auth(jefe))
    assert r.status_code == 422, r.text


def test_unique_code_422_and_required_fields_cannot_be_nulled(
    entorno: EntornoInsumos,
) -> None:
    jefe = entorno.usuario("Jefe")
    h = auth(jefe)
    primero = _crear(jefe, "U1")
    segundo = _crear(jefe, "U2")
    r = client.post(
        URL,
        json={"codigo": f" {PREFIX}U1 ", "nombre": "Otro", "tipo": "otro"},
        headers=h,
    )
    assert r.status_code == 422
    assert "Ya existe un insumo con el código" in r.text
    r = client.patch(
        f"{URL}/{segundo['id']}", json={"codigo": f"{PREFIX}U1"}, headers=h
    )
    assert r.status_code == 422
    r = client.patch(f"{URL}/{primero['id']}", json={"nombre": None}, headers=h)
    assert r.status_code == 422
    assert (
        client.patch(f"{URL}/999999999", json={"notas": "x"}, headers=h).status_code
        == 404
    )


def test_list_filters_and_stock(entorno: EntornoInsumos) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    toner = _crear(tecnico, "F1", nombre="Tóner Brother", stock_minimo=2)
    cable = _crear(tecnico, "F2", nombre="Cable UTP", tipo="cable", unidad="metro")
    oculto = _crear(tecnico, "F3", nombre="Mouse viejo", tipo="periferico")
    _ = _mover(tecnico, cable["id"], tipo_movimiento="entrada", cantidad=50)
    _ = _mover(tecnico, toner["id"], tipo_movimiento="entrada", cantidad=1)
    r = client.patch(f"{URL}/{oculto['id']}", json={"activo": False}, headers=h)
    assert r.status_code == 200

    def codigos(**params: str) -> list[object]:
        r = client.get(URL, params={"texto": PREFIX, **params}, headers=h)
        assert r.status_code == 200, r.text
        return [i["codigo"] for i in _items(cuerpo(r))]

    assert codigos() == [f"{PREFIX}F1", f"{PREFIX}F2"]
    assert codigos(incluir_inactivos="true") == [
        f"{PREFIX}F1",
        f"{PREFIX}F2",
        f"{PREFIX}F3",
    ]
    assert codigos(tipo="cable") == [f"{PREFIX}F2"]
    assert codigos(bajo_minimo="true") == [f"{PREFIX}F1"]
    r = client.get(URL, params={"texto": "toner brother"}, headers=h)
    filas = [i for i in _items(cuerpo(r)) if i["id"] == toner["id"]]
    assert filas and (filas[0]["stock"], filas[0]["bajo_minimo"]) == (1, True)


# --- movements ------------------------------------------------------------------------


def test_movements_stock_and_409(entorno: EntornoInsumos) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Contabilidad")
    insumo = _crear(tecnico, "M1", stock_minimo=3)
    r = _mover(
        tecnico,
        insumo["id"],
        tipo_movimiento="entrada",
        cantidad=5,
        referencia=" FAC-77 ",
    )
    assert (r["stock"], r["bajo_minimo"]) == (5, False)
    movimiento = cast(dict[str, object], r["movimiento"])
    assert movimiento["referencia"] == "FAC-77"
    assert movimiento["por"] == tecnico.display_name
    r = _mover(
        tecnico, insumo["id"], tipo_movimiento="salida", cantidad=3, area_id=area
    )
    assert (r["stock"], r["bajo_minimo"]) == (2, True)
    r2 = client.post(
        f"{URL}/{insumo['id']}/movimientos",
        json={"tipo_movimiento": "salida", "cantidad": 5},
        headers=h,
    )
    assert r2.status_code == 409
    assert r2.json()["detail"]["message"] == "Stock insuficiente: quedan 2 unidades"
    # two sequential salidas: the second one overdraws
    _ = _mover(tecnico, insumo["id"], tipo_movimiento="salida", cantidad=2)
    r2 = client.post(
        f"{URL}/{insumo['id']}/movimientos",
        json={"tipo_movimiento": "salida", "cantidad": 1},
        headers=h,
    )
    assert r2.status_code == 409
    r = _mover(
        tecnico, insumo["id"], tipo_movimiento="ajuste", cantidad=4, motivo="Conteo"
    )
    assert r["stock"] == 4
    r = _mover(
        tecnico, insumo["id"], tipo_movimiento="ajuste", cantidad=-6, motivo="Faltante"
    )
    assert r["stock"] == -2
    historia = cuerpo(client.get(f"{URL}/{insumo['id']}/movimientos", headers=h))
    assert historia["total"] == 5
    primero = _items(historia)[0]
    assert (primero["tipo_movimiento"], primero["cantidad"], primero["delta"]) == (
        "ajuste",
        -6,
        -6,
    )
    con_area = [m for m in _items(historia) if m["area_id"] == area]
    assert len(con_area) == 1 and con_area[0]["area_nombre"]
    detalle = cuerpo(client.get(f"{URL}/{insumo['id']}", headers=h))
    assert len(cast(list[object], detalle["movimientos"])) == 5
    # with movements it cannot be deleted
    r2 = client.delete(f"{URL}/{insumo['id']}", headers=h)
    assert r2.status_code == 409
    assert "desactívalo" in r2.text


@pytest.mark.parametrize(
    "body",
    [
        {"tipo_movimiento": "entrada", "cantidad": 0},
        {"tipo_movimiento": "salida", "cantidad": -1},
        {"tipo_movimiento": "ajuste", "cantidad": 0, "motivo": "Conteo"},
        {"tipo_movimiento": "ajuste", "cantidad": 2},
        {"tipo_movimiento": "ajuste", "cantidad": 2, "motivo": "   "},
        {"tipo_movimiento": "prestamo", "cantidad": 1},
        {"tipo_movimiento": "entrada", "cantidad": 1, "referencia": "x" * 121},
        {"tipo_movimiento": "entrada", "cantidad": 1, "motivo": "x" * 301},
        {"tipo_movimiento": "entrada", "cantidad": 1, "area_id": 999999999},
        {"tipo_movimiento": "entrada", "cantidad": 1, "activo_id": 999999999},
        {"tipo_movimiento": "entrada", "cantidad": 1, "atencion_id": 999999999},
        {"tipo_movimiento": "entrada", "cantidad": 1000001},
    ],
)
def test_movement_validation_422(
    body: dict[str, object], entorno: EntornoInsumos
) -> None:
    jefe = entorno.usuario("Jefe")
    insumo = _crear(jefe, "V2")
    r = client.post(f"{URL}/{insumo['id']}/movimientos", json=body, headers=auth(jefe))
    assert r.status_code == 422, r.text


def test_inactive_insumo_takes_no_movements(entorno: EntornoInsumos) -> None:
    jefe = entorno.usuario("Jefe")
    h = auth(jefe)
    insumo = _crear(jefe, "D1", activo=False)
    r = client.post(
        f"{URL}/{insumo['id']}/movimientos",
        json={"tipo_movimiento": "entrada", "cantidad": 1},
        headers=h,
    )
    assert r.status_code == 409
    assert "desactivado" in r.text
    assert (
        client.post(
            f"{URL}/999999999/movimientos",
            json={"tipo_movimiento": "entrada", "cantidad": 1},
            headers=h,
        ).status_code
        == 404
    )


def test_global_movements_filters(entorno: EntornoInsumos) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Biblioteca")
    a = _crear(tecnico, "G1")
    b = _crear(tecnico, "G2", tipo="cable")
    _ = _mover(tecnico, a["id"], tipo_movimiento="entrada", cantidad=4)
    _ = _mover(tecnico, a["id"], tipo_movimiento="salida", cantidad=1, area_id=area)
    _ = _mover(tecnico, b["id"], tipo_movimiento="entrada", cantidad=2)
    hoy = valor("select (now() at time zone 'America/La_Paz')::date")

    def ids(**params: str | int) -> list[object]:
        r = client.get(f"{URL}/movimientos", params=params, headers=h)
        assert r.status_code == 200, r.text
        return [
            (m["insumo_codigo"], m["tipo_movimiento"])
            for m in _items(cuerpo(r))
            if str(m["insumo_codigo"]).startswith(PREFIX)
        ]

    assert ids(area_id=area) == [(f"{PREFIX}G1", "salida")]
    assert sorted(cast(list[tuple[str, str]], ids(tipo="entrada"))) == [
        (f"{PREFIX}G1", "entrada"),
        (f"{PREFIX}G2", "entrada"),
    ]
    assert len(ids(desde=str(hoy), hasta=str(hoy), por_pagina=100)) == 3
    assert ids(desde="2000-01-01", hasta="2000-01-02") == []
    r = client.get(
        f"{URL}/movimientos",
        params={"desde": "2025-02-01", "hasta": "2025-01-01"},
        headers=h,
    )
    assert r.status_code == 422


# --- panels and pickers -----------------------------------------------------------------


def test_bajo_minimo_panel_and_picker(entorno: EntornoInsumos) -> None:
    jefe = entorno.usuario("Jefe")
    h = auth(jefe)
    bajo = _crear(jefe, "B1", stock_minimo=2)
    ok = _crear(jefe, "B2", stock_minimo=1)
    _ = _crear(jefe, "B3", activo=False, stock_minimo=5)
    _ = _mover(jefe, ok["id"], tipo_movimiento="entrada", cantidad=3)
    panel = cuerpo(client.get(f"{URL}/bajo-minimo", headers=h))
    propios = [
        i
        for i in cast(list[dict[str, object]], panel["items"])
        if i["id"] == bajo["id"]
    ]
    assert len(propios) == 1 and (propios[0]["stock"], propios[0]["stock_minimo"]) == (
        0,
        2,
    )
    assert entero(panel["conteo"]) >= 1
    assert all(
        i["id"] != ok["id"] for i in cast(list[dict[str, object]], panel["items"])
    )
    for role in ("Tecnico", "Jefe", "Decano"):  # Decano resolves Soporte tickets
        r = client.get(
            f"{URL}/opciones",
            params={"texto": f"{PREFIX}B"},
            headers=auth(entorno.usuario(role)),
        )
        assert r.status_code == 200, r.text
        assert [(o["codigo"], o["stock"]) for o in lista(r)] == [
            (f"{PREFIX}B1", 0),
            (f"{PREFIX}B2", 3),
        ]
    r = client.get(f"{URL}/opciones", headers=auth(entorno.usuario("Auxiliar")))
    assert r.status_code == 403


def test_asset_timeline_lists_linked_movements(entorno: EntornoInsumos) -> None:
    jefe = entorno.usuario("Jefe")
    h = auth(jefe)
    area = entorno.area("Rectorado")
    r = client.post(
        f"{API}/activos",
        json={
            "codigo_activo": f"ZZACT-{entorno.tag}",
            "tipo": "impresora",
            "area_id": area,
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    activo = cuerpo(r)
    insumo = _crear(jefe, "T1", nombre="Tóner 85A")
    _ = _mover(jefe, insumo["id"], tipo_movimiento="entrada", cantidad=2)
    _ = _mover(
        jefe,
        insumo["id"],
        tipo_movimiento="salida",
        cantidad=1,
        activo_id=activo["id"],
        motivo="Cambio de tóner",
    )
    linea = _items(
        cuerpo(client.get(f"{API}/activos/{activo['id']}/historial", headers=h))
    )
    eventos = [e for e in linea if e["tipo"] == "insumo"]
    assert len(eventos) == 1
    assert eventos[0]["subtipo"] == "salida"
    assert eventos[0]["titulo"] == f"Tóner 85A ({PREFIX}T1)"
    assert eventos[0]["detalle"] == "1 unidad"
    assert eventos[0]["valor_anterior"] == "Cambio de tóner"
    assert eventos[0]["por"] == jefe.display_name

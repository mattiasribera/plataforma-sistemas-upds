"""Actas de entrega API (routers/asignacion/actas.py): drafts, validation, firma.

- module `actas`: Técnico and Jefe editar; Encargado, Auxiliar, Decano 403;
- borrador CRUD (items replaced on PATCH, only a borrador is edited/deleted);
- 422 for duplicates / bad items / unknown references, 409 for a baja asset,
  an asset in another open borrador or an inactive insumo;
- list filters (estado, área, texto, fechas) and pagination;
- pickers say which assets are in an open borrador;
- firma upload/serve/replace (old file removed), 409 on an anulada acta.
"""

import io
from collections.abc import Iterator
from typing import cast

import pytest
from PIL import Image

from app.models.usuario import Usuario
from app.services.asignacion import fotos
from tests.actas_util import CARPETA_FIRMAS, URL, EntornoActas, activo
from tests.activos_util import API, auth, client, cuerpo, ejecutar_como, lista, valor
from tests.insumos_util import insumo, movimiento


@pytest.fixture
def entorno() -> Iterator[EntornoActas]:
    e = EntornoActas()
    yield e
    e.limpiar()


def _items(respuesta_json: dict[str, object]) -> list[dict[str, object]]:
    return cast(list[dict[str, object]], respuesta_json["items"])


def _borrador(usuario: Usuario, area: int, items: list[dict[str, object]], **extra: object) -> dict[str, object]:
    body: dict[str, object] = {"area_id": area, "receptor_nombre": "Ana Pérez", "items": items, **extra}
    r = client.post(URL, json=body, headers=auth(usuario))
    assert r.status_code == 201, r.text
    return cuerpo(r)


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", (40, 20), (0, 0, 0, 0)).save(buf, "PNG")
    return buf.getvalue()


# --- drafts -----------------------------------------------------------------------------


def test_tecnico_drafts_edits_and_deletes(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Contabilidad")
    otra = entorno.area("Rectorado")
    pc = activo(area, "API1", marca="HP", modelo="ProDesk", numero_serie="SN-API1")
    ins = insumo("API1")
    _ = movimiento(None, ins, "entrada", 4)
    nuevo = _borrador(
        tecnico,
        area,
        [{"activo_id": pc}, {"insumo_id": ins, "cantidad": 2}],
        receptor_ci=" 1234567 LP ",
        receptor_cargo="Contadora",
        ubicacion_destino="Oficina 2",
        observaciones="",
    )
    assert (nuevo["estado"], nuevo["numero"], nuevo["emisor_id"]) == ("borrador", None, tecnico.id)
    assert (nuevo["receptor_ci"], nuevo["observaciones"]) == ("1234567 LP", None)
    assert cast(list[str], nuevo["ruta_area"])[-1].startswith("Contabilidad")
    items = _items(nuevo)
    assert [(i["codigo_activo"], i["marca"], i["numero_serie"]) for i in items if i["activo_id"]] == [
        ("ZZACT-API1", "HP", "SN-API1")
    ]
    linea = next(i for i in items if i["insumo_id"])
    assert (linea["insumo_codigo"], linea["cantidad"], linea["stock"], linea["unidad"]) == (
        "ZZINS-API1",
        2,
        4,
        "unidad",
    )
    # PATCH replaces the items and only the fields sent
    r = client.patch(
        f"{URL}/{nuevo['id']}",
        json={"area_id": otra, "items": [{"insumo_id": ins, "cantidad": 1}]},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert (cuerpo(r)["area_id"], cuerpo(r)["receptor_cargo"]) == (otra, "Contadora")
    assert [(i["insumo_id"], i["cantidad"]) for i in _items(cuerpo(r))] == [(ins, 1)]
    r = client.patch(f"{URL}/{nuevo['id']}", json={"receptor_nombre": None}, headers=h)
    assert r.status_code == 422, r.text
    detalle = cuerpo(client.get(f"{URL}/{nuevo['id']}", headers=h))
    assert detalle["total_items"] == 1
    assert client.delete(f"{URL}/{nuevo['id']}", headers=h).status_code == 204
    assert client.get(f"{URL}/{nuevo['id']}", headers=h).status_code == 404
    assert valor("select count(*) from \"AuditoriaCambios\" where \"Entidad\" = 'acta' and \"UsuarioId\" = :u", {"u": tecnico.id}) == 3


def test_only_a_borrador_is_edited_or_deleted(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Caja")
    nuevo = _borrador(tecnico, area, [])
    _ = ejecutar_como(
        None,
        "update horarios.actas set estado = 'emitida', numero = 'ACTA-2099-950', anio = 2099,"
        + " emitida_en = now() where id = :i",
        {"i": nuevo["id"]},
    )
    r = client.patch(f"{URL}/{nuevo['id']}", json={"receptor_nombre": "Otro"}, headers=h)
    assert r.status_code == 409, r.text
    assert client.delete(f"{URL}/{nuevo['id']}", headers=h).status_code == 409


@pytest.mark.parametrize("role", ["Encargado", "Auxiliar", "Decano"])
def test_other_roles_get_403(role: str, entorno: EntornoActas) -> None:
    area = entorno.area("Caja")
    nuevo = _borrador(entorno.usuario("Jefe"), area, [])
    h = auth(entorno.usuario(role))
    assert client.get(URL, headers=h).status_code == 403
    assert client.get(f"{URL}/{nuevo['id']}", headers=h).status_code == 403
    body = {"area_id": area, "receptor_nombre": "Ana Pérez"}
    assert client.post(URL, json=body, headers=h).status_code == 403
    assert client.patch(f"{URL}/{nuevo['id']}", json=body, headers=h).status_code == 403
    assert client.delete(f"{URL}/{nuevo['id']}", headers=h).status_code == 403
    assert client.post(f"{URL}/{nuevo['id']}/emitir", headers=h).status_code == 403
    assert client.get(f"{URL}/{nuevo['id']}/firma", headers=h).status_code == 403


@pytest.mark.parametrize(
    "items",
    [
        [{"activo_id": 1, "insumo_id": 1}],
        [{}],
        [{"activo_id": 1, "cantidad": 2}],
        [{"insumo_id": 1, "cantidad": 0}],
        [{"insumo_id": 1, "cantidad": 1}, {"insumo_id": 1, "cantidad": 2}],
        [{"activo_id": 1}, {"activo_id": 1}],
    ],
)
def test_item_shape_422(items: list[dict[str, object]], entorno: EntornoActas) -> None:
    area = entorno.area("Caja")
    body = {"area_id": area, "receptor_nombre": "Ana Pérez", "items": items}
    r = client.post(URL, json=body, headers=auth(entorno.usuario("Tecnico")))
    assert r.status_code == 422, r.text


def test_references_422_and_conflicts_409(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Caja")
    base: dict[str, object] = {"area_id": area, "receptor_nombre": "Ana Pérez"}
    for malo in (
        {"area_id": 999999999},
        {"receptor_nombre": " A "},
        {"receptor_ci": "1" * 21},
        {"items": [{"activo_id": 999999999}]},
        {"items": [{"insumo_id": 999999999, "cantidad": 1}]},
    ):
        r = client.post(URL, json={**base, **malo}, headers=h)
        assert r.status_code == 422, (malo, r.text)
    baja = activo(area, "BAJA1", estado="baja")
    r = client.post(URL, json={**base, "items": [{"activo_id": baja}]}, headers=h)
    assert r.status_code == 409, r.text
    assert "dado de baja" in str(cuerpo(r)["detail"])
    inactivo = insumo("OFF1")
    _ = ejecutar_como(None, "update horarios.insumos set activo = false where id = :i", {"i": inactivo})
    r = client.post(URL, json={**base, "items": [{"insumo_id": inactivo, "cantidad": 1}]}, headers=h)
    assert r.status_code == 409, r.text
    # an asset in another open borrador
    pc = activo(area, "DOS1")
    primero = _borrador(tecnico, area, [{"activo_id": pc}])
    r = client.post(URL, json={**base, "items": [{"activo_id": pc}]}, headers=h)
    assert r.status_code == 409, r.text
    assert f"#{primero['id']}" in str(cuerpo(r)["detail"])
    segundo = _borrador(tecnico, area, [])
    r = client.patch(f"{URL}/{segundo['id']}", json={"items": [{"activo_id": pc}]}, headers=h)
    assert r.status_code == 409, r.text
    # the same draft can keep its own asset when edited
    r = client.patch(f"{URL}/{primero['id']}", json={"items": [{"activo_id": pc}]}, headers=h)
    assert r.status_code == 200, r.text


def test_list_filters_and_pagination(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Caja")
    otra = entorno.area("Biblioteca")
    a = _borrador(tecnico, area, [], receptor_nombre="Zulema Quispe")
    b = _borrador(tecnico, otra, [], receptor_nombre="Mario Flores")
    _ = ejecutar_como(
        None,
        "update horarios.actas set estado = 'emitida', numero = 'ACTA-2099-960', anio = 2099,"
        + " emitida_en = now() where id = :i",
        {"i": b["id"]},
    )
    mios = {"area_id": area}
    datos = cuerpo(client.get(URL, params=mios, headers=h))
    assert [i["id"] for i in _items(datos)] == [a["id"]]
    assert datos["total"] == 1
    datos = cuerpo(client.get(URL, params={"estado": "emitida", "area_id": otra}, headers=h))
    assert [i["numero"] for i in _items(datos)] == ["ACTA-2099-960"]
    datos = cuerpo(client.get(URL, params={"texto": "zulema", "area_id": area}, headers=h))
    assert [i["id"] for i in _items(datos)] == [a["id"]]
    datos = cuerpo(client.get(URL, params={"texto": "acta-2099-960"}, headers=h))
    assert [i["id"] for i in _items(datos)] == [b["id"]]
    datos = cuerpo(client.get(URL, params={"hasta": "2000-01-01", "area_id": area}, headers=h))
    assert datos["total"] == 0
    assert client.get(URL, params={"desde": "2026-02-01", "hasta": "2026-01-01"}, headers=h).status_code == 422
    datos = cuerpo(client.get(URL, params={"por_pagina": 1, "pagina": 1}, headers=h))
    assert (len(_items(datos)), datos["por_pagina"]) == (1, 1)


def test_pickers_flag_assets_in_an_open_draft(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Caja")
    pc = activo(area, "PK1")
    libre = activo(area, "PK2")
    borrador = _borrador(tecnico, area, [{"activo_id": pc}])
    opciones = lista(client.get(f"{API}/activos/opciones", params={"texto": "ZZACT-PK"}, headers=h))
    marca = {o["id"]: o["acta_borrador_id"] for o in opciones}
    assert marca == {pc: borrador["id"], libre: None}


# --- firma ------------------------------------------------------------------------------


def test_firma_upload_serve_replace_and_anulada(entorno: EntornoActas) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Caja")
    nuevo = _borrador(tecnico, area, [])
    url = f"{URL}/{nuevo['id']}/firma"
    assert client.get(url, headers=h).status_code == 404
    r = client.post(url, data={"tipo": "dibujada"}, files={"archivo": ("firma.png", _png(), "image/png")}, headers=h)
    assert r.status_code == 200, r.text
    assert (cuerpo(r)["firma_tipo"], cuerpo(r)["tiene_firma"]) == ("dibujada", True)
    primera = cast(str, valor("select firma_path from horarios.actas where id = :i", {"i": nuevo["id"]}))
    ruta = fotos.resolve(primera, CARPETA_FIRMAS)
    assert ruta is not None and ruta.is_file()
    r = client.get(url, headers=h)
    assert (r.status_code, r.headers["content-type"]) == (200, "image/webp")
    r = client.post(url, data={"tipo": "foto"}, files={"archivo": ("f.png", _png(), "image/png")}, headers=h)
    assert r.status_code == 200, r.text
    assert not ruta.exists()  # the previous file is removed
    r = client.post(url, data={"tipo": "sello"}, files={"archivo": ("f.png", _png(), "image/png")}, headers=h)
    assert r.status_code == 422, r.text
    r = client.post(url, data={"tipo": "foto"}, files={"archivo": ("f.txt", b"hola", "text/plain")}, headers=h)
    assert r.status_code == 415, r.text
    _ = ejecutar_como(
        None,
        "update horarios.actas set estado = 'anulada', numero = 'ACTA-2099-970', anio = 2099,"
        + " emitida_en = now(), anulada_en = now(), motivo_anulacion = 'Prueba' where id = :i",
        {"i": nuevo["id"]},
    )
    r = client.post(url, data={"tipo": "foto"}, files={"archivo": ("f.png", _png(), "image/png")}, headers=h)
    assert r.status_code == 409, r.text
    assert client.get(url, headers=h).status_code == 200  # still served

"""Office assets API (routers/asignacion/activos.py) and its links.

- CRUD under module `inventario`: Técnico and Jefe editar; Encargado,
  Auxiliar and Decano 403;
- 422s for tipo, estado, mac, ip, dates, unknown área, duplicate código/serie;
- list filters and pagination; detail with área path;
- timeline: history (attributed, área names), linked Soporte tickets and
  expirations; delete 409 while referenced;
- Soporte tickets carry `activo_id`; a warranty linked to an asset warns in
  the bell like any other item (30/15/7 days).
"""

from collections.abc import Iterator
from datetime import date, timedelta
from typing import cast

import pytest

from app.models.usuario import Usuario
from tests.activos_util import (
    API,
    PREFIX,
    URL,
    VENC_PREFIX,
    Entorno,
    auth,
    client,
    cuerpo,
    entero,
    lista,
    valor,
)


@pytest.fixture
def entorno() -> Iterator[Entorno]:
    e = Entorno()
    yield e
    e.limpiar()


def _crear(usuario: Usuario, area: int, codigo: str, **extra: object) -> dict[str, object]:
    body: dict[str, object] = {
        "codigo_activo": f"{PREFIX}{codigo}",
        "tipo": "pc",
        "area_id": area,
        **extra,
    }
    r = client.post(URL, json=body, headers=auth(usuario))
    assert r.status_code == 201, r.text
    return cuerpo(r)


def _items(respuesta_json: dict[str, object]) -> list[dict[str, object]]:
    return cast(list[dict[str, object]], respuesta_json["items"])


# --- permissions --------------------------------------------------------------------


def test_tecnico_can_manage_assets(entorno: Entorno) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Contabilidad")
    activo = _crear(
        tecnico,
        area,
        "P1",
        marca=" HP ",
        modelo="ProDesk 400",
        numero_serie="SN-ZZ-P1",
        ip="192.0.2.5",
        mac="aa:bb:cc:dd:ee:ff",
        responsable="Ana Pérez",
        fecha_compra="2024-01-10",
        garantia_hasta="2027-01-10",
    )
    assert activo["marca"] == "HP"
    assert activo["estado"] == "operativo"
    assert activo["ip"] == "192.0.2.5"
    assert activo["area_nombre"] == f"Contabilidad {entorno.tag}"
    assert activo["ruta_area"] == [f"ZZACT sector {entorno.tag}", f"Contabilidad {entorno.tag}"]
    r = client.patch(f"{URL}/{activo['id']}", json={"notas": "Revisado"}, headers=h)
    assert r.status_code == 200, r.text
    assert cuerpo(r)["notas"] == "Revisado"
    r = client.delete(f"{URL}/{activo['id']}", headers=h)
    assert r.status_code == 204, r.text
    assert client.get(f"{URL}/{activo['id']}", headers=h).status_code == 404


@pytest.mark.parametrize("role", ["Encargado", "Auxiliar", "Decano"])
def test_other_roles_get_403(role: str, entorno: Entorno) -> None:
    area = entorno.area("Caja")
    activo = _crear(entorno.usuario("Jefe"), area, "R1")
    h = auth(entorno.usuario(role))
    assert client.get(URL, headers=h).status_code == 403
    assert client.get(f"{URL}/{activo['id']}", headers=h).status_code == 403
    assert client.get(f"{URL}/{activo['id']}/historial", headers=h).status_code == 403
    body = {"codigo_activo": f"{PREFIX}R2", "tipo": "pc", "area_id": area}
    assert client.post(URL, json=body, headers=h).status_code == 403
    assert client.patch(f"{URL}/{activo['id']}", json={"estado": "baja"}, headers=h).status_code == 403
    assert client.delete(f"{URL}/{activo['id']}", headers=h).status_code == 403


# --- validation ---------------------------------------------------------------------


@pytest.mark.parametrize(
    "extra",
    [
        {"tipo": "nevera"},
        {"estado": "perdido"},
        {"mac": "00:11:22:33:44"},
        {"ip": "300.1.1.1"},
        {"fecha_compra": "2025-05-01", "garantia_hasta": "2025-04-01"},
        {"codigo_activo": "  "},
        {"notas": "x" * 501},
        {"color": "rojo"},
    ],
)
def test_create_validation_422(extra: dict[str, object], entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Legal")
    body: dict[str, object] = {"codigo_activo": f"{PREFIX}V1", "tipo": "pc", "area_id": area, **extra}
    r = client.post(URL, json=body, headers=auth(jefe))
    assert r.status_code == 422, r.text


def test_unique_codigo_serie_and_area_422(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    h = auth(jefe)
    area = entorno.area("Compras")
    primero = _crear(jefe, area, "D1", numero_serie="SN-ZZ-D1")
    segundo = _crear(jefe, area, "D2")
    for body in (
        {"codigo_activo": f"{PREFIX}D1", "tipo": "pc", "area_id": area},
        {"codigo_activo": f"{PREFIX}D3", "tipo": "pc", "area_id": area, "numero_serie": "SN-ZZ-D1"},
        {"codigo_activo": f"{PREFIX}D4", "tipo": "pc", "area_id": -5},
    ):
        r = client.post(URL, json=body, headers=h)
        assert r.status_code == 422, r.text
    assert "código" in str(cuerpo(client.post(URL, json={"codigo_activo": f"{PREFIX}D1", "tipo": "pc", "area_id": area}, headers=h))["detail"])
    r = client.patch(f"{URL}/{segundo['id']}", json={"codigo_activo": f"{PREFIX}D1"}, headers=h)
    assert r.status_code == 422, r.text
    r = client.patch(f"{URL}/{segundo['id']}", json={"numero_serie": "SN-ZZ-D1"}, headers=h)
    assert r.status_code == 422, r.text
    r = client.patch(f"{URL}/{segundo['id']}", json={"estado": None}, headers=h)
    assert r.status_code == 422, r.text
    # Saving its own código again is fine
    r = client.patch(f"{URL}/{primero['id']}", json={"codigo_activo": f"{PREFIX}D1"}, headers=h)
    assert r.status_code == 200, r.text


# --- list ---------------------------------------------------------------------------


def test_list_filters_and_pagination(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    h = auth(jefe)
    a1 = entorno.area("Admisiones")
    a2 = entorno.area("Bienestar")
    _ = _crear(jefe, a1, "L1", tipo="impresora", marca="Epson", responsable="Mónica")
    _ = _crear(jefe, a1, "L2", tipo="pc", estado="mantenimiento")
    _ = _crear(jefe, a2, "L3", tipo="pc", ubicacion="Oficina 204")

    def codigos(**params: str | int) -> list[str]:
        r = client.get(URL, params={"texto": PREFIX + "L", **params}, headers=h)
        assert r.status_code == 200, r.text
        return [str(i["codigo_activo"]) for i in _items(cuerpo(r))]

    assert codigos() == [f"{PREFIX}L1", f"{PREFIX}L2", f"{PREFIX}L3"]
    assert codigos(tipo="pc") == [f"{PREFIX}L2", f"{PREFIX}L3"]
    assert codigos(estado="mantenimiento") == [f"{PREFIX}L2"]
    assert codigos(area_id=a2) == [f"{PREFIX}L3"]
    assert codigos(texto="monica epson") == [f"{PREFIX}L1"]
    assert codigos(texto="oficina 204") == [f"{PREFIX}L3"]
    r = client.get(URL, params={"area_id": a1, "por_pagina": 1, "pagina": 2}, headers=h)
    pagina = cuerpo(r)
    assert (pagina["total"], pagina["pagina"], pagina["por_pagina"]) == (2, 2, 1)
    assert [i["codigo_activo"] for i in _items(pagina)] == [f"{PREFIX}L2"]
    assert client.get(URL, params={"tipo": "nevera"}, headers=h).status_code == 422


# --- history and timeline -------------------------------------------------------------


def test_timeline_shows_changes_with_names_and_attribution(entorno: Entorno) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    origen = entorno.area("Biblioteca")
    destino = entorno.area("Sistemas")
    activo = _crear(tecnico, origen, "H1", responsable="Ana")
    r = client.patch(
        f"{URL}/{activo['id']}",
        json={"estado": "mantenimiento", "area_id": destino},
        headers=h,
    )
    assert r.status_code == 200, r.text
    r = client.get(f"{URL}/{activo['id']}/historial", headers=h)
    assert r.status_code == 200, r.text
    linea = _items(cuerpo(r))
    cambios = {str(e["subtipo"]): e for e in linea if e["tipo"] == "historial"}
    assert set(cambios) == {"alta", "estado", "area"}
    assert (cambios["estado"]["anterior"], cambios["estado"]["nuevo"]) == ("operativo", "mantenimiento")
    assert (cambios["area"]["anterior"], cambios["area"]["nuevo"]) == (
        f"Biblioteca {entorno.tag}",
        f"Sistemas {entorno.tag}",
    )
    for evento in cambios.values():
        assert evento["por"] == tecnico.display_name
    assert linea[-1]["subtipo"] == "alta"  # newest first


def test_tickets_link_assets_and_block_delete(entorno: Entorno) -> None:
    tecnico = entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = entorno.area("Tesorería")
    activo = _crear(tecnico, area, "T1")
    otro = _crear(tecnico, area, "T2")
    ticket: dict[str, object] = {
        "area_id": area,
        "medio_solicitud": "Interno",
        "usuario_solicitante": "ADM",
        "categoria": "Otros",
        "descripcion": "zzact impresora atascada",
        "solucion": "Se limpió el rodillo",
        "activo_id": activo["id"],
    }
    r = client.post("/api/atenciones/batch", json={"atenciones": [ticket]}, headers=h)
    assert r.status_code == 200, r.text
    mias = lista(client.get("/api/atenciones", headers=h))
    creada = next(a for a in mias if a["descripcion"] == "zzact impresora atascada")
    assert creada["activo_id"] == activo["id"]
    # Re-link it with the edit form, then an unknown asset is refused
    r = client.put(f"/api/atenciones/{creada['id']}", json={"activo_id": otro["id"]}, headers=h)
    assert r.status_code == 204, r.text
    assert valor('select "ActivoId" from "Atenciones" where "Id" = :i', {"i": creada["id"]}) == otro["id"]
    r = client.put(f"/api/atenciones/{creada['id']}", json={"activo_id": 999999999}, headers=h)
    assert r.status_code == 400, r.text
    # Omitting activo_id keeps the link; an explicit null removes it
    r = client.put(f"/api/atenciones/{creada['id']}", json={"observaciones": "zz sin cambio"}, headers=h)
    assert r.status_code == 204, r.text
    assert valor('select "ActivoId" from "Atenciones" where "Id" = :i', {"i": creada["id"]}) == otro["id"]
    r = client.put(f"/api/atenciones/{creada['id']}", json={"activo_id": None}, headers=h)
    assert r.status_code == 204, r.text
    assert valor('select "ActivoId" from "Atenciones" where "Id" = :i', {"i": creada["id"]}) is None
    r = client.put(f"/api/atenciones/{creada['id']}", json={"activo_id": otro["id"]}, headers=h)
    assert r.status_code == 204, r.text
    bad = {**ticket, "activo_id": 999999999}
    r = client.post("/api/atenciones/batch", json={"atenciones": [bad]}, headers=h)
    assert r.status_code == 400, r.text

    linea = _items(cuerpo(client.get(f"{URL}/{otro['id']}/historial", headers=h)))
    atencion = next(e for e in linea if e["tipo"] == "atencion")
    assert (atencion["id"], atencion["titulo"]) == (creada["id"], "zzact impresora atascada")
    r = client.delete(f"{URL}/{otro['id']}", headers=h)
    assert r.status_code == 409, r.text
    assert "Baja" in str(cuerpo(r)["detail"])
    assert cuerpo(client.get(f"{URL}/{otro['id']}", headers=h))["total_atenciones"] == 1


def _avisos_vencimiento(usuario: Usuario) -> list[dict[str, object]]:
    r = client.get(f"{API}/avisos", params={"limite": 100}, headers=auth(usuario))
    assert r.status_code == 200, r.text
    return [a for a in lista(r) if a["tipo"] == "vencimiento"]


def test_warranty_linked_to_asset_warns_and_blocks_delete(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    h = auth(jefe)
    area = entorno.area("Rectorado")
    activo = _crear(jefe, area, "G1", tipo="laptop")
    hoy = cast(date, valor("select (now() at time zone 'America/La_Paz')::date"))
    body: dict[str, object] = {
        "tipo": "garantia",
        "nombre": f"{VENC_PREFIX}garantía laptop",
        "fecha_vencimiento": (hoy + timedelta(days=25)).isoformat(),
        "activo_id": activo["id"],
    }
    r = client.post(f"{API}/vencimientos", json=body, headers=h)
    assert r.status_code == 201, r.text
    venc = cuerpo(r)
    assert venc["activo_id"] == activo["id"]
    assert venc["activo_codigo"] == f"{PREFIX}G1"
    listado = lista(client.get(f"{API}/vencimientos", params={"q": VENC_PREFIX}, headers=h))
    assert [v["activo_codigo"] for v in listado] == [f"{PREFIX}G1"]
    # The 30-day window warns once, then a tighter one again
    avisos = [a for a in _avisos_vencimiento(jefe) if a["enlace"] == f"/vencimientos?id={venc['id']}"]
    assert len(avisos) == 1 and "Vence en 25 días" in str(avisos[0]["titulo"])
    body["fecha_vencimiento"] = (hoy + timedelta(days=6)).isoformat()
    r = client.put(f"{API}/vencimientos/{venc['id']}", json=body, headers=h)
    assert r.status_code == 200, r.text
    avisos = [a for a in _avisos_vencimiento(jefe) if a["enlace"] == f"/vencimientos?id={venc['id']}"]
    assert len(avisos) == 2
    # Timeline and delete guard
    linea = _items(cuerpo(client.get(f"{URL}/{activo['id']}/historial", headers=h)))
    vence = next(e for e in linea if e["tipo"] == "vencimiento")
    assert (vence["subtipo"], vence["estado"]) == ("garantia", "en_7")
    assert client.delete(f"{URL}/{activo['id']}", headers=h).status_code == 409
    # Unknown asset: refused
    body["activo_id"] = 999999999
    r = client.post(f"{API}/vencimientos", json=body, headers=h)
    assert r.status_code in (409, 422), r.text


def test_picker_options_for_ticket_and_warranty_forms(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Cobranzas")
    activo = _crear(jefe, area, "K1", marca="Lenovo")
    for role in ("Tecnico", "Jefe"):
        r = client.get(
            f"{URL}/opciones", params={"texto": f"{PREFIX}K1"}, headers=auth(entorno.usuario(role))
        )
        assert r.status_code == 200, r.text
        assert [o["id"] for o in lista(r)] == [activo["id"]]
    r = client.get(f"{URL}/opciones", headers=auth(entorno.usuario("Auxiliar")))
    assert r.status_code == 403
    assert entero(activo["id"]) > 0


def test_picker_options_filter_by_area(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    cobranzas = entorno.area("Cobranzas")
    caja = entorno.area("Caja")
    en_cobranzas = _crear(jefe, cobranzas, "KA1")
    en_caja = _crear(jefe, caja, "KA2")
    h = auth(entorno.usuario("Tecnico"))
    r = client.get(f"{URL}/opciones", params={"texto": f"{PREFIX}KA"}, headers=h)
    assert {o["id"] for o in lista(r)} == {en_cobranzas["id"], en_caja["id"]}
    r = client.get(
        f"{URL}/opciones", params={"texto": f"{PREFIX}KA", "area_id": caja}, headers=h
    )
    assert r.status_code == 200, r.text
    opciones = lista(r)
    assert [o["id"] for o in opciones] == [en_caja["id"]]
    assert opciones[0]["area_id"] == caja

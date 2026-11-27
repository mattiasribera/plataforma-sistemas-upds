"""B3: guides linked to PC fallas and Soporte categories (migration 0056).

- horarios.guias.fallas_ids / categorias_soporte, validated by the API;
- GET /api/asignacion/guias/sugeridas ranks active guides: each shared falla 100,
  lab categoría 10, Soporte categoría 10, each matched word 1 (score > 0, top 5);
- guia_id on lab tickets (horarios.atenciones) and Soporte tickets ("Atenciones"."GuiaId"):
  set on create/update/escalation/resolver; omitted keeps it, explicit null unlinks.

The test DB has a few real guides; assertions only look at the guides created here
(titles with a unique tag), except that a falla match must rank first overall.
"""

from collections.abc import Iterator
from typing import cast
from uuid import uuid4

import pytest

from app.models.usuario import Usuario
from tests.activos_util import (
    Entorno,
    auth,
    client,
    cuerpo,
    ejecutar_como,
    entero,
    lista,
    valor,
)
from tests.ocupacion_util import ejecutar

URL = "/api/asignacion/guias"
Json = dict[str, object]


class Datos:
    def __init__(self, entorno: Entorno) -> None:
        self.entorno: Entorno = entorno
        self.tag: str = f"ZZGV-{uuid4().hex[:6]}"
        self.jefe: Usuario = entorno.usuario("Jefe")
        self.fallas: list[int] = [self._falla(n) for n in ("uno", "dos", "tres")]
        self.lab: int = entero(
            ejecutar_como(
                None,
                "insert into horarios.ambientes (codigo, nombre) values (:c, 'Lab') returning id",
                {"c": self.tag},
            )
        )

    def _falla(self, nombre: str) -> int:
        return entero(
            ejecutar_como(
                None,
                "insert into horarios.fallas_pc (nombre, categoria)"
                + " values (:n, 'hardware') returning id",
                {"n": f"{self.tag} {nombre}"},
            )
        )

    def guia(self, titulo: str, **extra: object) -> Json:
        body: Json = {
            "titulo": f"{self.tag} {titulo}",
            "problema": "Problema de prueba",
            "pasos": ["Primer paso"],
            "categoria": "correctivo",
            **extra,
        }
        r = client.post(URL, json=body, headers=auth(self.jefe))
        assert r.status_code == 201, r.text
        return cuerpo(r)

    def limpiar(self) -> None:
        p = {"p": f"{self.tag}%"}
        for sql in (
            'delete from "Atenciones" where "AtencionLabId" in'
            + " (select id from horarios.atenciones where ambiente_id in"
            + " (select id from horarios.ambientes where codigo like :p))",
            "delete from horarios.atenciones where ambiente_id in"
            + " (select id from horarios.ambientes where codigo like :p)",
            "delete from horarios.guias where titulo like :p",
            "delete from horarios.fallas_pc where nombre like :p",
            "delete from horarios.ambientes where codigo like :p",
        ):
            ejecutar(sql, **p)


@pytest.fixture
def d() -> Iterator[Datos]:
    entorno = Entorno()
    datos = Datos(entorno)
    yield datos
    datos.limpiar()
    entorno.limpiar()


def _ids(guias: list[Json]) -> list[int]:
    return [entero(g["id"]) for g in guias]


# --- guide fields ---------------------------------------------------------------------


def test_guide_stores_fallas_and_soporte_categories(d: Datos) -> None:
    g = d.guia("Enlazada", fallas_ids=d.fallas[:2], categorias_soporte=["Hardware"])
    assert g["fallas_ids"] == d.fallas[:2]
    assert g["categorias_soporte"] == ["Hardware"]
    h = auth(d.jefe)
    cambio = {
        "titulo": f"{d.tag} Enlazada",
        "problema": "Problema de prueba",
        "pasos": ["Primer paso"],
        "categoria": "correctivo",
        "fallas_ids": [d.fallas[2]],
        "categorias_soporte": ["Software", "Impresión"],
    }
    r = client.put(f"{URL}/{g['id']}", json=cambio, headers=h)
    assert r.status_code == 200, r.text
    assert cuerpo(r)["fallas_ids"] == [d.fallas[2]]
    assert cuerpo(r)["categorias_soporte"] == ["Software", "Impresión"]
    # Without the keys a guide keeps working with empty links
    assert d.guia("Sin enlaces")["fallas_ids"] == []


def test_unknown_fallas_and_categories_are_refused(d: Datos) -> None:
    h = auth(d.jefe)
    base: Json = {
        "titulo": f"{d.tag} Mala",
        "problema": "Problema de prueba",
        "pasos": ["Primer paso"],
        "categoria": "correctivo",
    }
    r = client.post(URL, json={**base, "fallas_ids": [999999999]}, headers=h)
    assert r.status_code == 422, r.text
    assert "999999999" in str(cuerpo(r)["detail"])
    r = client.post(URL, json={**base, "categorias_soporte": ["Cocina"]}, headers=h)
    assert r.status_code == 422, r.text


# --- sugeridas ------------------------------------------------------------------------


def test_sugeridas_rank_fallas_over_categories_over_text(d: Datos) -> None:
    a = d.guia("A dos fallas", fallas_ids=d.fallas[:2], categoria="programas")
    b = d.guia("B una falla", fallas_ids=[d.fallas[0]], categoria="programas")
    c = d.guia("C categoria", categoria="correctivo")
    inactiva = d.guia("D inactiva", fallas_ids=d.fallas[:2], activo=False)
    tecnico = d.entorno.usuario("Tecnico")
    params = {
        "fallas": f"{d.fallas[0]},{d.fallas[1]}",
        "categoria": "correctivo",
        "q": "zzgvpalabra",
    }
    r = client.get(f"{URL}/sugeridas", params=params, headers=auth(tecnico))
    assert r.status_code == 200, r.text
    ids = _ids(lista(r))
    assert len(ids) <= 5
    assert ids[0] == a["id"]
    mias = [i for i in ids if i in {a["id"], b["id"], c["id"], inactiva["id"]}]
    assert mias == [a["id"], b["id"], c["id"]]
    # Text alone ranks by matched words; nothing matching -> empty
    t = d.guia("E zzgvpalabra zzgvotra")
    r = client.get(f"{URL}/sugeridas", params={"q": "zzgvpalabra zzgvotra"}, headers=auth(tecnico))
    assert _ids(lista(r)) == [t["id"]]
    r = client.get(f"{URL}/sugeridas", params={"q": "zzgvnada"}, headers=auth(tecnico))
    assert lista(r) == []


def test_sugeridas_by_soporte_category(d: Datos) -> None:
    g = d.guia("Impresora", categorias_soporte=["Impresión"])
    tecnico = d.entorno.usuario("Tecnico")
    r = client.get(
        f"{URL}/sugeridas", params={"categoria_soporte": "Impresión"}, headers=auth(tecnico)
    )
    assert r.status_code == 200, r.text
    assert g["id"] in _ids(lista(r))
    r = client.get(
        f"{URL}/sugeridas", params={"categoria_soporte": "Cocina"}, headers=auth(tecnico)
    )
    assert r.status_code == 422
    r = client.get(f"{URL}/sugeridas", params={"fallas": "1,x"}, headers=auth(tecnico))
    assert r.status_code == 422


def test_sugeridas_permissions(d: Datos) -> None:
    for role in ("Auxiliar", "Tecnico", "Decano", "Encargado", "Jefe"):
        r = client.get(f"{URL}/sugeridas", headers=auth(d.entorno.usuario(role)))
        assert r.status_code == 200, (role, r.text)
    sin_nada = d.entorno.usuario("Tecnico")
    for modulo in ("guias", "soporte_atenciones"):
        ejecutar(
            "insert into horarios.permisos_usuario (usuario_id, modulo, nivel)"
            + " values (:u, :m, 'sin_acceso')",
            u=sin_nada.id,
            m=modulo,
        )
    r = client.get(f"{URL}/sugeridas", headers=auth(sin_nada))
    assert r.status_code == 403


# --- guia_id on lab tickets -----------------------------------------------------------


def test_lab_ticket_guia_round_trip(d: Datos) -> None:
    g = d.guia("Lab")
    otra = d.guia("Lab otra")
    encargado = d.entorno.usuario("Encargado")
    h = auth(encargado)
    nuevo = {"ambiente_id": d.lab, "descripcion": "Ticket con guía", "guia_id": g["id"]}
    r = client.post("/api/asignacion/atenciones", json=[nuevo], headers=h)
    assert r.status_code == 201, r.text
    tid = entero(lista(r)[0]["id"])
    url = f"/api/asignacion/atenciones/{tid}"
    r = client.patch(url, json={"descripcion": "Sin tocar la guía"}, headers=h)
    assert cuerpo(r)["guia_id"] == g["id"]
    r = client.patch(url, json={"guia_id": otra["id"]}, headers=h)
    assert cuerpo(r)["guia_id"] == otra["id"]
    r = client.patch(url, json={"guia_id": None}, headers=h)
    assert r.status_code == 200, r.text
    assert cuerpo(r)["guia_id"] is None
    r = client.patch(url, json={"guia_id": 999999999}, headers=h)
    assert r.status_code == 422, r.text
    # Escalating with "Apliqué esta guía" stores it on the lab ticket
    r = client.post(f"{url}/escalar", json={"guia_id": g["id"]}, headers=h)
    assert r.status_code == 201, r.text
    assert cast(Json, cuerpo(r)["atencion"])["guia_id"] == g["id"]
    # Deleting the guide unlinks it
    r = client.delete(f"{URL}/{g['id']}", headers=auth(d.jefe))
    assert r.status_code == 204, r.text
    assert valor("select guia_id from horarios.atenciones where id = :i", {"i": tid}) is None


# --- guia_id on Soporte tickets -------------------------------------------------------


def test_soporte_ticket_guia_round_trip(d: Datos) -> None:
    g = d.guia("Soporte", categorias_soporte=["Otros"])
    otra = d.guia("Soporte otra")
    tecnico = d.entorno.usuario("Tecnico")
    h = auth(tecnico)
    area = d.entorno.area("Tesorería")
    ticket: Json = {
        "area_id": area,
        "medio_solicitud": "Interno",
        "usuario_solicitante": "ADM",
        "categoria": "Otros",
        "descripcion": f"{d.tag} soporte con guía",
        "solucion": "Se siguió la guía",
        "guia_id": g["id"],
    }
    r = client.post("/api/atenciones/batch", json={"atenciones": [ticket]}, headers=h)
    assert r.status_code == 200, r.text
    creada = next(
        a for a in lista(client.get("/api/atenciones", headers=h))
        if a["descripcion"] == ticket["descripcion"]
    )
    assert creada["guia_id"] == g["id"]
    sid = creada["id"]
    gid = 'select "GuiaId" from "Atenciones" where "Id" = :i'
    r = client.put(f"/api/atenciones/{sid}", json={"observaciones": "zz"}, headers=h)
    assert r.status_code == 204, r.text
    assert valor(gid, {"i": sid}) == g["id"]
    r = client.put(f"/api/atenciones/{sid}", json={"guia_id": otra["id"]}, headers=h)
    assert valor(gid, {"i": sid}) == otra["id"]
    r = client.put(f"/api/atenciones/{sid}", json={"guia_id": None}, headers=h)
    assert r.status_code == 204, r.text
    assert valor(gid, {"i": sid}) is None
    r = client.put(f"/api/atenciones/{sid}", json={"guia_id": 999999999}, headers=h)
    assert r.status_code == 400, r.text
    bad = {**ticket, "guia_id": 999999999}
    r = client.post("/api/atenciones/batch", json={"atenciones": [bad]}, headers=h)
    assert r.status_code == 400, r.text

    # Resolver with "Guía aplicada"
    pendiente: Json = {
        **ticket,
        "descripcion": f"{d.tag} pendiente",
        "estado": "pendiente",
        "solucion": None,
        "guia_id": None,
    }
    r = client.post("/api/atenciones/batch", json={"atenciones": [pendiente]}, headers=h)
    assert r.status_code == 200, r.text
    pid = next(
        a["id"] for a in lista(client.get("/api/atenciones", headers=h))
        if a["descripcion"] == pendiente["descripcion"]
    )
    r = client.post(
        f"/api/atenciones/{pid}/resolver",
        json={"solucion": "Resuelta con la guía", "guia_id": g["id"]},
        headers=h,
    )
    assert r.status_code == 200, r.text
    assert cuerpo(r)["guia_id"] == g["id"]
    assert valor(gid, {"i": pid}) == g["id"]

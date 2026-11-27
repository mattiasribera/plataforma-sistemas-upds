"""B4: lab tickets name catalogue programs (detalles.software_ids) and the Software dashboard.

- POST /atenciones (lote), PATCH /atenciones (batch) and PATCH /atenciones/{id} validate
  `software_ids` (1..20 distinct active ids of horarios.software; an inactive id already on
  the ticket is kept), the ticket tipo (programas or docente `instalar_programa`) and accion;
- horarios.fn_dashboard_software (migration 0058) counts them per lote on a far-future day
  (2034-03-06, no data) so the numbers are exact; guard `equipo` OR `software` editar.
"""

import json
from collections.abc import Iterator
from typing import cast
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text

from app.db.base import SessionLocal
from tests.activos_util import client
from tests.ocupacion_util import Escenario, ejecutar

API = "/api/asignacion"
DIA = "2034-03-06"
EN = f"{DIA} 10:00-04"


def _uno(sql: str, **params: object) -> object:
    with SessionLocal() as db:
        dato = cast(object, db.execute(text(sql), params).scalar())
        db.commit()
    return dato


class Caso:
    def __init__(self) -> None:
        self.esc: Escenario = Escenario("ZZSW-")
        self.headers: dict[str, dict[str, str]] = {}

    def auth(self, role: str) -> dict[str, str]:
        if role not in self.headers:
            u = self.esc.usuario(role)
            self.headers[role] = self.esc.auth(u)
            assert client.get(f"{API}/me", headers=self.headers[role]).status_code == 200
        return self.headers[role]

    def software(self, nombre: str, activo: bool = True, tipo: str = "programa") -> int:
        return cast(
            int,
            _uno(
                "insert into horarios.software (nombre, activo, tipo) values (:n, :a, :t)"
                + " returning id",
                n=self.esc.nombre(nombre),
                a=activo,
                t=tipo,
            ),
        )

    def limpiar(self) -> None:
        self.esc.limpiar()
        ejecutar("delete from horarios.software where nombre like :p", p=f"{self.esc.prefijo}%")


@pytest.fixture
def c() -> Iterator[Caso]:
    caso = Caso()
    yield caso
    caso.limpiar()


def _crear(c: Caso, filas: list[dict[str, object]], role: str = "Auxiliar") -> httpx.Response:
    return client.post(f"{API}/atenciones", json=filas, headers=c.auth(role))


def _programas(lab: int, ids: object, accion: str | None = "instalar", **extra: object) -> dict[str, object]:
    detalles: dict[str, object] = {"software_ids": ids}
    if accion is not None:
        detalles["accion"] = accion
    return {
        "ambiente_id": lab,
        "tipo": "programas",
        "descripcion": "Instalar: programas de prueba",
        "estado": "resuelto",
        "detalles": detalles,
        **extra,
    }


def _detalle(r: httpx.Response) -> str:
    return str(cast(dict[str, object], cast(dict[str, object], r.json())["detail"])["message"])


# --- validation ------------------------------------------------------------------------


def test_programas_ticket_stores_catalogue_ids(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    a, b = c.software("SPSS"), c.software("Ubuntu ISO", tipo="iso")
    r = _crear(c, [_programas(lab, [a, b])])
    assert r.status_code == 201, r.text
    atencion = cast(list[dict[str, object]], r.json())[0]["id"]
    detalles = _uno("select detalles from horarios.atenciones where id = :i", i=atencion)
    assert detalles == {"software_ids": [a, b], "accion": "instalar"}


@pytest.mark.parametrize(
    ("caso", "mensaje"),
    [
        ("desconocido", "no existe"),
        ("inactivo", "inactivo"),
        ("repetido", "repetir"),
        ("muchos", "20"),
        ("texto", "lista"),
        ("vacio", "al menos"),
        ("booleano", "lista"),
    ],
)
def test_invalid_software_ids_are_422(c: Caso, caso: str, mensaje: str) -> None:
    lab = c.esc.lab("LAB")
    a = c.software("SPSS")
    ids: object = {
        "desconocido": [a, 999999999],
        "inactivo": [c.software("Viejo", activo=False)],
        "repetido": [a, a],
        "muchos": list(range(1, 22)),
        "texto": [str(a)],
        "vacio": [],
        "booleano": [True],
    }[caso]
    r = _crear(c, [_programas(lab, ids)])
    assert r.status_code == 422, r.text
    assert mensaje in _detalle(r).lower()


def test_software_ids_only_on_programas_or_docente_install_request(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    a = c.software("SPSS")
    preventivo: dict[str, object] = {**_programas(lab, [a], accion=None), "tipo": "preventivo"}
    assert _crear(c, [preventivo]).status_code == 422
    docente: dict[str, object] = {
        "ambiente_id": lab,
        "tipo": "docente",
        "descripcion": "Necesita SPSS para su clase",
        "estado": "resuelto",
        "solicitante": "Docente de prueba",
        "detalles": {"pedido": "equipo", "software_ids": [a]},
    }
    assert _crear(c, [docente]).status_code == 422
    docente["detalles"] = {"pedido": "instalar_programa", "software_ids": [a]}
    assert _crear(c, [docente]).status_code == 201


def test_bad_accion_is_422(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    r = _crear(c, [_programas(lab, [c.software("SPSS")], accion="borrar")])
    assert r.status_code == 422
    assert "acción" in _detalle(r).lower()


def test_updates_validate_and_keep_an_inactive_program_already_stored(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    a, b = c.software("SPSS"), c.software("R")
    r = _crear(c, [_programas(lab, [a]), _programas(lab, [b])])
    ids = [cast(int, t["id"]) for t in cast(list[dict[str, object]], r.json())]
    auxiliar = c.auth("Auxiliar")
    ejecutar("update horarios.software set activo = false where id = :a", a=a)

    # Single: the stored inactive id is kept, a new inactive one is refused
    r = client.patch(f"{API}/atenciones/{ids[0]}", json={"detalles": {"software_ids": [a, b], "accion": "actualizar"}},
                     headers=auxiliar)
    assert r.status_code == 200, r.text
    r = client.patch(f"{API}/atenciones/{ids[1]}", json={"detalles": {"software_ids": [a], "accion": "instalar"}},
                     headers=auxiliar)
    assert r.status_code == 422
    # Batch: unknown ids are refused, valid ones stored on every ticket
    r = client.patch(f"{API}/atenciones", json={"ids": ids, "cambios": {"detalles": {"software_ids": [999999999]}}},
                     headers=auxiliar)
    assert r.status_code == 422
    r = client.patch(f"{API}/atenciones", json={"ids": ids, "cambios": {"detalles": {"software_ids": [b], "accion": "desinstalar"}}},
                     headers=auxiliar)
    assert r.status_code == 200, r.text
    assert _uno(
        "select count(*) from horarios.atenciones"
        + " where id = any(:i) and detalles -> 'software_ids' = cast(:j as jsonb)",
        i=ids,
        j=json.dumps([b]),
    ) == 2
    # Changing the tipo away from programas with ids still there is refused
    r = client.patch(f"{API}/atenciones/{ids[0]}", json={"tipo": "preventivo"}, headers=auxiliar)
    assert r.status_code == 422


# --- dashboard ----------------------------------------------------------------------------


def _ticket(lab: int, tipo: str, detalles: dict[str, object], **extra: object) -> None:
    columnas = {"ambiente_id": lab, "tipo": tipo, "descripcion": "Prueba de dashboard",
                "estado": "resuelto", "turno": "M", "creado_en": EN, **extra}
    nombres = ", ".join(columnas) + ", detalles"
    valores = ", ".join(f"cast(:{k} as uuid)" if k == "lote" else f":{k}" for k in columnas)
    ejecutar(
        f"insert into horarios.atenciones ({nombres}) values ({valores}, cast(:det as jsonb))",
        **columnas,
        det=json.dumps(detalles),
    )


def test_dashboard_counts_per_lote_action_and_docente(c: Caso) -> None:
    lab, otro = c.esc.lab("LAB"), c.esc.lab("OTRO")
    spss, docker, iso = c.software("SPSS"), c.software("Docker"), c.software("Ubuntu", tipo="iso")
    docente = c.esc.docente()
    lote = str(uuid4())
    pc1, pc2 = c.esc.pc(lab, []), c.esc.pc(lab, [])
    # One install job on two PCs (one lote) with two programs: counts once per program
    _ticket(lab, "programas", {"software_ids": [spss, docker], "accion": "instalar"}, lote=lote, pc_id=pc1)
    _ticket(lab, "programas", {"software_ids": [spss, docker], "accion": "instalar"}, lote=lote, pc_id=pc2)
    _ticket(otro, "programas", {"software_ids": [spss], "accion": "actualizar"})
    _ticket(otro, "programas", {"software_ids": [iso], "accion": "desinstalar"})
    _ticket(lab, "programas", {"software_ids": [docker]})  # accion missing = instalar
    _ticket(lab, "docente", {"pedido": "instalar_programa", "software_ids": [spss]}, docente_id=docente)
    _ticket(lab, "docente", {"pedido": "instalar_programa", "software_ids": [docker]}, solicitante="Luis Pérez")
    _ticket(lab, "docente", {"pedido": "equipo"}, docente_id=docente)
    # Maintenance: a preventivo lote on two PCs, one alone, two correctivos (one repaired)
    lote_prev = str(uuid4())
    _ticket(lab, "preventivo", {"checklist": ["antivirus"]}, lote=lote_prev, pc_id=pc1)
    _ticket(lab, "preventivo", {"checklist": ["antivirus"]}, lote=lote_prev, pc_id=pc2)
    _ticket(otro, "preventivo", {"checklist": ["cables"]})
    _ticket(lab, "correctivo", {"resultado": "reparada"}, pc_id=pc1)
    _ticket(lab, "correctivo", {"resultado": "sigue"}, pc_id=pc2)

    r = client.get(f"{API}/dashboard/software", params={"desde": DIA, "hasta": DIA}, headers=c.auth("Encargado"))
    assert r.status_code == 200, r.text
    datos = cast(dict[str, object], r.json())
    assert datos["kpis"] == {
        "pedidos": 2, "instalaciones": 3, "actualizaciones": 1, "desinstalaciones": 1,
        "programas_distintos": 3, "preventivos": 2, "pcs_preventivo": 2, "correctivos": 2, "reparadas": 1,
    }
    por_software = {cast(str, s["nombre"]): s for s in cast(list[dict[str, object]], datos["por_software"])}
    s = por_software[c.esc.nombre("SPSS")]
    assert (s["pedidos"], s["instalar"], s["actualizar"], s["desinstalar"]) == (1, 1, 1, 0)
    assert sorted(cast(list[str], s["labs"])) == sorted([c.esc.nombre("LAB"), c.esc.nombre("OTRO")])
    assert por_software[c.esc.nombre("Ubuntu")]["tipo"] == "iso"
    por_lab = {cast(str, x["codigo"]): x for x in cast(list[dict[str, object]], datos["por_lab"])}
    assert (por_lab[c.esc.nombre("LAB")]["instalar"], por_lab[c.esc.nombre("LAB")]["pedidos"]) == (3, 2)
    assert por_lab[c.esc.nombre("OTRO")]["desinstalar"] == 1
    docentes = cast(list[dict[str, object]], datos["docentes"])
    assert len(docentes) == 2
    assert sorted(cast(int, d["pedidos"]) for d in docentes) == [1, 1]
    assert any(d["nombre"] == "Luis Pérez" for d in docentes)


def test_dashboard_guard_and_range(c: Caso) -> None:
    rango = {"desde": DIA, "hasta": DIA}
    assert client.get(f"{API}/dashboard/software", params=rango, headers=c.auth("Jefe")).status_code == 200
    assert client.get(f"{API}/dashboard/software", params=rango, headers=c.auth("Auxiliar")).status_code == 403
    assert client.get(f"{API}/dashboard/software", params=rango, headers=c.auth("Tecnico")).status_code == 403
    largo = {"desde": "2033-01-01", "hasta": "2034-03-06"}
    assert client.get(f"{API}/dashboard/software", params=largo, headers=c.auth("Encargado")).status_code == 422
    vacio = cast(dict[str, object], client.get(
        f"{API}/dashboard/software", params={"desde": "2034-03-07", "hasta": "2034-03-07"}, headers=c.auth("Encargado")
    ).json())
    assert vacio["por_software"] == [] and vacio["docentes"] == []


# --- PC marks (ficha de PC / Software de la PC) -------------------------------------------


def _marcar(c: Caso, lab: int, sw: int, estado: str) -> dict[str, object]:
    """Assigns `sw` to `lab`, marks it `estado` on a new PC there; returns the ticket detalles."""
    pc = c.esc.pc(lab, [])
    ejecutar(
        "insert into horarios.ambiente_software (ambiente_id, software_id) values (:a, :s)"
        + " on conflict do nothing",
        a=lab,
        s=sw,
    )
    r = client.put(f"{API}/ambiente-pcs/{pc}/software/{sw}", json={"estado": estado}, headers=c.auth("Encargado"))
    assert r.status_code == 200, r.text
    atencion = cast(int, cast(dict[str, object], r.json())["atencion_id"])
    return cast(dict[str, object], _uno("select detalles from horarios.atenciones where id = :i", i=atencion))


def test_pc_install_mark_names_the_program_and_counts_in_the_dashboard(c: Caso) -> None:
    lab, sw = c.esc.lab("PCI"), c.software("AutoCAD")
    assert _marcar(c, lab, sw, "instalado") == {"software_ids": [sw], "accion": "instalar"}

    hoy = str(_uno("select (now() at time zone 'America/La_Paz')::date"))
    r = client.get(f"{API}/dashboard/software", params={"desde": hoy, "hasta": hoy}, headers=c.auth("Encargado"))
    assert r.status_code == 200, r.text
    datos = cast(dict[str, object], r.json())
    por_software = {cast(int, s["id"]): s for s in cast(list[dict[str, object]], datos["por_software"])}
    s = por_software[sw]
    assert (s["instalar"], s["actualizar"], s["desinstalar"], s["pedidos"]) == (1, 0, 0, 0)
    assert s["labs"] == [c.esc.nombre("PCI")]
    por_lab = {cast(str, x["codigo"]): x for x in cast(list[dict[str, object]], datos["por_lab"])}
    assert por_lab[c.esc.nombre("PCI")]["instalar"] == 1


def test_pc_install_mark_of_an_inactive_program_is_still_named(c: Caso) -> None:
    # The automatic path reflects what is on the PC, so a retired program is still recorded
    lab, sw = c.esc.lab("PCV"), c.software("Flash", activo=False)
    assert _marcar(c, lab, sw, "instalado") == {"software_ids": [sw], "accion": "instalar"}


@pytest.mark.parametrize("estado", ["falta", "dañado"])
def test_pc_pending_marks_are_not_counted_as_installs(c: Caso, estado: str) -> None:
    lab, sw = c.esc.lab("PCF"), c.software("Matlab")
    assert "software_ids" not in _marcar(c, lab, sw, estado)

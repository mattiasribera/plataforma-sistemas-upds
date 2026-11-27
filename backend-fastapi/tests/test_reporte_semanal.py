"""B2: weekly lab report (GET /api/asignacion/reportes/semanal and .pdf).

The scenario lives in the ISO week 2019-W10 (Mon 2019-03-04 .. Sun 2019-03-10), where the
test DB has no other occupations, tickets or feriados, so every figure is deterministic:

- lab A: Monday class 07:00-09:00 relocated to lab B that day; Tuesday class 10:00-12:00
  ceded that day (stays in A as a cesión, 2 h);
- lab B: the relocated Monday class (2 h) and a Thursday reserva 14:00-16:00 (2 h);
- available hours = union of the shift windows (07:00-22:00 = 15 h) x Mon..Sat = 90 h;
- PCs of lab A: one in maintenance Wednesday 00:00 -> Thursday 00:00 (6/7 operative) and
  one with no history (current estado operativa, 7/7) -> 13/14 = 92.9 %; lab B: one PC
  created Friday 00:00, operative -> 100 %;
- tickets in lab A: 2 correctivo (1 resolved) with falla F1, 1 docente resolved with F1+F2;
  escalations: 2 Soporte rows (1 resolved) + 1 devolución in the week.
"""

from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta, timezone
from typing import cast

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.atencion import Atencion
from app.services import actas_pdf
from tests.ocupacion_util import Escenario, ejecutar


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
URL = "/api/asignacion/reportes/semanal"
LUNES = date(2019, 3, 4)
DOMINGO = date(2019, 3, 10)
SEMANA = "2019-W10"
LA_PAZ = timezone(timedelta(hours=-4))

Json = dict[str, object]


def _en(dia: int, hora: int = 0) -> datetime:
    """La Paz time on day `dia` of March 2019."""
    return datetime(2019, 3, dia, hora, tzinfo=LA_PAZ)


@pytest.fixture
def e() -> Iterator[Escenario]:
    esc = Escenario("ZZRS-")
    yield esc
    esc.limpiar()


@pytest.fixture
def datos(e: Escenario) -> dict[str, int]:
    lab_a, lab_b = e.lab("A"), e.lab("B")
    lunes = e.clase(lab_a, 1, "07:00", "09:00", LUNES, DOMINGO)
    martes = e.clase(lab_a, 2, "10:00", "12:00", LUNES, DOMINGO)
    _ = e.reubicacion(lunes, LUNES, lab_b)
    _ = e.cesion(martes, date(2019, 3, 5))
    _ = e.reserva(lab_b, date(2019, 3, 7), "14:00", "16:00")

    _ = e.pc(
        lab_a,
        [
            (None, "operativa", _en(1)),
            ("operativa", "mantenimiento", _en(6)),
            ("mantenimiento", "operativa", _en(7)),
        ],
    )
    _ = e.pc(lab_a, [])
    _ = e.pc(lab_b, [(None, "operativa", _en(8))])

    f1 = _falla(e, "F1")
    f2 = _falla(e, "F2")
    t1 = _ticket(lab_a, "correctivo", "resuelto", [f1], _en(5, 9))
    t2 = _ticket(lab_a, "correctivo", "pendiente", [f1], _en(6, 9))
    t3 = _ticket(lab_a, "docente", "resuelto", [f1, f2], _en(7, 9))
    jefe = e.usuario("Jefe")
    _soporte(jefe.id, t1, "resuelta", _en(5, 10))
    _soporte(jefe.id, t2, "pendiente", _en(6, 10))
    ejecutar(
        """update horarios.atenciones
              set detalles = jsonb_build_object('devoluciones', jsonb_build_array(
                    jsonb_build_object('motivo', 'Falta info', 'en', cast(:en as text))))
            where id = :id""",
        id=t3,
        en=_en(7, 11).isoformat(),
    )
    return {"lab_a": lab_a, "lab_b": lab_b, "jefe": jefe.id}


def _falla(e: Escenario, nombre: str) -> int:
    with SessionLocal() as db:
        fid = cast(
            int,
            db.execute(
                text("insert into horarios.fallas_pc (nombre) values (:n) returning id"),
                {"n": e.nombre(nombre)},
            ).scalar_one(),
        )
        db.commit()
    return fid


def _ticket(lab: int, tipo: str, estado: str, fallas: list[int], en: datetime) -> int:
    with SessionLocal() as db:
        tid = cast(
            int,
            db.execute(
                text(
                    """
                    insert into horarios.atenciones
                           (ambiente_id, tipo, estado, descripcion, fallas, creado_en)
                    values (:lab, :tipo, :estado, 'Ticket de prueba', :fallas, :en)
                    returning id
                    """
                ),
                {"lab": lab, "tipo": tipo, "estado": estado, "fallas": fallas, "en": en},
            ).scalar_one(),
        )
        db.commit()
    return tid


def _soporte(usuario_id: int, lab_ticket: int, estado: str, en: datetime) -> None:
    with SessionLocal() as db:
        db.add(
            Atencion(
                usuario_id=usuario_id,
                area_solicitante="Laboratorio de prueba",
                medio_solicitud="Interno",
                usuario_solicitante="ADM",
                categoria="Hardware",
                descripcion="Escalada de prueba",
                fecha_registro=en.date(),
                fuera_de_turno=False,
                created_at=en,
                estado=estado,
                solucion="Resuelta en la prueba" if estado == "resuelta" else None,
                atencion_lab_id=lab_ticket,
            )
        )
        db.commit()


def _lab(body: Json, lab_id: int, clave: str) -> Json:
    filas = cast(list[Json], body[clave])
    return next(f for f in filas if f["ambiente_id"] == lab_id)


def _get(e: Escenario, role: str, **params: str):
    return client.get(URL, params=params, headers=e.auth(e.usuario(role)))


# --- metrics ------------------------------------------------------------------------


def test_occupation_per_lab_uses_relocations_cesiones_and_reservas(
    e: Escenario, datos: dict[str, int]
) -> None:
    r = _get(e, "Jefe", semana=SEMANA)
    assert r.status_code == 200, r.text
    body = cast(Json, r.json())
    assert body["desde"] == "2019-03-04"
    assert body["hasta"] == "2019-03-10"
    assert body["semana"] == SEMANA
    a = _lab(body, datos["lab_a"], "ocupacion")
    b = _lab(body, datos["lab_b"], "ocupacion")
    assert a["horas_disponibles"] == 90.0
    assert a["horas_ocupadas"] == 2.0
    assert a["por_origen"] == {"clase": 0.0, "cesion": 2.0, "reserva": 0.0}
    assert a["porcentaje"] == 2.2
    assert b["horas_ocupadas"] == 4.0
    assert b["por_origen"] == {"clase": 2.0, "cesion": 0.0, "reserva": 2.0}
    assert b["porcentaje"] == 4.4


def test_pc_operativity_is_time_weighted(e: Escenario, datos: dict[str, int]) -> None:
    body = cast(Json, _get(e, "Jefe", semana=SEMANA).json())
    a = _lab(body, datos["lab_a"], "operatividad")
    b = _lab(body, datos["lab_b"], "operatividad")
    assert a["pcs"] == 2
    assert a["porcentaje"] == 92.9
    assert b["pcs"] == 1
    assert b["porcentaje"] == 100.0


@pytest.mark.usefixtures("datos")
def test_cesiones_and_reubicaciones_are_listed(e: Escenario) -> None:
    body = cast(Json, _get(e, "Jefe", semana=SEMANA).json())
    cesiones = cast(list[Json], body["cesiones"])
    reubicaciones = cast(list[Json], body["reubicaciones"])
    assert [(c["fecha"], c["hora_inicio"], c["materia"]) for c in cesiones] == [
        ("2019-03-05", "10:00", e.materia_nombre())
    ]
    assert len(reubicaciones) == 1
    reub = reubicaciones[0]
    assert reub["fecha"] == "2019-03-04"
    assert str(reub["origen"]).endswith("A")
    assert str(reub["destino"]).endswith("B")


@pytest.mark.usefixtures("datos")
def test_ticket_summary_and_escalations(e: Escenario) -> None:
    body = cast(Json, _get(e, "Jefe", semana=SEMANA).json())
    tickets = cast(Json, body["tickets"])
    assert tickets["total"] == 3
    assert tickets["resueltos"] == 2
    assert tickets["pendientes"] == 1
    por_tipo = {
        t["tipo"]: (t["total"], t["resueltos"], t["pendientes"])
        for t in cast(list[Json], tickets["por_tipo"])
    }
    assert por_tipo == {"correctivo": (2, 1, 1), "docente": (1, 1, 0)}
    fallas = [(f["nombre"], f["total"]) for f in cast(list[Json], tickets["top_fallas"])]
    assert fallas == [(e.nombre("F1"), 3), (e.nombre("F2"), 1)]
    esc = cast(Json, body["escalaciones"])
    assert esc == {"total": 3, "resueltas": 1, "devueltas": 1}


# --- range and guard ----------------------------------------------------------------


def test_default_range_is_the_current_la_paz_week(e: Escenario) -> None:
    body = cast(Json, _get(e, "Jefe").json())
    desde = date.fromisoformat(cast(str, body["desde"]))
    hasta = date.fromisoformat(cast(str, body["hasta"]))
    hoy = datetime.now(UTC).astimezone(LA_PAZ).date()
    assert desde.isoweekday() == 1
    assert hasta - desde == timedelta(days=6)
    assert desde <= hoy <= hasta


def test_custom_range_and_its_validation(e: Escenario) -> None:
    jefe = e.usuario("Jefe")
    h = e.auth(jefe)
    ok = client.get(URL, params={"desde": "2019-03-01", "hasta": "2019-03-31"}, headers=h)
    assert ok.status_code == 200, ok.text
    for params in (
        {"desde": "2019-03-01", "hasta": "2019-04-01"},  # 32 days
        {"desde": "2019-03-10", "hasta": "2019-03-04"},  # reversed
        {"desde": "2019-03-04"},  # half a range
        {"semana": "2019-W99"},
        {"semana": "semana"},
    ):
        r = client.get(URL, params=params, headers=h)
        assert r.status_code == 422, (params, r.text)


def test_guard_allows_jefe_and_horario_academico_editors_only(e: Escenario) -> None:
    for role in ("Jefe", "Decano", "Encargado"):
        assert _get(e, role, semana=SEMANA).status_code == 200, role
        r = client.get(
            f"{URL}.pdf",
            params={"semana": SEMANA},
            headers=e.auth(e.usuario(role)),
        )
        assert r.status_code == 200, role
    for role in ("Tecnico", "Auxiliar"):
        assert _get(e, role, semana=SEMANA).status_code == 403, role
        r = client.get(
            f"{URL}.pdf", params={"semana": SEMANA}, headers=e.auth(e.usuario(role))
        )
        assert r.status_code == 403, role


def test_decano_with_horario_academico_ver_only_is_refused(e: Escenario) -> None:
    decano = e.usuario("Decano")
    ejecutar(
        "insert into horarios.permisos_usuario (usuario_id, modulo, nivel)"
        + " values (:u, 'horario_academico', 'ver')",
        u=decano.id,
    )
    try:
        r = client.get(URL, params={"semana": SEMANA}, headers=e.auth(decano))
        assert r.status_code == 403
    finally:
        ejecutar("delete from horarios.permisos_usuario where usuario_id = :u", u=decano.id)


# --- PDF ----------------------------------------------------------------------------


@pytest.mark.usefixtures("datos")
def test_pdf_is_inline_with_the_week_name_and_spanish_sections(
    e: Escenario, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(actas_pdf, "COMPRIMIR", False)
    r = client.get(
        f"{URL}.pdf", params={"semana": SEMANA}, headers=e.auth(e.usuario("Decano"))
    )
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["content-disposition"] == (
        'inline; filename="reporte-semanal-2019-W10.pdf"'
    )
    pdf = r.content
    assert pdf.startswith(b"%PDF")
    for texto in (
        b"Reporte semanal de laboratorios",
        b"Ocupaci",
        b"Operatividad de PCs",
        b"Cesiones",
        b"Reubicaciones",
        b"Tickets de laboratorio",
        b"Escalados a Soporte",
    ):
        assert texto in pdf, texto
    assert b"/Count 1" in pdf or b"/Count 2" in pdf

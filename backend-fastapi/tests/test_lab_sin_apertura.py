"""B1: aviso `lab_sin_apertura` (migration 0055).

`horarios.fn_avisar_labs_sin_apertura(p_momento)` is called with a fixed moment on a
far-future Monday (2034-03-06, no data there) so every case is deterministic. The
recipients are the encargados plus `fn_perfiles_en_turno(p_momento)`; a test encargado
guarantees there is at least one.
"""

from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone
from typing import cast

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from tests.ocupacion_util import Escenario, ejecutar


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
LA_PAZ = timezone(timedelta(hours=-4))
DIA = date(2034, 3, 6)  # Monday
LUNES = 1


def _momento(hora: str, dia: date = DIA) -> datetime:
    h, m = (int(x) for x in hora.split(":"))
    return datetime(dia.year, dia.month, dia.day, h, m, tzinfo=LA_PAZ)


def _avisar(momento: datetime) -> int:
    with SessionLocal() as db:
        total = cast(
            int,
            db.execute(
                text("select horarios.fn_avisar_labs_sin_apertura(:m)"), {"m": momento}
            ).scalar_one(),
        )
        db.commit()
    return total


def _avisos(lab: int) -> list[tuple[str, str]]:
    with SessionLocal() as db:
        filas = db.execute(
            text(
                "select cast(destinatario_id as text), titulo from horarios.avisos"
                + " where tipo = 'lab_sin_apertura' and enlace = :e order by 1"
            ),
            {"e": f"/laboratorios?lab={lab}"},
        ).all()
    return [(cast(str, f[0]), cast(str, f[1])) for f in filas]


def _destinatarios(momento: datetime) -> list[str]:
    with SessionLocal() as db:
        filas = cast(
            list[str],
            db.execute(
                text(
                    "select distinct cast(d as text) from unnest("
                    + "horarios.fn_perfiles_con_rol('{encargado}')"
                    + " || array(select horarios.fn_perfiles_en_turno(:m))) d"
                ),
                {"m": momento},
            )
            .scalars()
            .all(),
        )
    return sorted(filas)


def _alerta(lab: int, activa: bool = True) -> None:
    ejecutar(
        "update horarios.ambientes set alerta_sin_apertura = :a where id = :id",
        a=activa,
        id=lab,
    )


def _apertura(lab: int, turno: str, en: datetime) -> None:
    ejecutar(
        """
        insert into horarios.atenciones
               (ambiente_id, tipo, estado, descripcion, turno, creado_en)
        values (:lab, 'apertura_lab', 'resuelto', 'Apertura de prueba', :turno, :en)
        """,
        lab=lab,
        turno=turno,
        en=en,
    )


@pytest.fixture
def e() -> Iterator[Escenario]:
    esc = Escenario("ZZSA-")
    encargado = esc.usuario("Encargado")
    # The perfil is created on the first asignacion request
    assert client.get("/api/asignacion/me", headers=esc.auth(encargado)).status_code == 200
    yield esc
    with SessionLocal() as db:
        _ = db.execute(
            text(
                "delete from horarios.avisos where tipo = 'lab_sin_apertura'"
                + " and enlace in (select '/laboratorios?lab=' || id"
                + " from horarios.ambientes where codigo like :p)"
            ),
            {"p": f"{esc.prefijo}%"},
        )
        db.commit()
    esc.limpiar()


def test_no_flag_no_aviso(e: Escenario) -> None:
    lab = e.lab()
    _ = e.clase(lab, LUNES, "07:15", "09:00", DIA, DIA)
    assert _avisar(_momento("07:35")) == 0
    assert _avisos(lab) == []


def test_late_class_without_apertura_warns_each_recipient_once(e: Escenario) -> None:
    lab = e.lab("LAB")
    _alerta(lab)
    _ = e.clase(lab, LUNES, "07:15", "09:00", DIA, DIA)
    momento = _momento("07:35")
    assert _avisar(momento) > 0
    avisos = _avisos(lab)
    destinatarios = _destinatarios(momento)
    assert destinatarios
    assert [d for d, _ in avisos] == destinatarios
    codigo = e.nombre("LAB")
    assert avisos[0][1] == f"{codigo} sin apertura: clase de 07:15 ({e.materia_nombre()})"
    # A second read (same or later moment) adds nothing
    assert _avisar(momento) == 0
    assert _avisar(_momento("08:30")) == 0
    assert len(_avisos(lab)) == len(destinatarios)


def test_apertura_of_the_turno_silences_it(e: Escenario) -> None:
    lab = e.lab()
    _alerta(lab)
    _ = e.clase(lab, LUNES, "07:15", "09:00", DIA, DIA)
    _apertura(lab, "M", _momento("07:05"))
    assert _avisar(_momento("07:40")) == 0
    assert _avisos(lab) == []


def test_class_starting_soon_or_just_started_does_not_warn(e: Escenario) -> None:
    lab = e.lab()
    _alerta(lab)
    _ = e.clase(lab, LUNES, "07:15", "09:00", DIA, DIA)
    assert _avisar(_momento("07:10")) == 0  # starts in 5 min
    assert _avisar(_momento("07:29")) == 0  # 14 min late: still within the 15 min
    assert _avisos(lab) == []
    assert _avisar(_momento("07:30")) > 0


def test_occupation_in_another_turno_uses_that_turno(e: Escenario) -> None:
    lab = e.lab("LAB")
    _alerta(lab)
    _apertura(lab, "M", _momento("07:00"))
    # 14:00 is inside MD (12-16) only; T starts at 14:30
    _ = e.clase(lab, LUNES, "14:00", "15:30", DIA, DIA)
    assert _avisar(_momento("14:20")) > 0
    assert all("clase de 14:00" in t for _, t in _avisos(lab))
    with SessionLocal() as db:
        turnos = db.execute(
            text(
                "select turno from horarios.labs_sin_apertura_avisados where ambiente_id = :a"
            ),
            {"a": lab},
        ).scalars()
        assert list(turnos) == ["MD"]


def test_overlapping_windows_pick_the_later_turno(e: Escenario) -> None:
    lab = e.lab()
    _alerta(lab)
    _apertura(lab, "MD", _momento("12:00"))
    # 15:00 is inside MD (12-16) and T (14:30-18:30): T wins, and it has no apertura
    _ = e.clase(lab, LUNES, "15:00", "16:30", DIA, DIA)
    assert _avisar(_momento("15:20")) > 0
    _apertura(lab, "T", _momento("15:25"))
    lab2 = e.lab()
    _alerta(lab2)
    _apertura(lab2, "T", _momento("14:40"))
    _ = e.clase(lab2, LUNES, "16:40", "17:30", DIA, DIA)  # T only; another time: same docente
    assert _avisar(_momento("15:20")) == 0


def test_cesion_and_reserva_count(e: Escenario) -> None:
    lab_c, lab_r = e.lab("CES"), e.lab("RES")
    _alerta(lab_c)
    _alerta(lab_r)
    horario = e.clase(lab_c, LUNES, "18:15", "20:00", DIA, DIA)
    _ = e.cesion(horario, DIA)
    _ = e.reserva(lab_r, DIA, "18:30", "20:00")
    assert _avisar(_momento("18:50")) > 0
    assert all("clase cedida de 18:15" in t for _, t in _avisos(lab_c))
    assert all("evento de 18:30" in t for _, t in _avisos(lab_r))
    assert _avisos(lab_c) and _avisos(lab_r)


def test_relocated_class_is_checked_on_the_destination_lab(e: Escenario) -> None:
    origen, destino = e.lab(), e.lab()
    _alerta(origen)
    _alerta(destino)
    horario = e.clase(origen, LUNES, "07:15", "09:00", DIA, DIA)
    _ = e.reubicacion(horario, DIA, destino)
    assert _avisar(_momento("07:40")) > 0
    assert _avisos(origen) == []
    assert _avisos(destino)


def test_feriado_never_warns(e: Escenario) -> None:
    lab = e.lab()
    _alerta(lab)
    _ = e.clase(lab, LUNES, "07:15", "09:00", DIA, DIA)
    ejecutar(
        "insert into horarios.feriados (fecha, descripcion) values (:f, :d)",
        f=DIA,
        d=e.nombre("Feriado"),
    )
    try:
        assert _avisar(_momento("07:40")) == 0
        assert _avisos(lab) == []
    finally:
        ejecutar("delete from horarios.feriados where fecha = :f", f=DIA)


def test_reading_the_bell_runs_the_check(e: Escenario) -> None:
    """GET /avisos/conteo runs the check with now(): a reserva today that started 20 min ago."""
    ahora = datetime.now(LA_PAZ)
    inicio = ahora - timedelta(minutes=20)
    if not (inicio.hour >= 7 and inicio.date() == ahora.date() and ahora.hour < 22):
        pytest.skip("outside the shift windows of today")
    lab = e.lab()
    _alerta(lab)
    _ = e.reserva(
        lab, ahora.date(), inicio.strftime("%H:%M"), (ahora + timedelta(hours=1)).strftime("%H:%M")
    )
    encargado = e.usuario("Encargado")
    r = client.get("/api/asignacion/avisos/conteo", headers=e.auth(encargado))
    assert r.status_code == 200, r.text
    assert any(_avisos(lab))


def test_ambiente_flag_is_exposed_and_editable_with_laboratorios_editar(
    e: Escenario,
) -> None:
    lab = e.lab()
    encargado = e.usuario("Encargado")
    url = f"/api/asignacion/ambientes/{lab}"
    r = client.patch(url, json={"alerta_sin_apertura": True}, headers=e.auth(encargado))
    assert r.status_code == 200, r.text
    assert cast(dict[str, object], r.json())["alerta_sin_apertura"] is True
    tecnico = e.usuario("Tecnico")
    r = client.patch(url, json={"alerta_sin_apertura": False}, headers=e.auth(tecnico))
    assert r.status_code == 403
    lista = client.get("/api/asignacion/ambientes", headers=e.auth(encargado))
    fila = next(a for a in cast(list[dict[str, object]], lista.json()) if a["id"] == lab)
    assert fila["alerta_sin_apertura"] is True

"""Tests del horario por dia, la cobertura separada y el turno fijo de los jefes.

Usa dos módulos de prueba en 2099 para no tocar datos reales y los borra al final.
"""

import os
from collections.abc import Iterator
from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db.session import SessionLocal
from app.main import app
from app.models.horario import Horario
from app.models.periodo_modulo import PeriodoModulo
from app.models.usuario import Usuario

UID_DIEGO = 2
UID_PAUL = 3
UID_JEFE = 8

PRUEBA = "Módulo de prueba 2099"
OTRO = "Módulo de prueba 2099 · b"
LUNES, SABADO = 1, 6
_periodos: dict[str, int] = {}

client = TestClient(app)
EMAILS = {
    2: "diego.rocha@demo.upds.test",
    3: "pablo.flores@demo.upds.test",
    8: "julio.mamani@demo.upds.test",
}
_tokens: dict[int, str] = {}


def h(uid: int) -> dict[str, str]:
    if uid not in _tokens:
        r = client.post(
            "/api/auth/login",
            json={"email": EMAILS[uid], "password": os.environ["SEED_PASSWORD"]},
        )
        assert r.status_code == 200, r.text
        _tokens[uid] = r.json()["token"]
    return {"Authorization": f"Bearer {_tokens[uid]}"}


def _crear_periodo(nombre: str, inicio: date, fin: date) -> int:
    with SessionLocal() as db:
        periodo = db.scalars(
            select(PeriodoModulo).where(PeriodoModulo.nombre == nombre)
        ).first()
        if periodo is None:
            periodo = PeriodoModulo(nombre=nombre, fecha_inicio=inicio, fecha_fin=fin)
            db.add(periodo)
            db.commit()
        return periodo.id


@pytest.fixture(scope="module", autouse=True)
def _periodos_de_prueba() -> Iterator[None]:
    _periodos[PRUEBA] = _crear_periodo(PRUEBA, date(2099, 1, 5), date(2099, 2, 1))
    _periodos[OTRO] = _crear_periodo(OTRO, date(2099, 2, 9), date(2099, 3, 8))
    try:
        yield
    finally:
        with SessionLocal() as db:
            for periodo_id in _periodos.values():
                for fila in db.scalars(
                    select(Horario).where(Horario.periodo_id == periodo_id)
                ).all():
                    db.delete(fila)
            db.flush()
            for periodo_id in _periodos.values():
                periodo = db.get(PeriodoModulo, periodo_id)
                if periodo is not None:
                    db.delete(periodo)
            db.commit()


def _horario(
    usuario_id: int, dia: int, inicio1: str, fin1: str, periodo: str = PRUEBA
) -> dict[str, object]:
    return {
        "usuario_id": usuario_id,
        "dia_semana": dia,
        "hora_inicio1": inicio1,
        "hora_fin1": fin1,
        "hora_inicio2": None,
        "hora_fin2": None,
        "periodo_id": _periodos[periodo],
    }


def _limpiar() -> None:
    with SessionLocal() as db:
        for fila in db.scalars(
            select(Horario).where(Horario.periodo_id.in_(list(_periodos.values())))
        ).all():
            db.delete(fila)
        db.commit()


def _cobertura() -> dict[str, Any]:
    r = client.get(
        "/api/horarios/cobertura",
        params={"periodo_id": _periodos[PRUEBA]},
        headers=h(UID_JEFE),
    )
    assert r.status_code == 200, r.text
    return r.json()


def _franja(bloques: list[dict[str, Any]], nombre: str) -> list[str]:
    return next(f["tecnicos"] for f in bloques if f["franja"] == nombre)


def test_lote_guarda_los_cinco_dias_de_una():
    _limpiar()
    try:
        lote = {
            "asignaciones": [
                _horario(UID_DIEGO, dia, "08:00", "16:00") for dia in range(1, 6)
            ]
        }
        assert (
            client.post(
                "/api/horarios/lote", json=lote, headers=h(UID_JEFE)
            ).status_code
            == 204
        )
        rows = client.get(
            "/api/horarios",
            params={"periodo_id": _periodos[PRUEBA]},
            headers=h(UID_JEFE),
        ).json()
        assert len(rows) == 5
        assert sorted(r["dia_semana"] for r in rows) == [1, 2, 3, 4, 5]

        vacio = client.post(
            "/api/horarios/lote", json={"asignaciones": []}, headers=h(UID_JEFE)
        )
        assert vacio.status_code == 400
    finally:
        _limpiar()


def test_cobertura_separa_laborable_de_sabado_y_excluye_jefes():
    _limpiar()
    try:
        for dto in (
            _horario(UID_DIEGO, LUNES, "08:00", "16:00"),
            _horario(UID_DIEGO, SABADO, "08:00", "12:00"),
            _horario(UID_PAUL, LUNES, "12:00", "20:00"),
            _horario(UID_PAUL, SABADO, "14:30", "18:30"),
            _horario(UID_JEFE, LUNES, "08:00", "12:00"),
        ):
            assert (
                client.post("/api/horarios", json=dto, headers=h(UID_JEFE)).status_code
                == 204
            )

        datos = _cobertura()
        assert datos["periodo_id"] == _periodos[PRUEBA]
        assert len(datos["laborable"]) == 4 and len(datos["sabado"]) == 4

        with SessionLocal() as db:
            diego, paul, jefe = (
                db.get(Usuario, uid) for uid in (UID_DIEGO, UID_PAUL, UID_JEFE)
            )
        assert diego is not None and paul is not None and jefe is not None
        laborable = datos["laborable"]
        assert _franja(laborable, "Mañana") == [diego.display_name]
        assert sorted(_franja(laborable, "Medio día")) == sorted(
            [diego.display_name, paul.display_name]
        )
        assert _franja(laborable, "Noche") == [paul.display_name]

        sabado = datos["sabado"]
        assert _franja(sabado, "Mañana") == [diego.display_name]
        assert _franja(sabado, "Medio día") == []
        assert _franja(sabado, "Tarde") == [paul.display_name]
        assert _franja(sabado, "Noche") == []

        todos = [
            n for bloque in (laborable, sabado) for f in bloque for n in f["tecnicos"]
        ]
        assert jefe.display_name not in todos
    finally:
        _limpiar()


def test_eliminar_el_horario_de_un_dia():
    _limpiar()
    try:
        dto = _horario(UID_DIEGO, LUNES, "08:00", "16:00")
        assert (
            client.post("/api/horarios", json=dto, headers=h(UID_JEFE)).status_code
            == 204
        )
        r = client.delete(
            "/api/horarios",
            params={
                "usuario_id": UID_DIEGO,
                "periodo_id": _periodos[PRUEBA],
                "dia_semana": LUNES,
            },
            headers=h(UID_JEFE),
        )
        assert r.status_code == 204
        rows = client.get(
            "/api/horarios",
            params={"periodo_id": _periodos[PRUEBA]},
            headers=h(UID_JEFE),
        ).json()
        assert rows == []
    finally:
        _limpiar()


def test_sin_horario_hoy_figura_fuera_de_turno():
    """El usuario ya cargo horarios reales, asi que el test limpia el turno de hoy de
    una persona y lo restaura: no depende de que el módulo este vacio."""
    from datetime import UTC, datetime

    from app.models.usuario import Usuario
    from app.services.horarios import fecha_la_paz, periodo_vigente

    hoy = fecha_la_paz()
    dia = hoy.isoweekday()
    respaldo: list[dict[str, Any]] = []
    with SessionLocal() as db:
        vigente = periodo_vigente(db, hoy)
        assert vigente is not None
        periodo_id = vigente.id
        for fila in db.scalars(
            select(Horario).where(
                Horario.usuario_id == UID_DIEGO,
                Horario.periodo_id == periodo_id,
                Horario.dia_semana == dia,
            )
        ).all():
            respaldo.append(
                {
                    "label": fila.label,
                    "hora_inicio1": fila.hora_inicio1,
                    "hora_fin1": fila.hora_fin1,
                    "hora_inicio2": fila.hora_inicio2,
                    "hora_fin2": fila.hora_fin2,
                }
            )
            db.delete(fila)
        usuario = db.get(Usuario, UID_DIEGO)
        assert usuario is not None
        estado_previo = usuario.estado_actual
        usuario.estado_actual = "Disponible"
        db.commit()

    try:
        assert (
            client.patch(
                "/api/usuarios/estado",
                json={"estado_actual": "disponible"},
                headers=h(UID_DIEGO),
            ).status_code
            == 403
        )
        usuarios = client.get("/api/usuarios", headers=h(UID_JEFE)).json()
        diego = next(u for u in usuarios if u["id"] == UID_DIEGO)
        assert diego["estado_actual"] == "extraturno"
    finally:
        with SessionLocal() as db:
            for datos in respaldo:
                db.add(
                    Horario(
                        usuario_id=UID_DIEGO,
                        periodo_id=periodo_id,
                        dia_semana=dia,
                        created_at=datetime.now(UTC),
                        **datos,
                    )
                )
            usuario = db.get(Usuario, UID_DIEGO)
            assert usuario is not None
            usuario.estado_actual = estado_previo
            db.commit()


def test_entra_a_las_da_el_proximo_bloque_de_hoy():
    from datetime import UTC, datetime

    from app.models.horario import Horario
    from app.routers.usuarios import _entra_a_las

    h = Horario(
        usuario_id=1,
        label="08:00-12:00 + 14:30-18:30",
        hora_inicio1="08:00",
        hora_fin1="12:00",
        hora_inicio2="14:30",
        hora_fin2="18:30",
        dia_semana=1,
        periodo_id=9,
        created_at=datetime.now(UTC),
    )
    # 13:00 en La Paz: entre bloques, el próximo arranca 14:30
    assert _entra_a_las(h, datetime(2026, 9, 22, 17, 0, tzinfo=UTC)) == "14:30"
    # 10:00 en La Paz: ya está en turno, no hay "entra"
    assert _entra_a_las(h, datetime(2026, 9, 22, 14, 0, tzinfo=UTC)) is None
    # 21:00 en La Paz: ya no entra más hoy
    assert _entra_a_las(h, datetime(2026, 9, 23, 1, 0, tzinfo=UTC)) is None
    # sin horario cargado no hay nada que anunciar
    assert _entra_a_las(None, datetime(2026, 9, 22, 17, 0, tzinfo=UTC)) is None


def test_cargar_un_modulo_no_toca_otro():
    _limpiar()
    try:
        for dto in (
            _horario(UID_DIEGO, LUNES, "08:00", "16:00"),
            _horario(UID_DIEGO, LUNES, "12:00", "20:00", periodo=OTRO),
        ):
            assert (
                client.post("/api/horarios", json=dto, headers=h(UID_JEFE)).status_code
                == 204
            )
        for nombre, inicio in ((PRUEBA, "08:00"), (OTRO, "12:00")):
            rows = client.get(
                "/api/horarios",
                params={"periodo_id": _periodos[nombre]},
                headers=h(UID_JEFE),
            ).json()
            assert [r["hora_inicio1"] for r in rows] == [inicio]

        inexistente = dict(_horario(UID_DIEGO, LUNES, "08:00", "16:00"))
        inexistente["periodo_id"] = -1
        r = client.post("/api/horarios", json=inexistente, headers=h(UID_JEFE))
        assert r.status_code == 400
    finally:
        _limpiar()


def test_periodos_ordenados_con_el_vigente_marcado():
    r = client.get("/api/horarios/periodos", headers=h(UID_DIEGO))
    assert r.status_code == 200, r.text
    periodos = r.json()
    inicios = [p["fecha_inicio"] for p in periodos]
    assert inicios == sorted(inicios)
    assert sum(p["vigente"] for p in periodos) == 1
    prueba = next(p for p in periodos if p["id"] == _periodos[PRUEBA])
    assert prueba["nombre"] == PRUEBA and prueba["vigente"] is False
    assert (prueba["fecha_inicio"], prueba["fecha_fin"]) == ("2099-01-05", "2099-02-01")

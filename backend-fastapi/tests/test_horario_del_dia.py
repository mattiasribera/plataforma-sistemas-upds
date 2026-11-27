"""Today's schedule is the weekday row of the academic module in force (La Paz date).

Schedules are keyed by module, not by calendar month: the module in force on a
date is the latest one that started on or before it, so the breaks between
modules keep the previous module's schedule. Each user has one Horario row per
weekday; picking any row of the module marked a split-shift técnico out of shift
all afternoon whenever an earlier-created row (a Saturday 08:00-12:00) came back
first.
"""

from datetime import UTC, date, datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models.horario import Horario
from app.models.periodo_modulo import PeriodoModulo
from app.models.usuario import Usuario
from app.services.horarios import horario_del_dia, horarios_del_dia, periodo_vigente

CREADO = datetime(2026, 9, 30, tzinfo=UTC)
MODULO_10, MODULO_11, MODULO_12 = 10, 11, 12


@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    # Only the tables the lookup needs (SQLite has no EXCLUDE constraint)
    Usuario.__table__.create(engine)
    PeriodoModulo.__table__.create(engine)
    Horario.__table__.create(engine)
    with Session(engine) as session:
        session.add_all(
            [
                PeriodoModulo(
                    id=MODULO_10,
                    nombre="Módulo 10",
                    fecha_inicio=date(2026, 10, 1),
                    fecha_fin=date(2026, 10, 28),
                ),
                PeriodoModulo(
                    id=MODULO_11,
                    nombre="Módulo 11",
                    fecha_inicio=date(2026, 10, 29),
                    fecha_fin=date(2026, 11, 26),
                ),
                PeriodoModulo(
                    id=MODULO_12,
                    nombre="Módulo 12",
                    fecha_inicio=date(2026, 11, 27),
                    fecha_fin=date(2026, 12, 23),
                ),
            ]
        )
        # Saturday row created first, so an unordered lookup returns it first
        session.add(_fila(MODULO_11, 6, "08:00", "12:00"))
        for dia in range(1, 6):
            session.add(_fila(MODULO_11, dia, "08:00", "10:30", "13:30", "19:00"))
        session.add(_fila(MODULO_10, 4, "14:00", "22:00"))
        session.add(_fila(MODULO_10, 6, "14:00", "22:00"))
        session.add(_fila(MODULO_12, 1, "07:00", "15:00"))
        session.add(_fila(MODULO_12, 1, "09:00", "17:00", usuario_id=2))
        session.commit()
        yield session


def _fila(
    periodo_id: int,
    dia: int,
    inicio1: str,
    fin1: str,
    inicio2: str | None = None,
    fin2: str | None = None,
    usuario_id: int = 1,
) -> Horario:
    return Horario(
        usuario_id=usuario_id,
        label=f"{inicio1}-{fin1}",
        hora_inicio1=inicio1,
        hora_fin1=fin1,
        hora_inicio2=inicio2,
        hora_fin2=fin2,
        dia_semana=dia,
        periodo_id=periodo_id,
        created_at=CREADO,
    )


def test_uses_the_weekday_row_of_the_module_in_force(db):
    # Thursday 2026-10-29 15:30 in La Paz (UTC-4): first day of Módulo 11
    horario = horario_del_dia(db, 1, datetime(2026, 10, 29, 19, 30, tzinfo=UTC))
    assert horario is not None
    assert (horario.periodo_id, horario.dia_semana) == (MODULO_11, 4)
    assert (horario.hora_inicio2, horario.hora_fin2) == ("13:30", "19:00")


def test_the_previous_day_still_uses_the_previous_module(db):
    # Wednesday 2026-10-28 is the last day of Módulo 10, which has no Wednesday row
    assert horario_del_dia(db, 1, datetime(2026, 10, 28, 15, 0, tzinfo=UTC)) is None
    # Thursday 2026-10-22 uses Módulo 10's Thursday row
    horario = horario_del_dia(db, 1, datetime(2026, 10, 22, 15, 0, tzinfo=UTC))
    assert horario is not None and horario.periodo_id == MODULO_10


def test_a_module_that_runs_into_the_next_month_keeps_its_schedule(db):
    # Monday 2026-11-02 is in November but still inside Módulo 11
    horario = horario_del_dia(db, 1, datetime(2026, 11, 2, 15, 0, tzinfo=UTC))
    assert horario is not None
    assert (horario.periodo_id, horario.dia_semana) == (MODULO_11, 1)


def test_a_break_keeps_the_previous_module(db):
    # Monday 2026-12-28 falls after Módulo 12 ended: técnicos still work the break
    assert periodo_vigente(db, date(2026, 12, 28)).id == MODULO_12
    horario = horario_del_dia(db, 1, datetime(2026, 12, 28, 15, 0, tzinfo=UTC))
    assert horario is not None
    assert (horario.periodo_id, horario.hora_inicio1) == (MODULO_12, "07:00")


def test_uses_the_la_paz_date_not_utc(db):
    # Wednesday 2026-10-28 23:00 in La Paz is already Thursday 2026-10-29 in UTC:
    # still Módulo 10, and Módulo 10 has no Wednesday row
    assert horario_del_dia(db, 1, datetime(2026, 10, 29, 3, 0, tzinfo=UTC)) is None
    # Saturday 2026-10-31 21:00 in La Paz is already Sunday 2026-11-01 in UTC
    horario = horario_del_dia(db, 1, datetime(2026, 11, 1, 1, 0, tzinfo=UTC))
    assert horario is not None
    assert (horario.periodo_id, horario.dia_semana) == (MODULO_11, 6)


def test_no_row_for_today(db):
    # Sunday 2026-11-01 in La Paz: no schedule that day
    assert horario_del_dia(db, 1, datetime(2026, 11, 1, 15, 0, tzinfo=UTC)) is None


def test_no_module_before_the_first_one(db):
    assert periodo_vigente(db, date(2026, 9, 30)) is None
    assert horario_del_dia(db, 1, datetime(2026, 9, 30, 15, 0, tzinfo=UTC)) is None
    assert horarios_del_dia(db, datetime(2026, 9, 30, 15, 0, tzinfo=UTC)) == {}


def test_bulk_lookup_returns_todays_row_per_user(db):
    # Monday 2026-12-28 (break after Módulo 12)
    horarios = horarios_del_dia(db, datetime(2026, 12, 28, 15, 0, tzinfo=UTC))
    assert sorted(horarios) == [1, 2]
    assert horarios[1].hora_inicio1 == "07:00"
    assert horarios[2].hora_inicio1 == "09:00"

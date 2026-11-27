"""Fixtures compartidas.

El equipo ya tiene horarios reales cargados, así que un test que necesite estar
en turno se fabrica su propia ventana para hoy y la restaura al salir: si no,
el resultado dependería de la hora a la que se corra la suite.

La preparación va DENTRO del try: si falla a mitad, el finally igual restaura y
la base no queda con el turno de prueba pegado.

Ojo: la regla mira el reloj, así que si la suite corre justo al cruzar la
medianoche estos tests pueden fallar por el cambio de día (ventana de ~1s).
"""

import os
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlsplit

import pytest
from sqlalchemy import select

from app.db.base import SessionLocal
from app.models.horario import Horario
from app.services.horarios import fecha_la_paz, periodo_vigente


def _exigir_base_de_pruebas() -> None:
    """Estos tests escriben en la base a la que apunte DATABASE_URL. Nunca deben correr
    sobre la de produccion: tienen que usar una copia, y su nombre termina en _test."""
    base = urlsplit(os.environ.get("DATABASE_URL", "")).path.lstrip("/")
    if not base.endswith("_test"):
        raise RuntimeError(
            f"los tests escriben en la base '{base or '?'}' y no termina en _test. "
            "Correlos con DATABASE_URL apuntando a una copia de produccion, o a una "
            "base vacia migrada y sembrada con tests/ci_seed.py (como la CI)."
        )


_exigir_base_de_pruebas()

# The suite logs in hundreds of times from one client: rate limiting stays off
# here, and tests/test_rate_limit.py switches it on for its own cases.
from app.core.config import settings as _settings  # noqa: E402

_settings.RATE_LIMIT_ENABLED = False

CAMPOS = ("label", "hora_inicio1", "hora_fin1", "hora_inicio2", "hora_fin2")
TEMPORAL = {
    "label": "00:00-23:59",
    "hora_inicio1": "00:00",
    "hora_fin1": "23:59",
    "hora_inicio2": None,
    "hora_fin2": None,
}


def _hoy() -> tuple[int, int]:
    """(periodo_id, dia ISO) de hoy en La Paz: el módulo vigente y el día de la semana."""
    fecha = fecha_la_paz()
    with SessionLocal() as db:
        periodo = periodo_vigente(db, fecha)
    if periodo is None:
        raise RuntimeError(f"no hay módulo vigente el {fecha}: falta PeriodosModulo")
    return periodo.id, fecha.isoweekday()


def _de_hoy(db: Any, usuario_id: int, periodo_id: int, dia: int) -> list[Horario]:
    return list(
        db.scalars(
            select(Horario).where(
                Horario.usuario_id == usuario_id,
                Horario.periodo_id == periodo_id,
                Horario.dia_semana == dia,
            )
        ).all()
    )


def _borrar(usuario_id: int, periodo_id: int, dia: int) -> None:
    with SessionLocal() as db:
        for fila in _de_hoy(db, usuario_id, periodo_id, dia):
            db.delete(fila)
        db.commit()


def _crear(usuario_id: int, periodo_id: int, dia: int, datos: dict[str, Any]) -> None:
    with SessionLocal() as db:
        db.add(
            Horario(
                usuario_id=usuario_id,
                periodo_id=periodo_id,
                dia_semana=dia,
                created_at=datetime.now(UTC),
                **datos,
            )
        )
        db.commit()


@contextmanager
def _turno_que_cubre_ahora(usuario_id: int) -> Iterator[None]:
    periodo_id, dia = _hoy()
    with SessionLocal() as db:
        respaldo = [
            {campo: getattr(fila, campo) for campo in CAMPOS}
            for fila in _de_hoy(db, usuario_id, periodo_id, dia)
        ]
    try:
        _borrar(usuario_id, periodo_id, dia)
        _crear(usuario_id, periodo_id, dia, TEMPORAL)
        yield
    finally:
        _borrar(usuario_id, periodo_id, dia)
        for datos in respaldo:
            _crear(usuario_id, periodo_id, dia, datos)


@pytest.fixture
def turno_ahora() -> Callable[[int], Any]:
    return _turno_que_cubre_ahora

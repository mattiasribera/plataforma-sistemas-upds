"""The demo seed's history covers the Soporte dashboard's six-month views.

"Últimos 6 meses" (the trend shown for short ranges) asks for the current month
and the five before it, and "Últimos 3 meses" compares with the three months
before those, so both read from the 1st of the month five months back. The
support tickets and the lab shifts are seeded on every Monday-to-Saturday day
from that date to today.
"""

import importlib.util
from datetime import date
from pathlib import Path
from types import ModuleType

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "seed_demo.py"


def _seed() -> ModuleType:
    spec = importlib.util.spec_from_file_location("seed_demo_historia", SCRIPT)
    assert spec is not None and spec.loader is not None
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


@pytest.mark.parametrize(
    ("hoy", "inicio"),
    [
        (date(2026, 11, 27), date(2026, 6, 1)),
        (date(2026, 6, 1), date(2026, 1, 1)),
        (date(2026, 3, 31), date(2025, 10, 1)),
        (date(2027, 1, 15), date(2026, 8, 1)),
    ],
)
def test_history_starts_on_the_first_of_the_month_five_months_back(
    hoy: date, inicio: date
) -> None:
    assert _seed().inicio_historia(hoy) == inicio


@pytest.mark.parametrize(
    "hoy", [date(2026, 11, 27), date(2026, 1, 4), date(2026, 8, 31)]
)
def test_seeded_days_span_all_six_months_up_to_today(hoy: date) -> None:
    seed = _seed()
    dias = seed.dias_historia(hoy)
    inicio = seed.inicio_historia(hoy)
    assert dias == sorted(dias)
    assert dias[0] < inicio.replace(day=4)
    assert dias[0] >= inicio
    assert dias[-1] == max(d for d in (hoy, *dias) if d.isoweekday() <= 6)
    assert all(d.isoweekday() <= 6 for d in dias)
    meses = {(d.year, d.month) for d in dias}
    assert len(meses) == 6
    # Every month has at least three weeks of working days (the current one may be young).
    for anio, mes in meses - {(hoy.year, hoy.month)}:
        assert sum(1 for d in dias if (d.year, d.month) == (anio, mes)) >= 20

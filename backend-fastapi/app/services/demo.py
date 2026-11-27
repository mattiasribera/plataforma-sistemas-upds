"""Demo accounts of the public portfolio demo (docs/DEMO.md).

One fixed, seeded account per role behind the one-click sign-in
(`POST /api/auth/demo`, only with `DEMO_MODE=true`). `scripts/seed_demo.py`
creates them; every person here is invented. Data plus `exigir_no_demo`, which
reads the settings only when called, so the seed scripts can import this module
without the API configuration.
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException

DOMINIO_DEMO = "demo.upds.test"

RolDemo = Literal["jefe", "tecnico", "encargado", "auxiliar"]


@dataclass(frozen=True)
class CuentaDemo:
    email: str
    nombre: str
    role: str
    # Usuarios.CanViewDashboard: reports and audit access.
    dashboard: bool


CUENTAS_DEMO: dict[RolDemo, CuentaDemo] = {
    "jefe": CuentaDemo(f"demo.jefe@{DOMINIO_DEMO}", "Valeria Ortiz Paz", "Jefe", True),
    "tecnico": CuentaDemo(
        f"demo.tecnico@{DOMINIO_DEMO}", "Martín Quiroga Salas", "Tecnico", False
    ),
    "encargado": CuentaDemo(
        f"demo.encargado@{DOMINIO_DEMO}", "Camila Ríos Vaca", "Encargado", False
    ),
    "auxiliar": CuentaDemo(
        f"demo.auxiliar@{DOMINIO_DEMO}", "Sebastián Molina Cruz", "Auxiliar", False
    ),
}

# The seed's marker: a database holding this account is a demo database.
EMAIL_MARCADOR = CUENTAS_DEMO["jefe"].email


def es_cuenta_demo(email: str) -> bool:
    return email.strip().lower() in {c.email for c in CUENTAS_DEMO.values()}


NO_EN_DEMO = "No disponible en la demo."


def _prohibido(mensaje: str) -> HTTPException:
    return HTTPException(status_code=403, detail=mensaje)


def exigir_no_demo(
    email: str, error: Callable[[str], HTTPException] = _prohibido
) -> None:
    """403 when DEMO_MODE is on and `email` is a demo account (shared by every visitor).

    Called by every write that changes an account (role, activo, name, password,
    Google link, especialidad, permisos), so one visitor cannot break the one-click
    sign-in for the others. `error` builds the 403 in the caller's error format.
    With DEMO_MODE off it never raises.
    """
    from app.core.config import settings  # lazy: the seed scripts import this module

    if settings.DEMO_MODE and es_cuenta_demo(email):
        raise error(NO_EN_DEMO)

"""Aging traffic light of pending Soporte tickets (feature semaforo-pendientes).

Age is wall-clock time since the ticket was created (`CreatedAt`), in whole minutes.
Each priority has two thresholds in hours, `(amarillo_desde, rojo_despues_de)`:
verde while age < amarillo_desde; amarillo while amarillo_desde <= age <= rojo_despues_de
(both ends inclusive); rojo only when age > rojo_despues_de. A ticket without priority
behaves as Media (2). The Angular inbox mirrors these numbers in
`frontend-angular/src/app/paginas/soporte/semaforo-pendientes.ts`.
"""

from datetime import datetime
from typing import Literal

Semaforo = Literal["verde", "amarillo", "rojo"]

PRIORIDAD_POR_DEFECTO = 2

# Prioridad -> (amarillo_desde, rojo_despues_de), in hours
UMBRALES_HORAS: dict[int, tuple[int, int]] = {
    1: (2, 4),  # Alta
    2: (24, 48),  # Media
    3: (72, 120),  # Baja
}

# Sort rank of `?orden=semaforo`: the most overdue first
RANGO: dict[Semaforo, int] = {"rojo": 0, "amarillo": 1, "verde": 2}


def edad_minutos(creada: datetime, ahora: datetime) -> int:
    """Whole minutes since `creada`; a future timestamp (clock skew) counts as 0."""
    return max(0, int((ahora - creada).total_seconds() // 60))


def semaforo(prioridad: int | None, minutos: int) -> Semaforo:
    desde, despues = UMBRALES_HORAS.get(
        prioridad or PRIORIDAD_POR_DEFECTO, UMBRALES_HORAS[PRIORIDAD_POR_DEFECTO]
    )
    if minutos < desde * 60:
        return "verde"
    if minutos <= despues * 60:
        return "amarillo"
    return "rojo"

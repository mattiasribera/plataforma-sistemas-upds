"""Mi turno: the phone-first home of an auxiliar or encargado (read-only).

Permission: fn_puede_ver, like the board and the timeline: every row it shows is
already readable with VER elsewhere in the module. The queries live in
`app.services.asignacion.mi_turno`.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Query

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion_turnos import TurnoCodigo
from app.services.asignacion import mi_turno as servicio
from app.services.asignacion.sql import not_found
from app.services.permisos import require_nivel

router = APIRouter()


@router.get("/mi-turno")
def mi_turno(
    db: AsignacionDb, turno: Annotated[TurnoCodigo | None, Query()] = None
) -> dict[str, Any]:
    """Turnos of the day (the active one, or `turno` when it is one of them) with
    its hours and one block per laboratory."""
    require_nivel(db, "mi_turno", "ver")
    datos = servicio.mi_turno(db, turno)
    if datos is None:
        raise not_found()
    return datos

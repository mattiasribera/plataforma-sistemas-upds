"""Loans of small items during a shift (feature prestamos-turno).

Permission: module mi_turno — `ver` lists, `editar` lends and marks returned.
The queries live in `app.services.prestamos`.
"""

from typing import Annotated

from fastapi import APIRouter, Query

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion.prestamos import PrestamoIn
from app.services import prestamos as servicio
from app.services.permisos import require_nivel

router = APIRouter()


@router.get("/prestamos")
def listar_prestamos(
    db: AsignacionDb,
    abiertos: Annotated[bool, Query()] = False,
    ambiente_id: Annotated[int | None, Query()] = None,
) -> list[dict[str, object]]:
    """Loans newest first; `abiertos=true` keeps the ones still lent."""
    require_nivel(db, "mi_turno", "ver")
    return servicio.listar(db, abiertos, ambiente_id)


@router.post("/prestamos", status_code=201)
def crear_prestamo(body: PrestamoIn, db: AsignacionDb) -> dict[str, object]:
    """Lend an item; the lender is the requester."""
    require_nivel(db, "mi_turno", "editar")
    return servicio.crear(db, body)


@router.post("/prestamos/{prestamo_id}/devolver")
def devolver_prestamo(prestamo_id: int, db: AsignacionDb) -> dict[str, object]:
    """Mark a loan returned (409 when it already was)."""
    require_nivel(db, "mi_turno", "editar")
    return servicio.devolver(db, prestamo_id)

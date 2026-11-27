"""Suplencias: a colleague covers an auxiliar's shift (feature suplencias).

Permission: module mi_turno `ver` lists one's own covers, `editar` asks for
one's own shift and cancels one's own pending request; equipo `editar` sees all
(`todas=true`), creates approved covers for anyone, approves, rejects and
cancels. The logic lives in `app.services.suplencias`.
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Query

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion.suplencias import EstadoSuplencia, ResolucionIn, SuplenciaIn
from app.services import suplencias as servicio

router = APIRouter()


@router.get("/suplencias")
def listar_suplencias(
    db: AsignacionDb,
    estado: Annotated[EstadoSuplencia | None, Query()] = None,
    desde: Annotated[date | None, Query()] = None,
    todas: Annotated[bool, Query()] = False,
) -> list[dict[str, object]]:
    return servicio.listar(db, estado, desde, todas)


@router.post("/suplencias", status_code=201)
def crear_suplencia(body: SuplenciaIn, db: AsignacionDb) -> dict[str, object]:
    return servicio.crear(db, body)


@router.post("/suplencias/{suplencia_id}/aprobar")
def aprobar_suplencia(
    suplencia_id: int, body: ResolucionIn, db: AsignacionDb
) -> dict[str, object]:
    return servicio.resolver(db, suplencia_id, "aprobada", body)


@router.post("/suplencias/{suplencia_id}/rechazar")
def rechazar_suplencia(
    suplencia_id: int, body: ResolucionIn, db: AsignacionDb
) -> dict[str, object]:
    return servicio.resolver(db, suplencia_id, "rechazada", body)


@router.post("/suplencias/{suplencia_id}/cancelar")
def cancelar_suplencia(suplencia_id: int, db: AsignacionDb) -> dict[str, object]:
    return servicio.cancelar(db, suplencia_id)

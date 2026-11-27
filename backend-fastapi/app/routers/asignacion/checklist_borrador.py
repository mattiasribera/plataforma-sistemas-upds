"""Autosaved draft of the open/close lab checklist (feature checklist-autoguardado, 0053).

Mi turno saves every tap right away; a reload restores the draft; confirming it
with the open/close ticket turns each "problema" answer into one ticket, once.
Registered before `checklist.router` so `/lab-checklists/borrador` is not read as
a checklist id. Permissions follow the existing checklist: read with
fn_puede_ver, write with fn_puede_operar; a draft belongs to its author only.
"""

from fastapi import APIRouter, Response

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion_checklist import (
    BorradorRespuestaIn,
    ConfirmarBorradorIn,
    TipoChecklist,
)
from app.schemas.asignacion_turnos import TurnoCodigo
from app.services.asignacion import checklist_borrador as borradores
from app.services.asignacion.sql import Permission, require, writing

router = APIRouter()


@router.get("/lab-checklists/borrador")
def ver_borrador(
    db: AsignacionDb, ambiente_id: int, tipo: TipoChecklist, turno: TurnoCodigo
) -> dict[str, object] | None:
    """The caller's draft of today for that lab, tipo and turno (null if none)."""
    require(db, Permission.VER)
    clave = borradores.Clave(ambiente_id, tipo, turno)
    borrador = borradores.mi_borrador(db, clave)
    return None if borrador is None else borradores.leer_checklist(db, borrador)


@router.put("/lab-checklists/borrador/respuestas/{item_id}")
def guardar_respuesta(
    item_id: int, body: BorradorRespuestaIn, db: AsignacionDb
) -> dict[str, object]:
    """Store one answer at once (the first tap creates the draft)."""
    require(db, Permission.OPERAR)
    clave = borradores.Clave(body.ambiente_id, body.tipo, body.turno)
    with writing(db):
        borrador = borradores.guardar_respuesta(db, clave, item_id, body.ok, body.nota)
    return borradores.leer_checklist(db, borrador)


@router.delete("/lab-checklists/borrador/respuestas/{item_id}", status_code=204)
def quitar_respuesta(
    item_id: int,
    db: AsignacionDb,
    ambiente_id: int,
    tipo: TipoChecklist,
    turno: TurnoCodigo,
) -> Response:
    """Un-answer one point of the caller's draft (no draft or answer: no-op)."""
    require(db, Permission.OPERAR)
    with writing(db):
        borradores.quitar_respuesta(
            db, borradores.Clave(ambiente_id, tipo, turno), item_id
        )
    return Response(status_code=204)


@router.post("/lab-checklists/borrador/confirmar")
def confirmar(body: ConfirmarBorradorIn, db: AsignacionDb) -> dict[str, object]:
    """Confirm the caller's draft with its open/close ticket (idempotent retry)."""
    require(db, Permission.OPERAR)
    clave = borradores.Clave(body.ambiente_id, body.tipo, body.turno)
    with writing(db):
        checklist_id = borradores.confirmar(db, clave, body.atencion_id)
    return borradores.leer_checklist(db, checklist_id)

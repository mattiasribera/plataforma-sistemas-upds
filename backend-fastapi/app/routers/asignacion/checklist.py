"""Guided open/close checklist of the labs (auxiliares A2, migration 0038).

Permissions (same SQL helpers as the rest of the module):
- read items and checklists: fn_puede_ver;
- manage items: fn_puede_gestionar_auxiliares (Jefe, Encargado);
- answer a checklist and turn a problem into an attention: fn_puede_operar,
  the same rule as writing the open/close ticket itself.

A checklist belongs to one open/close ticket (its lote): every ACTIVE item of
the ticket's tipo must be answered once, ok or problema with an optional note.
The trigger of 0038 takes tipo, lab, La Paz day and turno from the ticket.

Autosaved drafts (0053) live in `checklist_borrador.py`; summaries here only read
confirmed checklists, and a draft's problems become tickets when it is confirmed.
"""

from datetime import date
from typing import Any

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion_checklist import (
    ChecklistIn,
    ChecklistItemIn,
    ChecklistItemUpdate,
    TipoChecklist,
)
from app.schemas.asignacion_turnos import TurnoCodigo
from app.services.asignacion import checklist_borrador as borradores
from app.services.asignacion.sql import (
    Permission,
    delete_by_id,
    error_detail,
    insert_returning_id,
    not_found,
    require,
    rows,
    update_by_id,
    writing,
)

router = APIRouter()

_NOMBRE_TIPO = borradores.NOMBRE_TIPO


def _item(db: Session, item_id: int) -> dict:
    found = rows(
        db,
        text("select * from horarios.checklist_items where id = :id"),
        {"id": item_id},
    )
    if not found:
        raise not_found()
    return dict(found[0])


@router.get("/checklist-items")
def listar_items(
    db: AsignacionDb, tipo: TipoChecklist | None = None, todos: bool = False
) -> list[dict]:
    """Items in order; only active ones unless `todos` (the Configuración screen)."""
    require(db, Permission.VER)
    sql = text(
        """
        select * from horarios.checklist_items
         where (cast(:tipo as text) is null or tipo = :tipo) and (:todos or activo)
         order by tipo, orden, id
        """
    )
    return [dict(r) for r in rows(db, sql, {"tipo": tipo, "todos": todos})]


@router.post("/checklist-items", status_code=201)
def crear_item(body: ChecklistItemIn, db: AsignacionDb) -> dict:
    require(db, Permission.GESTIONAR_AUXILIARES)
    with writing(db):
        item_id = insert_returning_id(db, "checklist_items", body.model_dump())
    return _item(db, item_id)


@router.patch("/checklist-items/{item_id}")
def actualizar_item(item_id: int, body: ChecklistItemUpdate, db: AsignacionDb) -> dict:
    require(db, Permission.GESTIONAR_AUXILIARES)
    with writing(db):
        if not update_by_id(
            db, "checklist_items", item_id, body.model_dump(exclude_unset=True)
        ):
            raise not_found()
    return _item(db, item_id)


@router.delete("/checklist-items/{item_id}", status_code=204)
def eliminar_item(item_id: int, db: AsignacionDb) -> Response:
    """Answers already given keep the item text (snapshot)."""
    require(db, Permission.GESTIONAR_AUXILIARES)
    with writing(db):
        if not delete_by_id(db, "checklist_items", item_id):
            raise not_found()
    return Response(status_code=204)


# --- checklists of the tickets ---------------------------------------------------------


def _checklist(db: Session, checklist_id: int) -> dict[str, object]:
    return borradores.leer_checklist(db, checklist_id)


def resumen_checklists(fecha: str, turno: str) -> str:
    """Summary SELECT of the checklists of one day and turno (SQL expressions):
    ok count and the "problema" items with their note and attention."""
    return f"""
    select c.id, c.tipo, c.ambiente_id, am.codigo, au.nombre_completo as autor,
           count(*) filter (where q.ok) as ok,
           coalesce(json_agg(json_build_object('texto', q.texto, 'nota', q.nota,
                                               'atencion_id', q.atencion_id)
                             order by q.id) filter (where not q.ok), '[]'::json)
             as problemas
      from horarios.lab_checklists c
      join horarios.lab_checklist_respuestas q on q.checklist_id = c.id
      left join horarios.ambientes am on am.id = c.ambiente_id
      left join horarios.perfiles au on au.id = c.autor_id
     where c.fecha = {fecha} and c.turno = {turno} and c.estado = 'confirmado'
     group by c.id, am.codigo, au.nombre_completo
    """


_RESUMEN = text(
    f"""
    select * from ({resumen_checklists("cast(:fecha as date)", ":turno")}) x
     order by x.codigo, x.tipo
    """
)


def _422(mensaje: str) -> HTTPException:
    return HTTPException(422, error_detail(mensaje, "P0001"))


@router.get("/lab-checklists")
def resumen_del_turno(
    db: AsignacionDb, turno: TurnoCodigo, fecha: date | None = None
) -> list[dict]:
    """Checklist summaries of one turno of a La Paz day (today by default)."""
    require(db, Permission.VER)
    dia = (
        fecha
        or db.execute(
            text("select (now() at time zone 'America/La_Paz')::date")
        ).scalar_one()
    )
    return [dict(r) for r in rows(db, _RESUMEN, {"fecha": dia, "turno": turno})]


@router.get("/lab-checklists/{checklist_id}")
def ver_checklist(checklist_id: int, db: AsignacionDb) -> dict[str, object]:
    require(db, Permission.VER)
    return _checklist(db, checklist_id)


@router.post("/lab-checklists", status_code=201)
def crear_checklist(body: ChecklistIn, db: AsignacionDb) -> dict[str, object]:
    """Store the answers of an open/close ticket (one checklist per lote)."""
    require(db, Permission.OPERAR)
    ticket = db.execute(
        text("select tipo, lote from horarios.atenciones where id = :id"),
        {"id": body.atencion_id},
    ).one_or_none()
    if ticket is None:
        raise not_found()
    if ticket.tipo not in ("apertura_lab", "cierre_lab"):
        raise _422("Solo los tickets de abrir o cerrar laboratorio llevan checklist.")
    tipo = "apertura" if ticket.tipo == "apertura_lab" else "cierre"
    activos = {
        r.id: r.texto
        for r in db.execute(
            text(
                "select id, texto from horarios.checklist_items"
                " where tipo = :tipo and activo"
            ),
            {"tipo": tipo},
        )
    }
    respondidos = [r.item_id for r in body.respuestas]
    if len(set(respondidos)) != len(respondidos):
        raise _422("Cada punto del checklist se responde una sola vez.")
    if set(respondidos) != set(activos):
        raise _422(
            "Responde todos los puntos del checklist de "
            f"{_NOMBRE_TIPO[tipo].lower()} (y solo esos)."
        )
    with writing(db):
        checklist_id = insert_returning_id(
            db, "lab_checklists", {"atencion_id": body.atencion_id}
        )
        for r in body.respuestas:
            db.execute(
                text(
                    "insert into horarios.lab_checklist_respuestas"
                    " (checklist_id, item_id, texto, ok, nota)"
                    " values (:c, :i, :t, :ok, :nota)"
                ),
                {
                    "c": checklist_id,
                    "i": r.item_id,
                    "t": activos[r.item_id],
                    "ok": r.ok,
                    "nota": r.nota,
                },
            )
    return _checklist(db, checklist_id)


_RESPUESTA = text(
    """
    select r.id, r.ok, c.estado
      from horarios.lab_checklist_respuestas r
      join horarios.lab_checklists c on c.id = r.checklist_id
      left join horarios.ambientes am on am.id = c.ambiente_id
     where r.id = :rid and r.checklist_id = :cid
     for update of r
    """
)


@router.post(
    "/lab-checklists/{checklist_id}/respuestas/{respuesta_id}/atencion",
    status_code=201,
)
def problema_a_atencion(
    checklist_id: int, respuesta_id: int, db: AsignacionDb
) -> dict[str, Any]:
    """Turn a "problema" answer into a pending lab attention (one tap).

    Tipo `preventivo` (lab maintenance, no PC needed), prioridad Alta, the
    checklist's lab and turno; the description carries the item and its note.
    Only for confirmed checklists: a draft's problems become tickets on confirm.
    """
    require(db, Permission.OPERAR)
    with writing(db):
        r = db.execute(_RESPUESTA, {"rid": respuesta_id, "cid": checklist_id}).first()
        if r is None:
            raise not_found()
        if r.estado != "confirmado":
            raise _422("Confirma el checklist antes de reportar sus problemas.")
        if r.ok:
            raise _422("Ese punto quedó bien: no hay problema que reportar.")
        pendiente = borradores.problema(db, checklist_id, respuesta_id)
        atencion_id = (
            None
            if pendiente is None
            else borradores.atencion_de_problema(db, checklist_id, pendiente)
        )
        if atencion_id is None:
            raise HTTPException(
                409, error_detail("Ese problema ya tiene su atención.", "23505")
            )
    creada = rows(
        db,
        text(
            "select id, ambiente_id, tipo, descripcion, estado, prioridad, turno"
            " from horarios.atenciones where id = :id"
        ),
        {"id": atencion_id},
    )
    return dict(creada[0])

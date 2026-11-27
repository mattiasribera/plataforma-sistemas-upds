"""In-app alerts of the requester (auxiliares A4, migration 0040).

The avisos are written by DB triggers (urgent attention, baja request, cierre
waiting for validation); here each user only lists, counts and
marks as read their OWN avisos (destinatario = fn_usuario_actual()), with
fn_puede_ver. The Angular bell polls `/avisos/conteo`; no Web Push and no `/ws`.

Expiry warnings (vencimientos, 0043) have no trigger: an item enters a window
by the passing of time. Listing or counting first runs
fn_avisar_vencimientos(), which inserts the reader's pending warnings once
(no scheduler; it is a no-op without the vencimientos module).

Labs without opening (0055) work the same way: every read also runs
fn_avisar_labs_sin_apertura(), which warns the encargados and the perfiles on
shift (not only the reader) once per lab, day and turno when a class started
15 minutes ago and nobody registered the apertura_lab. It exits at once while
no lab has `alerta_sin_apertura` on.

Overdue maintenance plans (0057) too: fn_avisar_mantenimiento_vencido() warns
once per plan and due date (lab plans: encargados + Jefes; asset plans: Jefes +
the plan's creator) and exits at once while no plan is active.
"""

from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.asignacion import AsignacionDb
from app.services.asignacion.sql import Permission, not_found, require, rows, writing

router = APIRouter()

_MIOS = "destinatario_id = horarios.fn_usuario_actual()"
_AVISAR_VENCIMIENTOS = text("select horarios.fn_avisar_vencimientos()")
_AVISAR_LABS_SIN_APERTURA = text("select horarios.fn_avisar_labs_sin_apertura()")
_AVISAR_MANTENIMIENTO = text("select horarios.fn_avisar_mantenimiento_vencido()")


def _avisar_vencimientos(db: Session) -> None:
    """Insert the pending read-time warnings (idempotent): the reader's expiry
    warnings, the labs without opening (for the encargados and whoever is on shift)
    and the overdue maintenance plans."""
    with writing(db):
        db.execute(_AVISAR_VENCIMIENTOS)
        _ = db.execute(_AVISAR_LABS_SIN_APERTURA)
        _ = db.execute(_AVISAR_MANTENIMIENTO)


@router.get("/avisos")
def listar_avisos(
    db: AsignacionDb,
    solo_no_leidos: bool = False,
    limite: Annotated[int, Query(ge=1, le=100)] = 30,
) -> list[dict]:
    """The requester's avisos, newest first."""
    require(db, Permission.VER)
    _avisar_vencimientos(db)
    sql = text(
        f"""
        select id, tipo, titulo, enlace, leido, creado_en from horarios.avisos
         where {_MIOS} and (not :solo or not leido)
         order by creado_en desc, id desc
         limit :limite
        """
    )
    return [dict(r) for r in rows(db, sql, {"solo": solo_no_leidos, "limite": limite})]


@router.get("/avisos/conteo")
def contar_avisos(db: AsignacionDb) -> dict[str, int]:
    """Unread count for the bell (cheap: indexed by recipient and leido)."""
    require(db, Permission.VER)
    _avisar_vencimientos(db)
    sql = text(f"select count(*) from horarios.avisos where {_MIOS} and not leido")
    return {"no_leidos": int(db.execute(sql).scalar_one())}


@router.post("/avisos/{aviso_id}/leido")
def marcar_leido(aviso_id: int, db: AsignacionDb) -> dict:
    """Mark one of the requester's avisos as read (404 for anyone else's)."""
    require(db, Permission.VER)
    sql = text(
        f"""
        update horarios.avisos set leido = true where id = :id and {_MIOS}
        returning id, tipo, titulo, enlace, leido, creado_en
        """
    )
    with writing(db):
        fila = db.execute(sql, {"id": aviso_id}).mappings().one_or_none()
        if fila is None:
            raise not_found()
        aviso = dict(fila)
    return aviso


@router.post("/avisos/leer-todos")
def leer_todos(db: AsignacionDb) -> dict[str, int]:
    require(db, Permission.VER)
    sql = text(f"update horarios.avisos set leido = true where {_MIOS} and not leido")
    with writing(db):
        marcados = db.execute(sql).rowcount
    return {"marcados": marcados}

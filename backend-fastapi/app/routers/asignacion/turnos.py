"""Auxiliar shifts: programmed shifts, shift hours, work shifts.

The Saturday planner (rotacion_sabados) lives in `sabados.py`.

Permissions follow the old RLS policies (99_rls_reference.sql):
- read: fn_puede_ver (every role but invitado). That includes `perfiles`; the
  extra `perfiles_propio` rule (own row) is served by GET /me;
- turnos_programados (gestion = all writes) and horarios_turno (update only):
  fn_puede_gestionar_auxiliares (admin/encargado);
- fn_asignar_turno (perfiles.turno_habitual/sabado_rotativo): the same, checked
  here first so it answers 403 instead of the function's own exception;
- turnos_trabajo create/update: fn_puede_operar (admin/encargado/auxiliar).
Orderings and embeds match the PostgREST queries the Angular app used.
"""

from datetime import date, time
from typing import Annotated, Literal, cast
from uuid import UUID

from fastapi import APIRouter, Query, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion_turnos import (
    AbrirTurnoIn,
    AsignarTurnoIn,
    CerrarTurnoIn,
    HorarioTurnoIn,
    TurnosProgramadosIn,
)
from app.services import suplencias
from app.services.asignacion.sql import (
    Permission,
    delete_by_id,
    insert_returning_id,
    not_found,
    require,
    rows,
    writing,
)

router = APIRouter()

Rol = Literal["admin", "auxiliar", "decano", "encargado", "invitado", "tecnico"]


def nombre_de(alias: str) -> str:
    """`{nombre_completo}` embed of a perfil joined as `alias` (null when absent)."""
    return (
        f"case when {alias}.id is null then null"
        f" else json_build_object('nombre_completo', {alias}.nombre_completo) end"
    )


def _texto(value: str | None) -> str | None:
    return (value or "").strip() or None


# --- turnos programados ----------------------------------------------------------

_PROGRAMADOS = f"""
    select tp.*, {nombre_de("p")} as perfil
      from horarios.turnos_programados tp
      left join horarios.perfiles p on p.id = tp.perfil_id
"""


@router.get("/turnos-programados")
def listar_turnos_programados(db: AsignacionDb) -> list[dict]:
    require(db, Permission.VER)
    sql = text(f"{_PROGRAMADOS} order by tp.desde desc, tp.id desc")
    return [dict(r) for r in rows(db, sql)]


@router.put("/turnos-programados")
def programar_turnos(body: TurnosProgramadosIn, db: AsignacionDb) -> dict:
    """Shifts of several auxiliares from one date (same perfil and date = changed)."""
    require(db, Permission.GESTIONAR_AUXILIARES)
    sql = text(
        """
        insert into horarios.turnos_programados (perfil_id, turno, desde)
        values (:perfil_id, :turno, :desde)
        on conflict (perfil_id, desde) do update set turno = excluded.turno
        """
    )
    with writing(db):
        for fila in body.filas:
            db.execute(
                sql,
                {"perfil_id": fila.perfil_id, "turno": fila.turno, "desde": body.desde},
            )
    return {"guardados": len(body.filas)}


@router.delete("/turnos-programados")
def eliminar_turnos_programados(
    db: AsignacionDb, id: Annotated[list[int], Query()]
) -> dict:
    """Delete several programmed shifts (a whole assignment of one `desde`)."""
    require(db, Permission.GESTIONAR_AUXILIARES)
    sql = text(
        "delete from horarios.turnos_programados"
        " where id = any(cast(:ids as bigint[])) returning 1"
    )
    with writing(db):
        eliminados = len(db.execute(sql, {"ids": id}).all())
    return {"eliminados": eliminados}


@router.delete("/turnos-programados/{turno_id}", status_code=204)
def eliminar_turno_programado(turno_id: int, db: AsignacionDb) -> Response:
    require(db, Permission.GESTIONAR_AUXILIARES)
    with writing(db):
        if not delete_by_id(db, "turnos_programados", turno_id):
            raise not_found()
    return Response(status_code=204)


@router.get("/turnos/vigente")
def turno_vigente(
    db: AsignacionDb, perfil_id: UUID | None = None, fecha: date | None = None
) -> dict:
    """fn_turno_vigente: latest programmed shift on or before `fecha` (La Paz today)."""
    require(db, Permission.VER)
    sql = text(
        """
        select p.perfil_id, p.fecha, horarios.fn_turno_vigente(p.perfil_id, p.fecha) as turno
          from (select coalesce(cast(:perfil as uuid), horarios.fn_usuario_actual()) as perfil_id,
                       coalesce(cast(:fecha as date),
                                (now() at time zone 'America/La_Paz')::date) as fecha) p
        """
    )
    return dict(rows(db, sql, {"perfil": perfil_id, "fecha": fecha})[0])


@router.get("/turnos/del-dia")
def turno_del_dia(
    db: AsignacionDb, perfil_id: UUID | None = None, fecha: date | None = None
) -> dict:
    """Turnos of the person on a date (fn_turnos_del_dia: own turno, Saturday plan
    included, unless an approved suplencia covers it, plus the ones they cover)
    and `turno`, the active one with its hours: today by the suplencias rule
    (open work session, now, next, last), another date the first one."""
    require(db, Permission.VER)
    sql = text(
        """
        select p.perfil_id, p.fecha,
               extract(isodow from p.fecha) = 6
               and exists (select 1 from horarios.rotacion_sabados r
                            where r.fecha = p.fecha) as sabado,
               p.fecha = l.t::date as es_hoy, l.t::time as ahora
          from (select coalesce(cast(:perfil as uuid), horarios.fn_usuario_actual()) as perfil_id,
                       coalesce(cast(:fecha as date),
                                (now() at time zone 'America/La_Paz')::date) as fecha) p,
               (select now() at time zone 'America/La_Paz' as t) l
        """
    )
    base = cast(
        dict[str, object], dict(rows(db, sql, {"perfil": perfil_id, "fecha": fecha})[0])
    )
    es_hoy = bool(base.pop("es_hoy"))
    ahora = cast(time, base.pop("ahora"))
    turnos = suplencias.turnos_de(db, base["perfil_id"], base["fecha"])
    activo = (
        suplencias.activo_ahora(db, turnos, ahora)
        if es_hoy
        else (turnos[0].turno if turnos else None)
    )
    elegido = next((t for t in turnos if t.turno == activo), None)
    return {
        **base,
        "turno": activo,
        "hora_inicio": elegido.hora_inicio if elegido else None,
        "hora_fin": elegido.hora_fin if elegido else None,
        "turnos": [suplencias.como_json(t) for t in turnos],
    }


# --- horarios de turno -----------------------------------------------------------

_HORARIOS = text(
    "select turno, hora_inicio, hora_fin from horarios.horarios_turno order by hora_inicio"
)


@router.get("/horarios-turno")
def listar_horarios_turno(db: AsignacionDb) -> list[dict]:
    require(db, Permission.VER)
    return [dict(r) for r in rows(db, _HORARIOS)]


@router.put("/horarios-turno")
def guardar_horarios_turno(body: list[HorarioTurnoIn], db: AsignacionDb) -> list[dict]:
    """Change the hours of existing shifts (the four shifts are fixed rows)."""
    require(db, Permission.GESTIONAR_AUXILIARES)
    sql = text(
        "update horarios.horarios_turno set hora_inicio = :hora_inicio,"
        " hora_fin = :hora_fin where turno = :turno"
    )
    with writing(db):
        for h in body:
            db.execute(sql, h.model_dump())
    return [dict(r) for r in rows(db, _HORARIOS)]


# --- perfiles de operación y turno habitual -------------------------------------


@router.get("/auxiliares")
def listar_auxiliares(
    db: AsignacionDb,
    rol: Annotated[list[Rol], Query()] = [],  # noqa: B006 (FastAPI query default)
    activo: bool | None = None,
) -> list[dict]:
    """Perfiles for the operation pages, optionally by rol (repeatable) and activo."""
    require(db, Permission.VER)
    sql = text(
        """
        select id, nombre_completo, correo, rol, activo, turno_habitual,
               sabado_rotativo, creado_en, actualizado_en
          from horarios.perfiles
         where (cardinality(cast(:roles as text[])) = 0 or rol = any(cast(:roles as text[])))
           and (cast(:activo as boolean) is null or activo = cast(:activo as boolean))
         order by nombre_completo
        """
    )
    return [dict(r) for r in rows(db, sql, {"roles": list(rol), "activo": activo})]


@router.put("/auxiliares/{perfil_id}/turno", status_code=204)
def asignar_turno(perfil_id: UUID, body: AsignarTurnoIn, db: AsignacionDb) -> Response:
    """fn_asignar_turno: usual shift and Saturday rotation of a perfil."""
    require(db, Permission.GESTIONAR_AUXILIARES)
    existe = text("select 1 from horarios.perfiles where id = :id")
    if db.execute(existe, {"id": perfil_id}).first() is None:
        raise not_found()
    sql = text(
        "select horarios.fn_asignar_turno(cast(:perfil as uuid), cast(:turno as text),"
        " cast(:sabado as boolean))"
    )
    with writing(db):
        db.execute(
            sql, {"perfil": perfil_id, "turno": body.turno, "sabado": body.sabado}
        )
    return Response(status_code=204)


# --- turnos de trabajo (apertura y cierre) ---------------------------------------

_TRABAJO = f"""
    select t.*, {nombre_de("pa")} as apertura, {nombre_de("pc")} as cierre
      from horarios.turnos_trabajo t
      left join horarios.perfiles pa on pa.id = t.auxiliar_apertura_id
      left join horarios.perfiles pc on pc.id = t.auxiliar_cierre_id
"""


def _trabajo(db: Session, turno_id: int) -> dict:
    found = rows(db, text(f"{_TRABAJO} where t.id = :id"), {"id": turno_id})
    if not found:
        raise not_found()
    return dict(found[0])


@router.get("/turnos-trabajo/estado")
def estado_turno_trabajo(db: AsignacionDb) -> dict:
    """The open work shift (at most one) and the last closed one (shift handover)."""
    require(db, Permission.VER)
    abierto = rows(db, text(f"{_TRABAJO} where t.estado = 'abierto' limit 1"))
    cerrado = rows(
        db,
        text(
            f"{_TRABAJO} where t.estado = 'cerrado'"
            " order by t.cerrado_en desc nulls last limit 1"
        ),
    )
    return {
        "abierto": dict(abierto[0]) if abierto else None,
        "ultimo_cerrado": dict(cerrado[0]) if cerrado else None,
    }


@router.post("/turnos-trabajo", status_code=201)
def abrir_turno_trabajo(body: AbrirTurnoIn, db: AsignacionDb) -> dict:
    """Open a work shift (a second open one fails on the unique index -> 409)."""
    require(db, Permission.OPERAR)
    values = {
        "turno": body.turno,
        "es_sabado_rotativo": body.es_sabado_rotativo,
        "notas_apertura": _texto(body.notas),
    }
    with writing(db):
        new_id = insert_returning_id(db, "turnos_trabajo", values)
    return _trabajo(db, new_id)


@router.post("/turnos-trabajo/{turno_id}/cierre")
def cerrar_turno_trabajo(turno_id: int, body: CerrarTurnoIn, db: AsignacionDb) -> dict:
    """Close a work shift leaving the handover note; the closer is the requester."""
    require(db, Permission.OPERAR)
    sql = text(
        """
        update horarios.turnos_trabajo
           set estado = 'cerrado', cerrado_en = now(),
               auxiliar_cierre_id = horarios.fn_usuario_actual(), notas_cierre = :notas
         where id = :id
        returning 1
        """
    )
    with writing(db):
        if (
            db.execute(sql, {"id": turno_id, "notas": _texto(body.notas)}).first()
            is None
        ):
            raise not_found()
    return _trabajo(db, turno_id)

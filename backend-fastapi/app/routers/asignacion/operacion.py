"""Auxiliar operation: tickets (atenciones), repair forms, PC states and baja requests.

Old RLS policies (99_rls_reference.sql), reproduced with the same SQL helpers:
- read atenciones, fallas_pc, solicitudes_baja, ambiente_pcs: fn_puede_ver;
- atenciones insert (WITH CHECK), update (USING and WITH CHECK) and delete
  (USING): fn_puede_operar — a role-only predicate, so one check per request
  covers both USING and WITH CHECK. On top of that a plain auxiliar (no team
  management) only lists, edits, escalates and deletes the tickets he registered
  or collaborated on, and never registers or rewrites one in someone else's name
  (`auxiliar_id`); encargado, admin and tecnico are not limited;
- fallas_pc write (ALL, USING and WITH CHECK): fn_puede_gestionar_auxiliares;
- solicitudes_baja insert: fn_puede_operar() and estado = 'pendiente' (the input
  schema only accepts 'pendiente' and the row is written with it explicitly);
  resolve (update) and delete: fn_puede_gestionar_auxiliares.
PC states are never updated here: only rpc_cambiar_estado_pcs and
rpc_registrar_reparaciones set `app.cambio_estado_pc` (trigger
fn_trg_pc_estado_controlado). The RPCs validate the role themselves too; the API
checks it first so a missing permission is a 403, not a 422.
"""

import json
from datetime import date, datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.security import CurrentUser
from app.db.asignacion import AsignacionDb
from app.routers.asignacion.turnos import nombre_de
from app.schemas.asignacion_operacion import (
    AtencionesUpdate,
    AtencionIn,
    CambioEstadoPcs,
    FallaIn,
    FallaUpdate,
    GenerarPcs,
    ReparacionesIn,
    ResolverBaja,
    SolicitudBajaIn,
)
from app.services.asignacion import software_tickets
from app.services.asignacion.sql import (
    Permission,
    error_detail,
    insert_returning_id,
    not_found,
    require,
    rows,
    update_by_id,
    writing,
)
from app.services.permisos import require_nivel
from app.services.puente_lab_soporte import EscalarIn, escalar

router = APIRouter()

# Tickets among :ids that the session may not delete (not its own, unless it
# manages the team), same rule as novedades
_AJENAS = text(
    """
    select not horarios.fn_puede_gestionar_auxiliares() and exists (
        select 1 from horarios.atenciones a
         where a.id = any(:ids)
           and a.auxiliar_id is distinct from horarios.fn_usuario_actual())
    """
)
# A plain auxiliar (no team management) only sees the tickets he registered or
# collaborated on: returns his perfil id, else null (sees everything)
_SOLO_PROPIOS = text(
    """
    select horarios.fn_usuario_actual()
     where horarios.fn_rol_actual() = 'auxiliar'
       and not horarios.fn_puede_gestionar_auxiliares()
    """
)
_PARTICIPA = (
    "(a.auxiliar_id = cast(:p as uuid) or cast(:p as uuid) = any(a.colaboradores))"
)


def _solo_propios(db: Session) -> str | None:
    yo = db.execute(_SOLO_PROPIOS).scalar()
    return str(yo) if yo else None


# Tickets among :ids the plain auxiliar :p does not take part in, or whose author
# would change (:cambia_autor: the request writes auxiliar_id = :autor)
_AJENAS_PARA_EDITAR = text(
    f"""
    select exists (
        select 1 from horarios.atenciones a
         where a.id = any(:ids)
           and (not {_PARTICIPA}
                or (:cambia_autor
                    and a.auxiliar_id is distinct from cast(:autor as uuid))))
    """
)


def _prohibido(mensaje: str) -> HTTPException:
    return HTTPException(403, error_detail(mensaje, "42501"))


def exigir_participacion(
    db: Session, ids: list[int], cambios: AtencionIn | None = None
) -> None:
    """A plain auxiliar writes only the tickets he sees (registered or
    collaborated on) and never changes who registered them; 403 otherwise.
    Encargado, Jefe and Tecnico are not limited. Unknown ids pass (404 later)."""
    yo = _solo_propios(db)
    if not yo:
        return
    cambia_autor = cambios is not None and "auxiliar_id" in cambios.model_fields_set
    autor = cambios.auxiliar_id if cambios is not None and cambia_autor else None
    params = {
        "ids": ids,
        "p": yo,
        "cambia_autor": cambia_autor,
        "autor": str(autor) if autor else None,
    }
    if db.execute(_AJENAS_PARA_EDITAR, params).scalar():
        raise _prohibido("Solo puedes modificar tus propios tickets.")


def exigir_autoria_propia(db: Session, filas: list[AtencionIn]) -> None:
    """A plain auxiliar registers tickets in his own name only (403 otherwise)."""
    yo = _solo_propios(db)
    if yo and any(
        f.auxiliar_id is not None and str(f.auxiliar_id) != yo for f in filas
    ):
        raise _prohibido("Solo puedes registrar tickets a tu nombre.")


# Ticket with its ambiente{codigo}, pc{etiqueta}, docente{nombres, apellidos}
# and autor{nombre_completo} embeds (same as the old PostgREST select), plus the
# Soporte ticket it was escalated to (soporte_id, soporte_estado; unique link).
_ATENCION = f"""
    select a.*,
           case when am.id is null then null
                else json_build_object('codigo', am.codigo) end as ambiente,
           case when pc.id is null then null
                else json_build_object('etiqueta', pc.etiqueta) end as pc,
           case when d.id is null then null
                else json_build_object('nombres', d.nombres,
                                       'apellidos', d.apellidos) end as docente,
           {nombre_de("au")} as autor,
           so."Id" as soporte_id, so."Estado" as soporte_estado
      from horarios.atenciones a
      left join horarios.ambientes am on am.id = a.ambiente_id
      left join horarios.ambiente_pcs pc on pc.id = a.pc_id
      left join horarios.docentes d on d.id = a.docente_id
      left join horarios.perfiles au on au.id = a.auxiliar_id
      left join public."Atenciones" so on so."AtencionLabId" = a.id
"""
# Casts for the atenciones columns that are not plain text/int/bool.
_CASTS = {
    "lote": "uuid",
    "auxiliar_id": "uuid",
    "resuelto_por": "uuid",
    "colaboradores": "uuid[]",
    "fallas": "bigint[]",
    "detalles": "jsonb",
    "resuelto_en": "timestamptz",
}
_SOLICITUD = f"""
    select s.*,
           case when pc.id is null then null
                else json_build_object(
                       'etiqueta', pc.etiqueta,
                       'ambiente', case when am.id is null then null
                                        else json_build_object('codigo', am.codigo)
                                   end) end as pc,
           {nombre_de("au")} as autor
      from horarios.solicitudes_baja s
      left join horarios.ambiente_pcs pc on pc.id = s.pc_id
      left join horarios.ambientes am on am.id = pc.ambiente_id
      left join horarios.perfiles au on au.id = s.solicitado_por
"""


def _bind(cambios: AtencionIn) -> dict[str, Any]:
    """Columns the client sent, as DB-bindable values (UUIDs as text, JSON dumped)."""
    values: dict[str, Any] = {}
    for column, value in cambios.model_dump(exclude_unset=True).items():
        if isinstance(value, UUID):
            value = str(value)
        elif column == "colaboradores" and value is not None:
            value = [str(v) for v in value]
        elif column == "detalles" and value is not None:
            value = json.dumps(value)
        values[column] = value
    return values


_GUIA_EXISTE = text("select 1 from horarios.guias where id = :id")


def exigir_guia(db: Session, guia_id: object) -> None:
    """422 unless `guia_id` (when given) is an existing guide (B3)."""
    if guia_id is None:
        return
    if db.execute(_GUIA_EXISTE, {"id": guia_id}).first() is None:
        raise HTTPException(
            422, error_detail(f"La guía {guia_id} no existe.", None)
        )


def _placeholder(column: str) -> str:
    cast = _CASTS.get(column)
    if column == "detalles":
        # `devoluciones` is written only by Soporte (puente_lab_soporte.devolver)
        return "(cast(:detalles as jsonb) - 'devoluciones')"
    return f"cast(:{column} as {cast})" if cast else f":{column}"


def _asignacion(column: str) -> str:
    """`column = value` for an UPDATE; `detalles` keeps the stored devoluciones."""
    if column == "detalles":
        return (
            f"detalles = {_placeholder(column)} || case when detalles ? 'devoluciones'"
            " then jsonb_build_object('devoluciones', detalles -> 'devoluciones')"
            " else '{}'::jsonb end"
        )
    return f"{column} = {_placeholder(column)}"


def _atencion(db: Session, atencion_id: int) -> dict:
    found = rows(db, text(f"{_ATENCION} where a.id = :id"), {"id": atencion_id})
    if not found:
        raise not_found()
    return dict(found[0])


# --- atenciones ------------------------------------------------------------------


@router.get("/atenciones")
def listar_atenciones(
    db: AsignacionDb,
    desde: date | None = None,
    hasta: date | None = None,
    estado: str | None = None,
    ambiente_id: int | None = None,
    participante: UUID | None = None,
    turno: str | None = None,
    medio_solicitud: str | None = None,
) -> list[dict]:
    """Tickets, newest first. `desde`/`hasta` are whole days in America/La_Paz;
    `participante` = author or collaborator; `turno` M/MD/T/N and
    `medio_solicitud` filter by those columns. A plain auxiliar only gets his own."""
    require(db, Permission.VER)
    if yo := _solo_propios(db):
        participante = UUID(yo)
    where, params = [], {}
    if desde:
        where.append(
            "a.creado_en >= cast(:desde as date)::timestamp at time zone 'America/La_Paz'"
        )
        params["desde"] = desde
    if hasta:
        where.append(
            "a.creado_en < (cast(:hasta as date) + 1)::timestamp"
            " at time zone 'America/La_Paz'"
        )
        params["hasta"] = hasta
    if estado:
        where.append("a.estado = :estado")
        params["estado"] = estado
    if ambiente_id:
        where.append("a.ambiente_id = :ambiente_id")
        params["ambiente_id"] = ambiente_id
    if turno:
        where.append("a.turno = :turno")
        params["turno"] = turno
    if medio_solicitud:
        where.append("a.medio_solicitud = :medio")
        params["medio"] = medio_solicitud
    if participante:
        where.append(_PARTICIPA)
        params["p"] = str(participante)
    sql = _ATENCION + (f" where {' and '.join(where)}" if where else "")
    sql += " order by a.creado_en desc, a.id desc"
    return [dict(r) for r in rows(db, text(sql), params)]


@router.get("/atenciones/arrastradas")
def atenciones_arrastradas(db: AsignacionDb) -> list[dict]:
    """Unresolved tickets carried over between shifts (pase de turno); a plain
    auxiliar only gets his own."""
    require(db, Permission.VER)
    yo = _solo_propios(db)
    sql = text(
        f"{_ATENCION} where a.estado in ('pendiente', 'en_proceso')"
        + (f" and {_PARTICIPA}" if yo else "")
        + " order by a.prioridad, a.creado_en, a.id"
    )
    return [dict(r) for r in rows(db, sql, {"p": yo} if yo else {})]


@router.post("/atenciones", status_code=201)
def crear_atenciones(body: list[AtencionIn], db: AsignacionDb) -> list[dict]:
    """Create several tickets at once; returns their id and PC."""
    require_nivel(db, "atenciones_labs", "editar")
    exigir_autoria_propia(db, body)
    for fila in body:
        exigir_guia(db, fila.guia_id)
        # Catalogue programs (B4); the DB default tipo is 'docente'
        software_tickets.validar(db, fila.tipo or "docente", fila.detalles)
    creados = []
    with writing(db):
        for fila in body:
            values = _bind(fila)
            if values:
                columns = ", ".join(values)
                params = ", ".join(_placeholder(c) for c in values)
                sql = (
                    f"insert into horarios.atenciones ({columns}) values ({params})"
                    " returning id, pc_id"
                )
            else:
                sql = (
                    "insert into horarios.atenciones default values returning id, pc_id"
                )
            creados.append(dict(db.execute(text(sql), values).mappings().one()))
    return creados


@router.patch("/atenciones")
def actualizar_atenciones(body: AtencionesUpdate, db: AsignacionDb) -> dict:
    """Apply the same changes to several tickets."""
    require_nivel(db, "atenciones_labs", "editar")
    exigir_participacion(db, body.ids, body.cambios)
    exigir_guia(db, body.cambios.guia_id)
    software_tickets.validar_actualizacion(
        db, body.ids, body.cambios.tipo, body.cambios.detalles
    )
    values = _bind(body.cambios)
    if not values:
        return {"actualizadas": 0}
    assignments = ", ".join(_asignacion(c) for c in values)
    sql = text(
        f"update horarios.atenciones set {assignments} where id = any(:_ids)"
        " returning id"
    )
    with writing(db):
        n = len(db.execute(sql, {**values, "_ids": body.ids}).all())
    return {"actualizadas": n}


@router.patch("/atenciones/{atencion_id}")
def actualizar_atencion(atencion_id: int, body: AtencionIn, db: AsignacionDb) -> dict:
    require_nivel(db, "atenciones_labs", "editar")
    exigir_participacion(db, [atencion_id], body)
    exigir_guia(db, body.guia_id)
    software_tickets.validar_actualizacion(db, [atencion_id], body.tipo, body.detalles)
    values = _bind(body)
    with writing(db):
        if values:
            assignments = ", ".join(_asignacion(c) for c in values)
            sql = text(
                f"update horarios.atenciones set {assignments} where id = :_id"
                " returning id"
            )
            found = db.execute(sql, {**values, "_id": atencion_id}).first()
            if found is None:
                raise not_found()
    return _atencion(db, atencion_id)


@router.post("/atenciones/{atencion_id}/escalar", status_code=201)
def escalar_atencion(
    atencion_id: int, body: EscalarIn, db: AsignacionDb, user: CurrentUser
) -> dict[str, object]:
    """Escalate a lab ticket to Soporte: a pending Soporte ticket (optionally
    assigned to a técnico, who gets an aviso); the lab ticket goes en_proceso and
    can then only be closed from Soporte (trigger fn_trg_atencion_escalada)."""
    require_nivel(db, "atenciones_labs", "editar")
    exigir_participacion(db, [atencion_id])
    with writing(db):
        soporte_id = escalar(db, user, atencion_id, body)
    return {"atencion": _atencion(db, atencion_id), "soporte_id": soporte_id}


@router.delete("/atenciones", status_code=204)
def eliminar_atenciones(
    db: AsignacionDb, id: Annotated[list[int], Query(min_length=1)]
) -> Response:
    """Only the author deletes his tickets; encargado/admin delete any (403 if one
    of the ids belongs to someone else)."""
    require_nivel(db, "atenciones_labs", "editar")
    if db.execute(_AJENAS, {"ids": id}).scalar():
        raise HTTPException(
            403, error_detail("Solo puedes eliminar tus propios tickets.", "42501")
        )
    with writing(db):
        db.execute(
            text("delete from horarios.atenciones where id = any(:ids)"), {"ids": id}
        )
    return Response(status_code=204)


# --- estado de PCs ---------------------------------------------------------------


@router.post("/ambiente-pcs/estado")
def cambiar_estado_pcs(body: CambioEstadoPcs, db: AsignacionDb) -> dict:
    """rpc_cambiar_estado_pcs: the only way to change PC states (leaves a ticket)."""
    require(db, Permission.OPERAR)
    sql = text(
        "select horarios.rpc_cambiar_estado_pcs("
        "cast(:ids as bigint[]), :estado, :detalle, :ticket)"
    )
    with writing(db):
        n = db.execute(
            sql,
            {
                "ids": body.ids,
                "estado": body.estado,
                "detalle": body.detalle,
                "ticket": body.ticket,
            },
        ).scalar_one()
    return {"cambiadas": n}


@router.get("/ambiente-pcs/mis-bajas")
def mis_bajas(db: AsignacionDb, desde: datetime) -> list[dict]:
    """PCs the requester put de baja since `desde` (ISO timestamp), oldest first."""
    require(db, Permission.VER)
    sql = text(
        """
        select p.etiqueta, p.motivo_baja, p.estado_detalle, p.estado_en,
               case when am.id is null then null
                    else json_build_object('codigo', am.codigo) end as ambiente
          from horarios.ambiente_pcs p
          left join horarios.ambientes am on am.id = p.ambiente_id
         where p.estado = 'baja' and p.estado_por = horarios.fn_usuario_actual()
           and p.estado_en >= :desde
         order by p.estado_en
        """
    )
    return [dict(r) for r in rows(db, sql, {"desde": desde})]


@router.post("/ambientes/{ambiente_id}/pcs/generar")
def generar_pcs(ambiente_id: int, body: GenerarPcs, db: AsignacionDb) -> dict:
    """fn_generar_pcs: the teacher PC plus `cantidad` numbered student PCs."""
    require(db, Permission.OPERAR)
    sql = text("select horarios.fn_generar_pcs(:a, :n)")
    with writing(db):
        n = db.execute(sql, {"a": ambiente_id, "n": body.cantidad}).scalar_one()
    return {"creadas": n}


# --- fallas y fichas de reparación -----------------------------------------------


@router.get("/fallas-pc")
def listar_fallas(db: AsignacionDb) -> list[dict]:
    require(db, Permission.VER)
    sql = text("select * from horarios.fallas_pc order by orden, nombre")
    return [dict(r) for r in rows(db, sql)]


def _falla(db: Session, falla_id: int) -> dict:
    sql = text("select * from horarios.fallas_pc where id = :id")
    found = rows(db, sql, {"id": falla_id})
    if not found:
        raise not_found()
    return dict(found[0])


@router.post("/fallas-pc", status_code=201)
def crear_falla(body: FallaIn, db: AsignacionDb) -> dict:
    require(db, Permission.GESTIONAR_AUXILIARES)
    values = body.model_dump()
    values["nombre"] = values["nombre"].strip()
    with writing(db):
        falla_id = insert_returning_id(db, "fallas_pc", values)
    return _falla(db, falla_id)


@router.patch("/fallas-pc/{falla_id}")
def actualizar_falla(falla_id: int, body: FallaUpdate, db: AsignacionDb) -> dict:
    require(db, Permission.GESTIONAR_AUXILIARES)
    with writing(db):
        if not update_by_id(
            db, "fallas_pc", falla_id, body.model_dump(exclude_unset=True)
        ):
            raise not_found()
    return _falla(db, falla_id)


@router.post("/reparaciones")
def registrar_reparaciones(body: ReparacionesIn, db: AsignacionDb) -> dict:
    """rpc_registrar_reparaciones: one correctivo ticket per PC plus its state."""
    require(db, Permission.OPERAR)
    sql = text(
        "select horarios.rpc_registrar_reparaciones("
        "cast(:fichas as jsonb), cast(:colaboradores as uuid[]), :prioridad)"
    )
    params = {
        "fichas": json.dumps([f.model_dump(mode="json") for f in body.fichas]),
        "colaboradores": [str(c) for c in body.colaboradores],
        "prioridad": body.prioridad,
    }
    with writing(db):
        n = db.execute(sql, params).scalar_one()
    return {"registradas": n}


# --- solicitudes de baja ---------------------------------------------------------


@router.get("/solicitudes-baja")
def listar_solicitudes_baja(db: AsignacionDb, estado: str = "pendiente") -> list[dict]:
    """Baja requests (pending by default), oldest first."""
    require(db, Permission.VER)
    sql = text(f"{_SOLICITUD} where s.estado = :estado order by s.solicitado_en, s.id")
    return [dict(r) for r in rows(db, sql, {"estado": estado})]


@router.post("/solicitudes-baja", status_code=201)
def crear_solicitudes_baja(body: list[SolicitudBajaIn], db: AsignacionDb) -> list[dict]:
    """Request the baja of PCs; always written as 'pendiente' (old WITH CHECK)."""
    require(db, Permission.OPERAR)
    sql = text(
        """
        insert into horarios.solicitudes_baja (pc_id, motivo, atencion_id, estado)
        values (:pc_id, :motivo, :atencion_id, 'pendiente')
        returning id
        """
    )
    with writing(db):
        ids = [
            db.execute(
                sql,
                {"pc_id": s.pc_id, "motivo": s.motivo, "atencion_id": s.atencion_id},
            ).scalar_one()
            for s in body
        ]
    return [{"id": i} for i in ids]


@router.post("/solicitudes-baja/{solicitud_id}/resolver")
def resolver_baja(solicitud_id: int, body: ResolverBaja, db: AsignacionDb) -> dict:
    """rpc_resolver_baja (admin/encargado): approve (PC de baja) or reject."""
    require(db, Permission.GESTIONAR_AUXILIARES)
    sql = text("select horarios.rpc_resolver_baja(:id, :aprobar, :respuesta)")
    with writing(db):
        db.execute(
            sql,
            {"id": solicitud_id, "aprobar": body.aprobar, "respuesta": body.respuesta},
        )
    return {"id": solicitud_id, "estado": "aprobada" if body.aprobar else "rechazada"}

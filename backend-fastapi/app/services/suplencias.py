"""Suplencias: a colleague covers an auxiliar's shift (feature suplencias).

The rules (titular has the turno, suplente active auxiliar/encargado, no
overlapping hours) live in the trigger of migration 0048; this module adds who
may do what, the Spanish messages of the API-only rules, and the turnos of the
day with the active one (used by Mi turno and /turnos/del-dia).
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, time
from typing import cast
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.schemas.asignacion.suplencias import EstadoSuplencia, ResolucionIn, SuplenciaIn
from app.services.asignacion.sql import (
    FORBIDDEN_MESSAGE,
    error_detail,
    not_found,
    rows,
    writing,
)
from app.services.permisos import puede_sesion, require_nivel

Fila = dict[str, object]


@dataclass(frozen=True)
class TurnoHoy:
    """One turno a person works on a date, with that date's hours."""

    turno: str
    hora_inicio: time | None
    hora_fin: time | None
    origen: str  # 'propio' | 'suplencia'
    titular: str | None  # name of the covered person when origen = 'suplencia'


def turno_activo(
    turnos: Sequence[TurnoHoy], ahora: time, abierto: str | None
) -> str | None:
    """The turno Mi turno shows first: (1) the one with an open work session,
    (2) the one whose hours contain now, (3) the next one today, (4) the last one."""
    if not turnos:
        return None
    if abierto is not None and any(t.turno == abierto for t in turnos):
        return abierto
    con_horas = [
        t for t in turnos if t.hora_inicio is not None and t.hora_fin is not None
    ]
    for t in con_horas:
        if cast(time, t.hora_inicio) <= ahora < cast(time, t.hora_fin):
            return t.turno
    siguientes = sorted(
        (t for t in con_horas if cast(time, t.hora_inicio) > ahora),
        key=lambda t: cast(time, t.hora_inicio),
    )
    if siguientes:
        return siguientes[0].turno
    return turnos[-1].turno


_TURNOS = text(
    """
    select x.turno, h.hora_inicio, h.hora_fin,
           case when s.id is null then 'propio' else 'suplencia' end as origen,
           t.nombre_completo as titular
      from horarios.fn_turnos_del_dia(cast(:perfil as uuid), cast(:fecha as date)) x(turno)
      left join lateral horarios.fn_horario_del_dia(x.turno, cast(:fecha as date)) h
        on true
      left join horarios.suplencias s
        on s.suplente_id = cast(:perfil as uuid) and s.fecha = cast(:fecha as date)
       and s.turno = x.turno and s.estado = 'aprobada'
      left join horarios.perfiles t on t.id = s.titular_id
     order by h.hora_inicio nulls last, x.turno
    """
)

_ABIERTO = text(
    "select turno from horarios.turnos_trabajo where estado = 'abierto' limit 1"
)


def turnos_de(db: Session, perfil_id: object, fecha: object) -> list[TurnoHoy]:
    return [
        TurnoHoy(
            turno=cast(str, r["turno"]),
            hora_inicio=cast(time | None, r["hora_inicio"]),
            hora_fin=cast(time | None, r["hora_fin"]),
            origen=cast(str, r["origen"]),
            titular=cast(str | None, r["titular"]),
        )
        for r in rows(db, _TURNOS, {"perfil": perfil_id, "fecha": fecha})
    ]


def activo_ahora(db: Session, turnos: Sequence[TurnoHoy], ahora: time) -> str | None:
    abierto = cast(str | None, db.execute(_ABIERTO).scalar())
    return turno_activo(turnos, ahora, abierto)


def hhmm(valor: time | None) -> str | None:
    return None if valor is None else valor.strftime("%H:%M")


def como_json(t: TurnoHoy) -> Fila:
    return {
        "turno": t.turno,
        "hora_inicio": hhmm(t.hora_inicio),
        "hora_fin": hhmm(t.hora_fin),
        "origen": t.origen,
        "titular": t.titular,
    }


# --- CRUD -------------------------------------------------------------------------------

_SELECT = """
    select s.id, s.fecha, s.turno, s.estado, s.motivo, s.nota_resolucion,
           s.ambiente_id, s.resuelta_en, s.creado_en, s.resuelta_por,
           json_build_object('id', ti.id, 'nombre_completo', ti.nombre_completo) as titular,
           json_build_object('id', su.id, 'nombre_completo', su.nombre_completo) as suplente,
           case when am.id is null then null
                else json_build_object('codigo', am.codigo) end as ambiente,
           sp.nombre_completo as solicitada_por,
           rp.nombre_completo as resuelta_por_nombre,
           to_char(h.hora_inicio, 'HH24:MI') as hora_inicio,
           to_char(h.hora_fin, 'HH24:MI') as hora_fin
      from horarios.suplencias s
      join horarios.perfiles ti on ti.id = s.titular_id
      join horarios.perfiles su on su.id = s.suplente_id
      left join horarios.ambientes am on am.id = s.ambiente_id
      left join horarios.perfiles sp on sp.id = s.solicitada_por
      left join horarios.perfiles rp on rp.id = s.resuelta_por
      left join lateral horarios.fn_horario_del_dia(s.turno, s.fecha) h on true
"""

_MIAS = """(s.titular_id = horarios.fn_usuario_actual()
            or s.suplente_id = horarios.fn_usuario_actual()
            or s.solicitada_por = horarios.fn_usuario_actual())"""

_HOY = text("select (now() at time zone 'America/La_Paz')::date")


def _prohibido() -> HTTPException:
    return HTTPException(403, error_detail(FORBIDDEN_MESSAGE, "42501"))


def _conflicto(mensaje: str) -> HTTPException:
    return HTTPException(409, error_detail(mensaje, "LS409"))


def _invalido(mensaje: str) -> HTTPException:
    return HTTPException(422, error_detail(mensaje, "23514"))


def gestiona(db: Session) -> bool:
    return puede_sesion(db, "equipo", "editar")


def listar(
    db: Session,
    estado: EstadoSuplencia | None,
    desde: date | None,
    todas: bool,
) -> list[Fila]:
    """Covers by date; everyone sees theirs, equipo editar sees all with `todas`."""
    require_nivel(db, "mi_turno", "ver")
    filtros = ["true"]
    if not (todas and gestiona(db)):
        filtros.append(_MIAS)
    if estado is not None:
        filtros.append("s.estado = :estado")
    if desde is not None:
        filtros.append("s.fecha >= :desde")
    sql = text(
        f"{_SELECT} where {' and '.join(filtros)}"
        + " order by s.fecha, h.hora_inicio nulls last, s.id limit 500"
    )
    return [dict(r) for r in rows(db, sql, {"estado": estado, "desde": desde})]


def obtener(db: Session, suplencia_id: int) -> Fila:
    found = rows(db, text(f"{_SELECT} where s.id = :id"), {"id": suplencia_id})
    if not found:
        raise not_found()
    return dict(found[0])


def crear(db: Session, body: SuplenciaIn) -> Fila:
    """A titular asks for themself (pendiente); equipo editar creates it approved."""
    directa = gestiona(db)
    if not directa:
        require_nivel(db, "mi_turno", "editar")
        yo = cast(
            UUID | None,
            db.execute(text("select horarios.fn_usuario_actual()")).scalar(),
        )
        if body.titular_id is not None and body.titular_id != yo:
            raise _prohibido()
    motivo = body.motivo.strip()
    if len(motivo) < 3:
        raise _invalido("Escribe el motivo de la suplencia.")
    hoy = cast(date, db.execute(_HOY).scalar_one())
    if body.fecha < hoy:
        raise _invalido("Esa fecha ya pasó.")
    sql = text(
        """
        insert into horarios.suplencias
               (fecha, turno, titular_id, suplente_id, ambiente_id, motivo, estado)
        values (:fecha, :turno,
                coalesce(cast(:titular as uuid), horarios.fn_usuario_actual()),
                cast(:suplente as uuid), :ambiente, :motivo, :estado)
        returning id
        """
    )
    with writing(db):
        nuevo = cast(
            int,
            db.execute(
                sql,
                {
                    "fecha": body.fecha,
                    "turno": body.turno,
                    "titular": body.titular_id,
                    "suplente": body.suplente_id,
                    "ambiente": body.ambiente_id,
                    "motivo": motivo,
                    "estado": "aprobada" if directa else "pendiente",
                },
            ).scalar_one(),
        )
    return obtener(db, nuevo)


def resolver(
    db: Session, suplencia_id: int, estado: EstadoSuplencia, body: ResolucionIn
) -> Fila:
    """Approve or reject a pending cover (equipo editar); 409 when not pending."""
    if not gestiona(db):
        raise _prohibido()
    sql = text(
        """
        update horarios.suplencias
           set estado = :estado, nota_resolucion = :nota,
               resuelta_por = horarios.fn_usuario_actual(), resuelta_en = now()
         where id = :id and estado = 'pendiente'
        returning id
        """
    )
    nota = (body.nota or "").strip() or None
    with writing(db):
        hecho = db.execute(
            sql, {"id": suplencia_id, "estado": estado, "nota": nota}
        ).first()
    if hecho is None:
        _ = obtener(db, suplencia_id)
        raise _conflicto("Esta suplencia ya fue resuelta.")
    return obtener(db, suplencia_id)


def cancelar(db: Session, suplencia_id: int) -> Fila:
    """The titular (or who asked) cancels a pending cover; equipo editar also an
    approved one."""
    actual = obtener(db, suplencia_id)
    if gestiona(db):
        permitidos = ("pendiente", "aprobada")
    else:
        require_nivel(db, "mi_turno", "editar")
        es_mia = cast(
            bool,
            db.execute(
                text(
                    f"select exists (select 1 from horarios.suplencias s where s.id = :id and {_MIAS})"
                ),
                {"id": suplencia_id},
            ).scalar_one(),
        )
        if not es_mia:
            raise _prohibido()
        permitidos = ("pendiente",)
    if actual["estado"] not in permitidos:
        raise _conflicto("Solo puedes cancelar una suplencia pendiente.")
    sql = text(
        """
        update horarios.suplencias
           set estado = 'cancelada', resuelta_por = horarios.fn_usuario_actual(),
               resuelta_en = now()
         where id = :id and estado = any(:permitidos)
        returning id
        """
    )
    with writing(db):
        hecho = db.execute(
            sql, {"id": suplencia_id, "permitidos": list(permitidos)}
        ).first()
    if hecho is None:
        raise _conflicto("Esta suplencia ya fue resuelta.")
    return obtener(db, suplencia_id)

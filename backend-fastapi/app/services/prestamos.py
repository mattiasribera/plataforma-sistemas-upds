"""Loans of small items during a shift (feature prestamos-turno).

Queries over horarios.prestamos (migration 0047). The rules live in the table
CHECKs; this module repeats the cross-field ones first so the requester gets a
Spanish message instead of a constraint name.
"""

from typing import cast

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.routers.asignacion.turnos import nombre_de
from app.schemas.asignacion.prestamos import PrestamoIn
from app.services.asignacion.sql import error_detail, not_found, rows, writing

_SELECT = f"""
    select p.id, p.ambiente_id, p.turno, p.entregado_por, p.docente_id,
           p.solicitante, p.item, p.detalle, p.estado, p.prestado_en,
           p.devuelto_en, p.recibido_por,
           json_build_object('codigo', am.codigo, 'nombre', am.nombre,
                             'color', am.color) as ambiente,
           case when d.id is null then null
                else json_build_object('id', d.id,
                                       'nombre', d.nombres || ' ' || d.apellidos)
           end as docente,
           {nombre_de("en")} as entrego,
           {nombre_de("re")} as recibio
      from horarios.prestamos p
      join horarios.ambientes am on am.id = p.ambiente_id
      left join horarios.docentes d on d.id = p.docente_id
      left join horarios.perfiles en on en.id = p.entregado_por
      left join horarios.perfiles re on re.id = p.recibido_por
"""

_INSERT = text(
    """
    insert into horarios.prestamos
           (ambiente_id, turno, docente_id, solicitante, item, detalle)
    values (:ambiente_id,
            coalesce(:turno,
                     (select t.turno from horarios.turnos_trabajo t
                       where t.estado = 'abierto' limit 1),
                     horarios.fn_turno_horario_de(now())),
            :docente_id, :solicitante, :item, :detalle)
    returning id
    """
)

_DEVOLVER = text(
    """
    update horarios.prestamos
       set estado = 'devuelto', devuelto_en = now(),
           recibido_por = horarios.fn_usuario_actual()
     where id = :id and estado = 'prestado'
    returning id
    """
)


def _texto(valor: str | None) -> str | None:
    return (valor or "").strip() or None


def _invalido(mensaje: str) -> HTTPException:
    return HTTPException(422, error_detail(mensaje, "23514"))


def listar(
    db: Session, abiertos: bool = False, ambiente_id: int | None = None
) -> list[dict[str, object]]:
    """Loans newest first; `abiertos` keeps the ones still lent."""
    filtros = ["true"]
    if abiertos:
        filtros.append("p.estado = 'prestado'")
    if ambiente_id is not None:
        filtros.append("p.ambiente_id = :ambiente_id")
    sql = text(
        f"{_SELECT} where {' and '.join(filtros)}"
        + " order by p.prestado_en desc, p.id desc limit 500"
    )
    return [dict(r) for r in rows(db, sql, {"ambiente_id": ambiente_id})]


def abiertos(db: Session) -> list[dict[str, object]]:
    """Every open loan of every lab, oldest first (what the next shift sees)."""
    sql = text(f"{_SELECT} where p.estado = 'prestado' order by p.prestado_en, p.id")
    return [dict(r) for r in rows(db, sql)]


def obtener(db: Session, prestamo_id: int) -> dict[str, object]:
    found = rows(db, text(f"{_SELECT} where p.id = :id"), {"id": prestamo_id})
    if not found:
        raise not_found()
    return dict(found[0])


def crear(db: Session, body: PrestamoIn) -> dict[str, object]:
    solicitante = _texto(body.solicitante)
    detalle = _texto(body.detalle)
    if body.docente_id is None and solicitante is None:
        raise _invalido("Indica el docente o el nombre de quien se lo lleva.")
    if body.item == "otro" and detalle is None:
        raise _invalido("Describe qué prestas cuando eliges «Otro».")
    with writing(db):
        nuevo = cast(
            int,
            db.execute(
                _INSERT,
                {
                    "ambiente_id": body.ambiente_id,
                    "turno": body.turno,
                    "docente_id": body.docente_id,
                    "solicitante": solicitante,
                    "item": body.item,
                    "detalle": detalle,
                },
            ).scalar_one(),
        )
    return obtener(db, nuevo)


def devolver(db: Session, prestamo_id: int) -> dict[str, object]:
    """Mark a loan returned, received by the requester; 409 when already returned."""
    with writing(db):
        hecho = db.execute(_DEVOLVER, {"id": prestamo_id}).first()
    if hecho is None:
        _ = obtener(db, prestamo_id)  # 404 when it does not exist
        raise HTTPException(409, error_detail("Este préstamo ya fue devuelto.", None))
    return obtener(db, prestamo_id)

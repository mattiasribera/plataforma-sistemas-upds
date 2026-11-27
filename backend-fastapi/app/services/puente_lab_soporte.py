"""Lab -> Soporte escalation bridge (feature soporte-pendientes, T5).

A lab ticket (`horarios.atenciones`) the auxiliares cannot solve is escalated to
Soporte: a pending `public."Atenciones"` row linked by `AtencionLabId`. While that
row is pending, the trigger `fn_trg_atencion_escalada` (migration 0045) refuses
to close the lab ticket from the lab screens; resolving the Soporte ticket
closes it here, setting the transaction-local flag `app.cierre_soporte`.

Soporte can also send it back (`devolver`): the lab ticket reopens with the reason
in `detalles.devoluciones`, its auxiliar and the encargados get a `devuelto_lab`
aviso and the pending Soporte row is deleted, so the ticket can be escalated
again or closed in the lab.
"""

import json
from datetime import UTC, datetime
from typing import ClassVar, cast

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.atencion import Atencion
from app.models.usuario import Usuario
from app.services.asignacion.sql import error_detail, not_found
from app.services.asignacion_perfiles import ensure_perfil
from app.services.atenciones_pendientes import hoy_la_paz
from app.services.auditoria import registrar
from app.services.permisos import puede

DESCRIPCION_MAX = 1000
TITULO_AVISO_MAX = 200
# `detalles` is capped at 4000 bytes (atenciones_detalles_check): keep the latest few
DEVOLUCIONES_MAX = 3


class EscalarIn(BaseModel):
    """Body of POST /api/asignacion/atenciones/{id}/escalar."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    tecnico_id: int | None = None
    nota: str | None = Field(default=None, max_length=300)
    # "Apliqué esta guía" (B3): the guide tried before escalating, kept on the lab ticket
    guia_id: int | None = None


_LAB_TICKET = text(
    """
    select a.id, a.estado, a.descripcion, a.prioridad, a.tipo,
           am.codigo as lab_codigo, am.nombre as lab_nombre, pc.etiqueta as pc,
           (select count(*) from horarios.atenciones b where b.lote = a.lote) as en_lote
      from horarios.atenciones a
      left join horarios.ambientes am on am.id = a.ambiente_id
      left join horarios.ambiente_pcs pc on pc.id = a.pc_id
     where a.id = :id
       for update of a
    """
)
_YA_ESCALADA = text('select 1 from public."Atenciones" where "AtencionLabId" = :id')
_EN_PROCESO = text(
    "update horarios.atenciones set estado = 'en_proceso'"
    + " where id = :id and estado = 'pendiente'"
)
_GUIA_EXISTE = text("select 1 from horarios.guias where id = :id")
_GUIA_APLICADA = text("update horarios.atenciones set guia_id = :guia where id = :id")
_AVISO = text(
    "insert into horarios.avisos (destinatario_id, tipo, titulo, enlace)"
    + " values (cast(:destinatario as uuid), 'escalado_soporte', :titulo, :enlace)"
)
_FLAG_CIERRE = text("select set_config('app.cierre_soporte', '1', true)")
_CERRAR_LAB = text(
    """
    update horarios.atenciones
       set estado = 'resuelto', solucion = :solucion,
           resuelto_por = cast(:perfil as uuid), resuelto_en = now()
     where id = :id
    """
)


_LAB_DEVOLVER = text(
    """
    select a.id, a.detalles, a.auxiliar_id, a.ambiente_id, am.codigo as lab_codigo
      from horarios.atenciones a
      left join horarios.ambientes am on am.id = a.ambiente_id
     where a.id = :id
       for update of a
    """
)
_REABRIR_LAB = text(
    """
    update horarios.atenciones
       set estado = 'pendiente',
           detalles = jsonb_set(detalles, '{devoluciones}', cast(:devoluciones as jsonb))
     where id = :id
    """
)
# fn_avisar dedupes the recipients and skips the author
_AVISO_DEVUELTO = text(
    """
    select horarios.fn_avisar(
             array[cast(:auxiliar as uuid)]
               || horarios.fn_perfiles_con_rol('{encargado}'),
             'devuelto_lab', :titulo, :enlace, cast(:autor as uuid))
    """
)


def _conflicto(mensaje: str) -> HTTPException:
    return HTTPException(409, error_detail(mensaje, None))


def _lugar(codigo: str | None, nombre: str | None, pc: str | None) -> str:
    lab = " ".join(p for p in (codigo, f"({nombre})" if nombre else None) if p)
    partes = [f"laboratorio {lab}" if lab else "un laboratorio"]
    # A ticket without a PC is about the lab itself (switch, projector, socket)
    partes.append(f"PC {pc}" if pc else "general")
    return ", ".join(partes)


def descripcion_escalada(
    descripcion: str,
    codigo: str | None,
    nombre: str | None,
    pc: str | None,
    nota: str | None,
) -> str:
    """Soporte description: the lab problem, where it happened and the note."""
    texto = f"{descripcion.strip()} — Escalado desde {_lugar(codigo, nombre, pc)}."
    if nota and nota.strip():
        texto += f" Nota: {nota.strip()}"
    return texto[:DESCRIPCION_MAX]


def _tecnico_valido(db: Session, tecnico_id: int) -> Usuario:
    tecnico = db.get(Usuario, tecnico_id)
    if (
        tecnico is None
        or not tecnico.activo
        or not puede(db, tecnico, "soporte_atenciones", "editar")
    ):
        raise HTTPException(
            400,
            error_detail("Esa persona no puede atender tickets de Soporte.", None),
        )
    return tecnico


def escalar(db: Session, user: Usuario, lab_id: int, dto: EscalarIn) -> int:
    """Create the pending Soporte ticket for lab ticket `lab_id`; returns its id.

    The caller commits (inside `writing`): ticket, lab estado and aviso go in one
    transaction.
    """
    fila = db.execute(_LAB_TICKET, {"id": lab_id}).mappings().first()
    if fila is None:
        raise not_found()
    if fila["estado"] == "resuelto":
        raise _conflicto("Esta atención ya está resuelta.")
    if cast(int, fila["en_lote"]) > 1:
        raise _conflicto(
            "Este ticket agrupa varias PCs: no se puede escalar como uno solo."
        )
    if db.execute(_YA_ESCALADA, {"id": lab_id}).first() is not None:
        raise _conflicto("Esta atención ya fue escalada a Soporte.")
    tecnico = (
        _tecnico_valido(db, dto.tecnico_id) if dto.tecnico_id is not None else None
    )
    if (
        dto.guia_id is not None
        and db.execute(_GUIA_EXISTE, {"id": dto.guia_id}).first() is None
    ):
        raise HTTPException(
            422, error_detail(f"La guía {dto.guia_id} no existe.", None)
        )

    codigo = cast(str | None, fila["lab_codigo"])
    nombre = cast(str | None, fila["lab_nombre"])
    tipo = cast(str, fila["tipo"])
    ahora = datetime.now(UTC)
    soporte = Atencion(
        usuario_id=user.id,
        area_solicitante=(f"Laboratorio {codigo}" if codigo else "Laboratorio")[:200],
        medio_solicitud="Interno",
        usuario_solicitante="DOC" if tipo == "docente" else "ADM",
        categoria="Software" if tipo == "programas" else "Hardware",
        descripcion=descripcion_escalada(
            cast(str, fila["descripcion"]),
            codigo,
            nombre,
            cast(str | None, fila["pc"]),
            dto.nota,
        ),
        observaciones=f"Escalada desde el ticket de laboratorio #{lab_id}.",
        fecha_registro=hoy_la_paz(ahora),
        fuera_de_turno=False,
        created_at=ahora,
        estado="pendiente",
        prioridad=cast(int, fila["prioridad"]),
        asignado_a_id=tecnico.id if tecnico is not None else None,
        atencion_lab_id=lab_id,
    )
    db.add(soporte)
    db.flush()
    _ = db.execute(_EN_PROCESO, {"id": lab_id})
    if dto.guia_id is not None:
        _ = db.execute(_GUIA_APLICADA, {"id": lab_id, "guia": dto.guia_id})
    if tecnico is not None and tecnico.id != user.id:
        titulo = f"Escalado a Soporte desde {codigo or 'un laboratorio'}: " + cast(
            str, fila["descripcion"]
        )
        _ = db.execute(
            _AVISO,
            {
                "destinatario": str(ensure_perfil(db, tecnico)),
                "titulo": titulo[:TITULO_AVISO_MAX],
                "enlace": f"/soporte/pendientes?id={soporte.id}",
            },
        )
    return soporte.id


def cerrar_lab_desde_soporte(
    db: Session, lab_id: int, solucion: str, tecnico: Usuario
) -> None:
    """Close the linked lab ticket with the Soporte solution (caller commits).

    The flag lets `fn_trg_atencion_escalada` through for this transaction only.
    """
    perfil = ensure_perfil(db, tecnico)
    _ = db.execute(_FLAG_CIERRE)
    _ = db.execute(
        _CERRAR_LAB, {"id": lab_id, "solucion": solucion, "perfil": str(perfil)}
    )


def devolver(db: Session, user: Usuario, soporte: Atencion, motivo: str) -> int:
    """Send a pending escalated ticket back to its lab (caller commits).

    Audits it, reopens the lab ticket with the reason appended to
    `detalles.devoluciones`, notifies its auxiliar and the encargados and deletes
    the pending Soporte row (bypassing the DELETE endpoint guard on purpose).
    Returns the lab ticket id.
    """
    lab_id = soporte.atencion_lab_id
    if lab_id is None:
        raise _conflicto("Esta atención no viene de un laboratorio.")
    fila = db.execute(_LAB_DEVOLVER, {"id": lab_id}).mappings().first()
    if fila is None:
        raise not_found()

    registrar(
        db,
        user,
        "devolver",
        "atencion",
        soporte.id,
        f"devuelta al ticket de laboratorio #{lab_id}: {motivo}",
    )
    detalles = cast(dict[str, object], fila["detalles"] or {})
    anteriores = detalles.get("devoluciones")
    historial = list(cast(list[object], anteriores)) if isinstance(anteriores, list) else []
    historial.append(
        {
            "motivo": motivo,
            "por": user.display_name,
            "por_id": user.id,
            "en": datetime.now(UTC).isoformat(),
        }
    )
    _ = db.execute(
        _REABRIR_LAB,
        {"id": lab_id, "devoluciones": json.dumps(historial[-DEVOLUCIONES_MAX:])},
    )

    codigo = cast(str | None, fila["lab_codigo"])
    titulo = f"Soporte devolvió un ticket de {codigo or 'laboratorio'}: {motivo}"
    ambiente = cast(int | None, fila["ambiente_id"])
    auxiliar = cast(object | None, fila["auxiliar_id"])
    _ = db.execute(
        _AVISO_DEVUELTO,
        {
            "auxiliar": str(auxiliar) if auxiliar is not None else None,
            "titulo": titulo[:TITULO_AVISO_MAX],
            "enlace": f"/atenciones?lab={ambiente}" if ambiente else "/atenciones",
            "autor": str(ensure_perfil(db, user)),
        },
    )
    db.delete(soporte)
    return lab_id

"""Autosaved drafts of the open/close lab checklist (feature checklist-autoguardado, 0053).

Mi turno stores every tap as a `borrador` checklist of the caller for (lab, tipo,
turno) of today's La Paz day, before the open/close ticket exists. Confirming it
with that ticket turns each "problema" answer into one `preventivo` ticket; the
unique index on `detalles->>'respuesta_id'` makes a repeated confirm (or a race)
create nothing. Drafts are only reachable by their author: every query filters on
`autor_id = horarios.fn_usuario_actual()`.
"""

import json
from dataclasses import dataclass
from datetime import date
from typing import cast

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.asignacion.sql import error_detail, not_found

NOMBRE_TIPO = {"apertura": "Apertura", "cierre": "Cierre"}
TIPO_DE_TICKET = {"apertura_lab": "apertura", "cierre_lab": "cierre"}
MAX_DESCRIPCION = 500

_HOY = "(now() at time zone 'America/La_Paz')::date"

_MI_BORRADOR = (
    "select id from horarios.lab_checklists"
    + " where estado = 'borrador' and autor_id = horarios.fn_usuario_actual()"
    + " and ambiente_id = :ambiente_id and tipo = :tipo and turno = :turno"
    + f" and fecha = {_HOY}"
)

_SELECT_RESPUESTA = (
    "select r.id, r.item_id, r.texto, r.ok, r.nota, c.tipo, c.ambiente_id, c.turno,"
    + " am.codigo"
    + " from horarios.lab_checklist_respuestas r"
    + " join horarios.lab_checklists c on c.id = r.checklist_id"
    + " left join horarios.ambientes am on am.id = c.ambiente_id"
)


_CHECKLIST = (
    "select c.*, am.codigo as ambiente_codigo, au.nombre_completo as autor,"
    + " coalesce((select json_agg(to_json(r) order by r.id)"
    + " from horarios.lab_checklist_respuestas r"
    + " where r.checklist_id = c.id), '[]'::json) as respuestas"
    + " from horarios.lab_checklists c"
    + " left join horarios.ambientes am on am.id = c.ambiente_id"
    + " left join horarios.perfiles au on au.id = c.autor_id"
    # Someone else's draft does not exist for the caller
    + " where c.id = :id and (c.estado = 'confirmado'"
    + " or c.autor_id = horarios.fn_usuario_actual())"
)


def leer_checklist(db: Session, checklist_id: int) -> dict[str, object]:
    """A checklist with its answers; 404 when missing or someone else's draft."""
    found = db.execute(text(_CHECKLIST), {"id": checklist_id}).mappings().first()
    if found is None:
        raise not_found()
    return dict(found)


@dataclass(frozen=True)
class Clave:
    """A draft is identified by lab, tipo and turno of the caller's La Paz today."""

    ambiente_id: int
    tipo: str
    turno: str

    def params(self) -> dict[str, object]:
        return {"ambiente_id": self.ambiente_id, "tipo": self.tipo, "turno": self.turno}


@dataclass(frozen=True)
class Problema:
    """A "problema" answer that still has no ticket."""

    id: int
    item_id: int | None
    texto: str
    nota: str | None
    tipo: str
    ambiente_id: int | None
    turno: str
    codigo: str | None


def error_422(mensaje: str) -> HTTPException:
    return HTTPException(422, error_detail(mensaje, "P0001"))


def mi_borrador(db: Session, clave: Clave, bloquear: bool = False) -> int | None:
    sql = _MI_BORRADOR + (" for update" if bloquear else "")
    found = db.execute(text(sql), clave.params()).scalar_one_or_none()
    return None if found is None else int(cast(int, found))


def _texto_item_activo(db: Session, item_id: int, tipo: str) -> str:
    texto = db.execute(
        text(
            "select texto from horarios.checklist_items"
            + " where id = :id and tipo = :tipo and activo"
        ),
        {"id": item_id, "tipo": tipo},
    ).scalar_one_or_none()
    if texto is None:
        raise error_422(
            f"Ese punto no es del checklist de {NOMBRE_TIPO[tipo].lower()}."
        )
    return cast(str, texto)


def guardar_respuesta(
    db: Session, clave: Clave, item_id: int, ok: bool, nota: str | None
) -> int:
    """Upsert one answer of the caller's draft (created on the first tap); its id."""
    texto = _texto_item_activo(db, item_id, clave.tipo)
    existe_lab = db.execute(
        text("select 1 from horarios.ambientes where id = :id"),
        {"id": clave.ambiente_id},
    ).first()
    if existe_lab is None:
        raise error_422("Ese laboratorio no existe.")
    _ = db.execute(
        text(
            "insert into horarios.lab_checklists (ambiente_id, tipo, turno, estado)"
            + " values (:ambiente_id, :tipo, :turno, 'borrador')"
            + " on conflict (ambiente_id, fecha, turno, tipo, autor_id)"
            + " where estado = 'borrador' do nothing"
        ),
        clave.params(),
    )
    borrador = mi_borrador(db, clave, bloquear=True)
    if borrador is None:  # fn_usuario_actual() is NULL: no profile, no author
        raise error_422("Tu usuario no tiene perfil para guardar el checklist.")
    _ = db.execute(
        text(
            "insert into horarios.lab_checklist_respuestas"
            + " (checklist_id, item_id, texto, ok, nota)"
            + " values (:c, :i, :t, :ok, :nota)"
            + " on conflict (checklist_id, item_id) do update"
            + " set texto = excluded.texto, ok = excluded.ok, nota = excluded.nota"
        ),
        {"c": borrador, "i": item_id, "t": texto, "ok": ok, "nota": nota},
    )
    return borrador


def quitar_respuesta(db: Session, clave: Clave, item_id: int) -> None:
    """Un-answer one point; without a draft or that answer it is a no-op."""
    borrador = mi_borrador(db, clave, bloquear=True)
    if borrador is not None:
        _ = db.execute(
            text(
                "delete from horarios.lab_checklist_respuestas"
                + " where checklist_id = :c and item_id = :i"
            ),
            {"c": borrador, "i": item_id},
        )


def atencion_de_problema(db: Session, checklist_id: int, p: Problema) -> int | None:
    """Pending `preventivo` ticket of a "problema" answer, linked to the answer.

    Prioridad Alta, the checklist's lab and turno; the description carries the
    item and its note. A second ticket for the same answer is refused by the
    unique index of 0053: then nothing is inserted and None is returned.
    """
    descripcion = f"{NOMBRE_TIPO[p.tipo]} {p.codigo or ''}: {p.texto}".replace(
        "  ", " "
    )
    if p.nota:
        descripcion = f"{descripcion} — {p.nota}"
    detalles = json.dumps(
        {
            "origen": "checklist",
            "checklist_id": checklist_id,
            "respuesta_id": p.id,
            "item_id": p.item_id,
        }
    )
    atencion_id = db.execute(
        text(
            "insert into horarios.atenciones (ambiente_id, tipo, descripcion,"
            + " prioridad, estado, turno, detalles) values (:a, 'preventivo', :d,"
            + " 1, 'pendiente', :t, cast(:det as jsonb))"
            + " on conflict ((detalles ->> 'respuesta_id'))"
            + " where detalles ->> 'origen' = 'checklist' do nothing returning id"
        ),
        {
            "a": p.ambiente_id,
            "d": descripcion[:MAX_DESCRIPCION],
            "t": p.turno,
            "det": detalles,
        },
    ).scalar_one_or_none()
    if atencion_id is None:
        return None
    _ = db.execute(
        text(
            "update horarios.lab_checklist_respuestas set atencion_id = :a where id = :id"
        ),
        {"a": atencion_id, "id": p.id},
    )
    return cast(int, atencion_id)


def problema(db: Session, checklist_id: int, respuesta_id: int) -> Problema | None:
    """One answer (locked) when it is a "problema" without ticket, else None."""
    r = (
        db.execute(
            text(
                _SELECT_RESPUESTA
                + " where r.id = :rid and r.checklist_id = :cid"
                + " and not r.ok and r.atencion_id is null for update of r"
            ),
            {"rid": respuesta_id, "cid": checklist_id},
        )
        .mappings()
        .first()
    )
    return None if r is None else _problema(dict(r))


def _problema(r: dict[str, object]) -> Problema:
    return Problema(
        id=cast(int, r["id"]),
        item_id=cast(int | None, r["item_id"]),
        texto=cast(str, r["texto"]),
        nota=cast(str | None, r["nota"]),
        tipo=cast(str, r["tipo"]),
        ambiente_id=cast(int | None, r["ambiente_id"]),
        turno=cast(str, r["turno"]),
        codigo=cast(str | None, r["codigo"]),
    )


def _ticket(db: Session, atencion_id: int) -> dict[str, object]:
    found = (
        db.execute(
            text(
                "select tipo, ambiente_id, turno, lote::text as lote,"
                + " (creado_en at time zone 'America/La_Paz')::date as fecha"
                + " from horarios.atenciones where id = :id for update"
            ),
            {"id": atencion_id},
        )
        .mappings()
        .first()
    )
    if found is None:
        raise not_found()
    return dict(found)


def confirmar(db: Session, clave: Clave, atencion_id: int) -> int:
    """Confirm the caller's draft with its ticket; returns the checklist id.

    The ticket must be of the draft's tipo, lab, turno and day, and every active
    item answered. A retry with the same ticket returns the confirmed checklist
    unchanged; a ticket that already has another checklist → 409.
    """
    ticket = _ticket(db, atencion_id)
    if (
        TIPO_DE_TICKET.get(cast(str, ticket["tipo"])) != clave.tipo
        or ticket["ambiente_id"] != clave.ambiente_id
        or ticket["turno"] != clave.turno
    ):
        raise error_422(
            f"El ticket no es la {NOMBRE_TIPO[clave.tipo].lower()} de ese laboratorio"
            + " y turno."
        )
    existente = (
        db.execute(
            text(
                "select id, estado, coalesce(autor_id = horarios.fn_usuario_actual(),"
                + " false) as mio from horarios.lab_checklists"
                + " where atencion_id = :id or lote = cast(:lote as uuid)"
            ),
            {"id": atencion_id, "lote": ticket["lote"]},
        )
        .mappings()
        .first()
    )
    if existente is not None:
        if existente["mio"] and existente["estado"] == "confirmado":
            return cast(int, existente["id"])  # a retry: nothing new
        raise HTTPException(
            409, error_detail("Ese ticket ya tiene su checklist.", "23505")
        )
    borrador = mi_borrador(db, clave, bloquear=True)
    if borrador is None:
        raise HTTPException(
            404, error_detail("No tienes un checklist en curso para confirmar.", None)
        )
    fecha = cast(
        date,
        db.execute(
            text("select fecha from horarios.lab_checklists where id = :id"),
            {"id": borrador},
        ).scalar_one(),
    )
    if fecha != ticket["fecha"]:
        raise error_422("El checklist en curso es de otro día que el ticket.")
    activos = set(
        db.execute(
            text(
                "select id from horarios.checklist_items where tipo = :tipo and activo"
            ),
            {"tipo": clave.tipo},
        ).scalars()
    )
    respondidos = set(
        db.execute(
            text(
                "select item_id from horarios.lab_checklist_respuestas"
                + " where checklist_id = :c"
            ),
            {"c": borrador},
        ).scalars()
    )
    if respondidos != activos:
        raise error_422(
            "Responde todos los puntos del checklist de "
            + f"{NOMBRE_TIPO[clave.tipo].lower()} (y solo esos)."
        )
    _ = db.execute(
        text(
            "update horarios.lab_checklists set estado = 'confirmado',"
            + " atencion_id = :a, lote = cast(:lote as uuid) where id = :id"
        ),
        {"a": atencion_id, "lote": ticket["lote"], "id": borrador},
    )
    pendientes = (
        db.execute(
            text(
                _SELECT_RESPUESTA
                + " where r.checklist_id = :cid and not r.ok and r.atencion_id is null"
                + " order by r.id for update of r"
            ),
            {"cid": borrador},
        )
        .mappings()
        .all()
    )
    for r in pendientes:
        _ = atencion_de_problema(db, borrador, _problema(dict(r)))
    return borrador

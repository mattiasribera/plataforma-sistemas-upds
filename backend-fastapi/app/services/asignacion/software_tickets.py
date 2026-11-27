"""Catalogue programs on lab tickets (feature software-catalogo, B4).

A `programas` ticket, or a docente ticket whose `pedido` is `instalar_programa`, names
its programs in `detalles.software_ids`: 1..20 distinct ids of active
`horarios.software` rows (an inactive id already stored on the edited ticket is kept,
so an old ticket can still be edited). `detalles.accion` is one of ACCIONES. The free
text `detalles.programas` of old tickets is left untouched (read-only legacy).
Every lab ticket write path calls `validar` before writing: POST /atenciones (lote),
PATCH /atenciones (batch) and PATCH /atenciones/{id}. Correctivo reparaciones carry no
detalles, so they never reach it.
"""

from collections.abc import Iterable, Mapping
from typing import cast

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.asignacion.sql import error_detail

MAX_PROGRAMAS = 20
ACCIONES = ("instalar", "actualizar", "desinstalar", "configurar")
PEDIDO_INSTALAR = "instalar_programa"

_CATALOGO = text("select id, nombre, activo from horarios.software where id = any(:ids)")
_ACTUALES = text(
    """
    select id, tipo, detalles from horarios.atenciones where id = any(:ids)
    """
)


def _error(mensaje: str) -> HTTPException:
    return HTTPException(422, error_detail(mensaje, None))


def _ids(valor: object) -> list[int]:
    """The ids as a list of ints, or 422 (booleans are not ids)."""
    if not isinstance(valor, list):
        raise _error("Los programas deben ser una lista de ids del catálogo.")
    ids: list[int] = []
    for item in cast(list[object], valor):
        if isinstance(item, bool) or not isinstance(item, int):
            raise _error("Los programas deben ser una lista de ids del catálogo.")
        ids.append(item)
    if not ids:
        raise _error("Elige al menos un programa del catálogo.")
    if len(ids) > MAX_PROGRAMAS:
        raise _error(f"Puedes registrar hasta {MAX_PROGRAMAS} programas por ticket.")
    if len(set(ids)) != len(ids):
        raise _error("No puedes repetir un programa en el mismo ticket.")
    return ids


def _admite_programas(tipo: str | None, detalles: Mapping[str, object]) -> bool:
    return tipo == "programas" or (tipo == "docente" and detalles.get("pedido") == PEDIDO_INSTALAR)


def validar(
    db: Session,
    tipo: str | None,
    detalles: Mapping[str, object] | None,
    guardados: Iterable[int] = (),
) -> None:
    """422 (Spanish) unless the programs of one ticket write are valid.

    `tipo` is the ticket tipo after the write; `guardados` are the ids already stored
    on the edited ticket(s), accepted even when the program is now inactive.
    """
    if not detalles:
        return
    accion = detalles.get("accion")
    if tipo == "programas" and accion is not None and accion not in ACCIONES:
        raise _error("La acción debe ser instalar, actualizar, desinstalar o configurar.")
    if "software_ids" not in detalles:
        return
    ids = _ids(detalles["software_ids"])
    if not _admite_programas(tipo, detalles):
        raise _error(
            "Los programas del catálogo solo se registran en tickets de Programas"
            + " o en pedidos de instalación de un docente."
        )
    catalogo: dict[int, tuple[str, bool]] = {}
    for fila in db.execute(_CATALOGO, {"ids": ids}).mappings():
        catalogo[cast(int, fila["id"])] = (cast(str, fila["nombre"]), cast(bool, fila["activo"]))
    faltan = [i for i in ids if i not in catalogo]
    if faltan:
        raise _error(f"El programa {', '.join(map(str, faltan))} no existe en el catálogo.")
    previos = set(guardados)
    inactivos = [catalogo[i][0] for i in ids if not catalogo[i][1] and i not in previos]
    if inactivos:
        raise _error(f"El programa {', '.join(inactivos)} está inactivo en el catálogo.")


def _guardados(detalles: Mapping[str, object]) -> list[int]:
    valor = detalles.get("software_ids")
    if isinstance(valor, list):
        return [i for i in cast(list[object], valor) if isinstance(i, int)]
    return []


def validar_actualizacion(
    db: Session,
    ids: list[int],
    tipo: str | None,
    detalles: Mapping[str, object] | None,
) -> None:
    """Validate an update of tickets `ids`: an omitted tipo or detalles keeps the stored one."""
    if tipo is None and detalles is None:
        return
    for fila in db.execute(_ACTUALES, {"ids": ids}).mappings():
        actuales = cast(dict[str, object], fila["detalles"] or {})
        validar(
            db,
            tipo if tipo is not None else cast(str, fila["tipo"]),
            detalles if detalles is not None else actuales,
            _guardados(actuales),
        )

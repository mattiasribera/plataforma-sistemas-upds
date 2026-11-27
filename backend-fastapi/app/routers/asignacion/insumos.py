"""Insumos: consumables catalogue, movements ledger and panels (module `inventario`, 0051).

Reads need `ver`, writes `editar` (Jefe and Técnicos by default). Served from
the asignacion side like the office assets: `AsignacionDb` binds the
requesting user, so the ledger trigger attributes every movement (`usuario_id`
and perfil `por`). Movements are never edited or deleted: a correction is an
`ajuste`. The queries live in `app.services.insumos`.
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response

from app.core.security import CurrentUser
from app.db.asignacion import AsignacionDb
from app.schemas.asignacion.insumos import (
    InsumoIn,
    InsumoPatch,
    MovimientoIn,
    TipoInsumo,
    TipoMovimiento,
)
from app.services import insumos as servicio
from app.services.asignacion.sql import FORBIDDEN_MESSAGE, error_detail
from app.services.permisos import puede_sesion, require_nivel

router = APIRouter()

MODULO = "inventario"

Pagina = Annotated[int, Query(ge=1)]
PorPagina = Annotated[int, Query(ge=1, le=100)]


def _rango(desde: date | None, hasta: date | None) -> None:
    if desde is not None and hasta is not None and desde > hasta:
        raise HTTPException(
            422,
            error_detail("La fecha «desde» no puede ser posterior a «hasta».", None),
        )


@router.get("/insumos")
def listar_insumos(
    db: AsignacionDb,
    tipo: TipoInsumo | None = None,
    texto: Annotated[str | None, Query(max_length=100)] = None,
    bajo_minimo: bool = False,
    incluir_inactivos: bool = False,
    pagina: Pagina = 1,
    por_pagina: PorPagina = 50,
) -> dict[str, object]:
    """Insumos by code with stock and `bajo_minimo`; `{items, total, pagina, por_pagina}`."""
    require_nivel(db, MODULO, "ver")
    return servicio.listar(
        db,
        tipo=tipo,
        texto=texto,
        bajo_minimo=bajo_minimo,
        incluir_inactivos=incluir_inactivos,
        pagina=pagina,
        por_pagina=por_pagina,
    )


@router.get("/insumos/opciones")
def opciones_insumos(
    db: AsignacionDb,
    texto: Annotated[str | None, Query(max_length=100)] = None,
    limite: Annotated[int, Query(ge=1, le=500)] = 50,
) -> list[dict[str, object]]:
    """Picker with stock: also open to whoever resolves Soporte tickets or
    drafts actas de entrega."""
    if not (
        puede_sesion(db, MODULO, "ver")
        or puede_sesion(db, "soporte_atenciones", "editar")
        or puede_sesion(db, "actas", "editar")
    ):
        raise HTTPException(403, error_detail(FORBIDDEN_MESSAGE, "42501"))
    return servicio.opciones(db, texto, limite)


@router.get("/insumos/bajo-minimo")
def insumos_bajo_minimo(db: AsignacionDb) -> dict[str, object]:
    """`{conteo, items}` of the active insumos below their mínimo (panels)."""
    require_nivel(db, MODULO, "ver")
    return servicio.bajo_minimo(db)


@router.get("/insumos/movimientos")
def movimientos_insumos(
    db: AsignacionDb,
    tipo: TipoMovimiento | None = None,
    desde: date | None = None,
    hasta: date | None = None,
    area_id: int | None = None,
    activo_id: int | None = None,
    atencion_id: int | None = None,
    pagina: Pagina = 1,
    por_pagina: PorPagina = 50,
) -> dict[str, object]:
    """Every movement, newest first; `desde`/`hasta` are La Paz days."""
    require_nivel(db, MODULO, "ver")
    _rango(desde, hasta)
    return servicio.movimientos(
        db,
        insumo_id=None,
        tipo=tipo,
        desde=desde,
        hasta=hasta,
        area_id=area_id,
        activo_id=activo_id,
        atencion_id=atencion_id,
        pagina=pagina,
        por_pagina=por_pagina,
    )


@router.get("/insumos/{insumo_id}")
def ver_insumo(insumo_id: int, db: AsignacionDb) -> dict[str, object]:
    """The insumo with stock and its latest movements."""
    require_nivel(db, MODULO, "ver")
    return servicio.obtener(db, insumo_id)


@router.get("/insumos/{insumo_id}/movimientos")
def movimientos_de_insumo(
    insumo_id: int,
    db: AsignacionDb,
    tipo: TipoMovimiento | None = None,
    desde: date | None = None,
    hasta: date | None = None,
    pagina: Pagina = 1,
    por_pagina: PorPagina = 30,
) -> dict[str, object]:
    require_nivel(db, MODULO, "ver")
    _rango(desde, hasta)
    _ = servicio.obtener(db, insumo_id)
    return servicio.movimientos(
        db,
        insumo_id=insumo_id,
        tipo=tipo,
        desde=desde,
        hasta=hasta,
        area_id=None,
        activo_id=None,
        atencion_id=None,
        pagina=pagina,
        por_pagina=por_pagina,
    )


@router.post("/insumos/{insumo_id}/movimientos", status_code=201)
def registrar_movimiento(
    insumo_id: int, body: MovimientoIn, db: AsignacionDb
) -> dict[str, object]:
    """Entrada, salida or ajuste; a salida above the stock answers 409."""
    require_nivel(db, MODULO, "editar")
    return servicio.registrar_movimiento(db, insumo_id, body)


@router.post("/insumos", status_code=201)
def crear_insumo(
    body: InsumoIn, db: AsignacionDb, user: CurrentUser
) -> dict[str, object]:
    require_nivel(db, MODULO, "editar")
    return servicio.crear(db, body, user)


@router.patch("/insumos/{insumo_id}")
def actualizar_insumo(
    insumo_id: int, body: InsumoPatch, db: AsignacionDb, user: CurrentUser
) -> dict[str, object]:
    require_nivel(db, MODULO, "editar")
    return servicio.actualizar(db, insumo_id, body, user)


@router.delete("/insumos/{insumo_id}", status_code=204)
def eliminar_insumo(insumo_id: int, db: AsignacionDb, user: CurrentUser) -> Response:
    """Only an insumo without movements (else 409: desactívalo)."""
    require_nivel(db, MODULO, "editar")
    servicio.eliminar(db, insumo_id, user)
    return Response(status_code=204)

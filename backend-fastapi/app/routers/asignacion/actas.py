"""Actas de entrega (module `actas`, migration 0052).

Reads need `ver`, writes `editar` (Jefe and Técnicos by default); annulling
needs the Jefe role whatever the module levels say. Served from the
asignacion side like the office assets: `AsignacionDb` binds the requesting
user, so the asset history and the insumo ledger attribute the emit/annul
changes to the caller. The queries live in `app.services.actas`.
"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse

from app.core.security import CurrentUser
from app.db.asignacion import AsignacionDb
from app.schemas.asignacion.actas import (
    ActaIn,
    ActaPatch,
    AnularIn,
    EstadoActa,
    TipoActa,
    TipoFirma,
)
from app.services import actas as servicio
from app.services import actas_pdf
from app.services.asignacion import fotos
from app.services.asignacion.sql import error_detail
from app.services.permisos import require_nivel

router = APIRouter()

MODULO = "actas"


@router.get("/actas")
def listar_actas(
    db: AsignacionDb,
    estado: EstadoActa | None = None,
    tipo: TipoActa | None = None,
    area_id: int | None = None,
    texto: Annotated[str | None, Query(max_length=100)] = None,
    desde: date | None = None,
    hasta: date | None = None,
    pagina: Annotated[int, Query(ge=1)] = 1,
    por_pagina: Annotated[int, Query(ge=1, le=100)] = 25,
) -> dict[str, object]:
    """Newest first; `{items, total, pagina, por_pagina}`. Dates are La Paz days."""
    require_nivel(db, MODULO, "ver")
    if desde is not None and hasta is not None and desde > hasta:
        raise HTTPException(
            422, error_detail("La fecha «desde» no puede ser posterior a «hasta».", None)
        )
    return servicio.listar(
        db,
        estado=estado,
        tipo=tipo,
        area_id=area_id,
        texto=texto,
        desde=desde,
        hasta=hasta,
        pagina=pagina,
        por_pagina=por_pagina,
    )


@router.get("/actas/{acta_id}")
def ver_acta(acta_id: int, db: AsignacionDb) -> dict[str, object]:
    require_nivel(db, MODULO, "ver")
    return servicio.obtener(db, acta_id)


@router.post("/actas", status_code=201)
def crear_acta(body: ActaIn, db: AsignacionDb, user: CurrentUser) -> dict[str, object]:
    require_nivel(db, MODULO, "editar")
    return servicio.crear(db, body, user)


@router.patch("/actas/{acta_id}")
def actualizar_acta(
    acta_id: int, body: ActaPatch, db: AsignacionDb, user: CurrentUser
) -> dict[str, object]:
    """Only a borrador; `items`, when sent, replaces every line."""
    require_nivel(db, MODULO, "editar")
    return servicio.actualizar(db, acta_id, body, user)


@router.delete("/actas/{acta_id}", status_code=204)
def eliminar_acta(acta_id: int, db: AsignacionDb, user: CurrentUser) -> Response:
    """Only a borrador (an emitted acta is annulled, never deleted)."""
    require_nivel(db, MODULO, "editar")
    servicio.eliminar(db, acta_id, user)
    return Response(status_code=204)


@router.post("/actas/{acta_id}/emitir")
def emitir_acta(acta_id: int, db: AsignacionDb, user: CurrentUser) -> dict[str, object]:
    """Number it, move the assets and take the insumos out, all or nothing."""
    require_nivel(db, MODULO, "editar")
    return servicio.emitir(db, acta_id, user)


@router.post("/actas/{acta_id}/anular")
def anular_acta(
    acta_id: int, body: AnularIn, db: AsignacionDb, user: CurrentUser
) -> dict[str, object]:
    """Jefe only: restore the assets and return the insumos, all or nothing."""
    return servicio.anular(db, acta_id, user, body.motivo)


@router.post("/actas/{acta_id}/firma")
def subir_firma(
    acta_id: int,
    db: AsignacionDb,
    user: CurrentUser,
    tipo: Annotated[TipoFirma, Form()],
    archivo: Annotated[UploadFile, File()],
) -> dict[str, object]:
    """Drawn (PNG from the pad) or photographed signature; replaces the previous one."""
    require_nivel(db, MODULO, "editar")
    contenido = archivo.file.read(fotos.MAX_BYTES + 1)
    return servicio.guardar_firma(db, acta_id, tipo, archivo.content_type, contenido, user)


@router.get("/actas/{acta_id}/firma")
def ver_firma(acta_id: int, db: AsignacionDb) -> FileResponse:
    require_nivel(db, MODULO, "ver")
    return fotos.servir(servicio.firma_path(db, acta_id), servicio.CARPETA_FIRMAS)


@router.get("/actas/{acta_id}/pdf")
def pdf_acta(acta_id: int, db: AsignacionDb) -> Response:
    """The printable acta (inline): BORRADOR / ANULADA watermark when it applies."""
    require_nivel(db, MODULO, "ver")
    acta = servicio.obtener(db, acta_id)
    contenido = actas_pdf.generar(
        acta, servicio.firma_path(db, acta_id), servicio.CARPETA_FIRMAS
    )
    return Response(
        content=contenido,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{actas_pdf.nombre_archivo(acta)}"',
            "Cache-Control": "private, no-store",
        },
    )

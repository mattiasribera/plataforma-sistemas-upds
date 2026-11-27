"""Office assets inventory (module `inventario`, migration 0050).

Reads need `ver`, writes `editar` (Jefe and Técnicos by default). Served from
the asignacion side because `AsignacionDb` binds the requesting user to the
transaction: the history trigger attributes every row (perfil and Usuarios
id) with no extra code, as in vencimientos. The queries live in
`app.services.activos`; the CSV import in `app.services.activos_csv`.
"""

from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Query, Response, UploadFile

from app.core.security import CurrentUser
from app.db.asignacion import AsignacionDb
from app.schemas.asignacion.activos import (
    ActivoIn,
    ActivoPatch,
    EstadoActivo,
    TipoActivo,
)
from app.services import activos as servicio
from app.services import activos_csv, auditoria
from app.services.asignacion.sql import error_detail, writing
from app.services.permisos import require_nivel

router = APIRouter()

MODULO = "inventario"


@router.get("/activos")
def listar_activos(
    db: AsignacionDb,
    tipo: TipoActivo | None = None,
    estado: EstadoActivo | None = None,
    area_id: int | None = None,
    texto: Annotated[str | None, Query(max_length=100)] = None,
    pagina: Annotated[int, Query(ge=1)] = 1,
    por_pagina: Annotated[int, Query(ge=1, le=100)] = 25,
) -> dict[str, object]:
    """Assets by code, filtered; `{items, total, pagina, por_pagina}`."""
    require_nivel(db, MODULO, "ver")
    return servicio.listar(
        db,
        tipo=tipo,
        estado=estado,
        area_id=area_id,
        texto=texto,
        pagina=pagina,
        por_pagina=por_pagina,
    )


@router.get("/activos/opciones")
def opciones_activos(
    db: AsignacionDb,
    texto: Annotated[str | None, Query(max_length=100)] = None,
    limite: Annotated[int, Query(ge=1, le=500)] = 20,
    area_id: Annotated[int | None, Query(ge=1)] = None,
) -> list[dict[str, object]]:
    """Picker of the Soporte ticket, warranty and acta forms: also open to
    whoever reads Soporte tickets, expirations or actas."""
    require_nivel(db, MODULO, "ver", "soporte_atenciones", "vencimientos", "actas")
    return servicio.opciones(db, texto, limite, area_id)


@router.get("/activos/plantilla")
def plantilla_activos(db: AsignacionDb) -> Response:
    """Empty CSV with the import columns (UTF-8 with BOM, `;`)."""
    require_nivel(db, MODULO, "ver")
    return Response(
        content=activos_csv.plantilla(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="plantilla-activos.csv"'},
    )


@router.post("/activos/importar")
def importar_activos(
    db: AsignacionDb,
    user: CurrentUser,
    response: Response,
    archivo: Annotated[UploadFile, File()],
    dry_run: bool = True,
) -> dict[str, object]:
    """Validate a CSV (`dry_run=true`, default) or import it all-or-nothing.

    The report lists every row (`fila` = line in the file) with its errors. A
    real run with any error answers 422 with the same report and writes nothing;
    otherwise 201 and every row in one transaction (history origen importacion).
    """
    require_nivel(db, MODULO, "editar")
    contenido = archivo.file.read(activos_csv.MAX_BYTES + 1)
    if len(contenido) > activos_csv.MAX_BYTES:
        raise HTTPException(413, error_detail("El archivo supera los 2 MB.", None))
    try:
        filas = activos_csv.validar(db, contenido)
    except activos_csv.ArchivoInvalido as exc:
        raise HTTPException(422, error_detail(str(exc), None)) from None
    if not filas:
        raise HTTPException(422, error_detail("El archivo no tiene filas de activos.", None))
    reporte = activos_csv.reporte(filas)
    if dry_run:
        return {"reporte": reporte}
    if reporte["con_errores"]:
        raise HTTPException(
            422,
            {
                **error_detail(
                    "Hay filas con errores: corrígelas, no se importó ningún activo.", None
                ),
                "reporte": reporte,
            },
        )
    with writing(db):
        importados = activos_csv.importar(db, filas)
        auditoria.registrar(
            db, user, "importar", "Activo", None, f"Importación CSV: {importados} activos"
        )
    response.status_code = 201
    return {"reporte": activos_csv.reporte(filas, importados)}


@router.get("/activos/{activo_id}")
def ver_activo(activo_id: int, db: AsignacionDb) -> dict[str, object]:
    require_nivel(db, MODULO, "ver")
    return servicio.obtener(db, activo_id)


@router.get("/activos/{activo_id}/historial")
def historial_activo(
    activo_id: int,
    db: AsignacionDb,
    pagina: Annotated[int, Query(ge=1)] = 1,
    por_pagina: Annotated[int, Query(ge=1, le=100)] = 30,
) -> dict[str, object]:
    """History rows, linked Soporte tickets and expirations, newest first."""
    require_nivel(db, MODULO, "ver")
    return servicio.historial(db, activo_id, pagina, por_pagina)


@router.post("/activos", status_code=201)
def crear_activo(body: ActivoIn, db: AsignacionDb) -> dict[str, object]:
    require_nivel(db, MODULO, "editar")
    return servicio.crear(db, body)


@router.patch("/activos/{activo_id}")
def actualizar_activo(
    activo_id: int, body: ActivoPatch, db: AsignacionDb
) -> dict[str, object]:
    require_nivel(db, MODULO, "editar")
    return servicio.actualizar(db, activo_id, body)


@router.delete("/activos/{activo_id}", status_code=204)
def eliminar_activo(activo_id: int, db: AsignacionDb, user: CurrentUser) -> Response:
    """Only an asset without linked tickets or expirations (else 409: use baja)."""
    require_nivel(db, MODULO, "editar")
    servicio.eliminar(db, activo_id, user)
    return Response(status_code=204)

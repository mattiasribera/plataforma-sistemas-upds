"""Weekly lab report (B2) for the Decano and the Jefe.

- GET /reportes/semanal: JSON of `services.asignacion.reporte_semanal.generar`;
- GET /reportes/semanal.pdf: the same report as an inline PDF named
  `reporte-semanal-YYYY-Www.pdf`.

Query: `semana=YYYY-Www`, or `desde` + `hasta` (at most 31 days), or nothing for the
current La Paz week (Monday to Sunday).

Guard: `horario_academico` = `editar` OR the Jefe role (`fn_es_admin`). It is checked
here explicitly because no existing permission helper combines them.
"""

from datetime import UTC, date, datetime

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.asignacion import AsignacionDb
from app.services import reporte_semanal_pdf
from app.services.asignacion import reporte_semanal
from app.services.asignacion.reporte_semanal import Json, Rango, RangoInvalido
from app.services.asignacion.sql import FORBIDDEN_MESSAGE, error_detail

router = APIRouter(prefix="/reportes")

_PUEDE = text(
    "select horarios.fn_puede('horario_academico', 'editar') or horarios.fn_es_admin()"
)


def puede_ver_reporte(db: Session) -> bool:
    """Whether the asignacion session user may read the weekly report."""
    return db.execute(_PUEDE).scalar() is True


def _rango(
    db: Session, semana: str | None, desde: date | None, hasta: date | None
) -> Rango:
    if not puede_ver_reporte(db):
        raise HTTPException(403, error_detail(FORBIDDEN_MESSAGE, "42501"))
    hoy = datetime.now(UTC).astimezone(reporte_semanal.LA_PAZ).date()
    try:
        return reporte_semanal.resolver_rango(semana, desde, hasta, hoy)
    except RangoInvalido as exc:
        raise HTTPException(422, error_detail(str(exc), None)) from None


@router.get("/semanal")
def reporte_json(
    db: AsignacionDb,
    semana: str | None = None,
    desde: date | None = None,
    hasta: date | None = None,
) -> Json:
    return reporte_semanal.generar(db, _rango(db, semana, desde, hasta))


@router.get("/semanal.pdf")
def reporte_pdf(
    db: AsignacionDb,
    semana: str | None = None,
    desde: date | None = None,
    hasta: date | None = None,
) -> Response:
    rango = _rango(db, semana, desde, hasta)
    pdf = reporte_semanal_pdf.generar(reporte_semanal.generar(db, rango))
    nombre = reporte_semanal_pdf.nombre_archivo(rango.semana)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{nombre}"',
            "Cache-Control": "private, no-store",
        },
    )

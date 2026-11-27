"""Auditoría de cambios esenciales: módulo `auditoria` (Jefe o con dashboard)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from app.core.security import require_staff
from app.db.session import DbSession
from app.models.auditoria import AuditoriaCambio
from app.services.permisos import require_modulo

# An Invitado (still waiting for access) gets nothing from Soporte.
router = APIRouter(
    prefix="/api/auditoria", tags=["auditoria"], dependencies=[Depends(require_staff)]
)


@router.get("", dependencies=[require_modulo("auditoria", "ver")])
def listar(
    db: DbSession,
    limite: int = Query(default=200, ge=1, le=1000),
    entidad: str | None = Query(default=None, max_length=50),
    accion: str | None = Query(default=None, max_length=50),
) -> list[dict[str, object]]:
    """Latest changes. Rows done by a developer account are always listed, marked
    with `es_developer`, so the access is never invisible."""
    q = select(AuditoriaCambio).order_by(
        AuditoriaCambio.fecha.desc(), AuditoriaCambio.id.desc()
    )
    if entidad:
        q = q.where(AuditoriaCambio.entidad == entidad)
    if accion:
        q = q.where(AuditoriaCambio.accion == accion)
    filas = db.scalars(q.limit(limite)).all()
    return [
        {
            "id": r.id,
            "fecha": r.fecha.isoformat(),
            "usuario_email": r.usuario_email,
            "usuario_nombre": r.usuario_nombre,
            "rol": r.rol,
            "accion": r.accion,
            "entidad": r.entidad,
            "entidad_id": r.entidad_id,
            "detalle": r.detalle,
            "es_developer": r.es_developer,
        }
        for r in filas
    ]

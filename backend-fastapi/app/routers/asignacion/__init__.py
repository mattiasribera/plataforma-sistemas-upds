"""Asignacion module (ex ASIGNACION_DE-HORARIOS, Postgres schema `horarios`).

The prefix is `/api/asignacion` because `/api/horarios` already serves the
technicians' work schedules.
"""

from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from app.core.errors import forbidden
from app.core.security import CurrentUser
from app.core.ver_como import es_developer_real, ver_como_de
from app.db.asignacion import AsignacionDb
from app.routers.asignacion import (
    actas,
    activos,
    auditoria_catalogos,
    avisos,
    catalogos,
    checklist,
    checklist_borrador,
    competencia,
    dashboards,
    ficha_pc,
    guias,
    horarios_academicos,
    insumos,
    mantenimiento,
    mi_turno,
    objetos_perdidos,
    ocupacion,
    operacion,
    permisos,
    prestamos,
    reporte_semanal,
    reportes,
    sabados,
    software,
    suplencias,
    tablero,
    turnos,
    usuarios,
    vencimientos,
)
from app.services.permisos import (
    Nivel,
    excepciones_de,
    permisos_base_de,
    permisos_de,
    permisos_roles_de,
)

router = APIRouter(prefix="/api/asignacion", tags=["asignacion"])
router.include_router(catalogos.router)
router.include_router(horarios_academicos.router)
router.include_router(ocupacion.router)
router.include_router(turnos.router)
router.include_router(sabados.router)
router.include_router(reportes.router)
router.include_router(reporte_semanal.router)
router.include_router(operacion.router)
router.include_router(objetos_perdidos.router)
router.include_router(dashboards.router)
router.include_router(competencia.router)
router.include_router(tablero.router)
router.include_router(software.router)
router.include_router(ficha_pc.router)
router.include_router(mi_turno.router)
# Before checklist.router: /lab-checklists/borrador is not a checklist id
router.include_router(checklist_borrador.router)
router.include_router(checklist.router)
router.include_router(guias.router)
router.include_router(avisos.router)
router.include_router(auditoria_catalogos.router)
router.include_router(usuarios.router)
router.include_router(permisos.router)
router.include_router(vencimientos.router)
router.include_router(prestamos.router)
router.include_router(suplencias.router)
router.include_router(activos.router)
router.include_router(insumos.router)
router.include_router(actas.router)
router.include_router(mantenimiento.router)


class PerfilOut(BaseModel):
    usuario_id: int
    perfil_id: UUID
    nombre_completo: str
    correo: str
    rol: str | None
    # Soporte role (Usuarios.Role): the role model of the Angular app.
    role: str
    # Usuarios.CanViewDashboard: with the Jefe role it forms `is_privileged`,
    # which gates reports and the audit trail; Angular mirrors it in menu/guards.
    can_view_dashboard: bool
    activo: bool
    turno_habitual: str | None
    sabado_rotativo: bool
    # Effective level per screen module (role default + per-user override).
    permisos: dict[str, Nivel]
    # Modules granted by a per-user exception: shown in the sidebar despite the role focus.
    excepciones: list[str]
    # Email of the linked Google account (null = not linked), for "Cuenta de Google".
    google_email: str | None = None
    # Developer flag: `permisos` is then full; `permisos_base` is what the role alone
    # gives, for the sidebar's plain view (empty for everyone else).
    es_developer: bool = False
    permisos_base: dict[str, Nivel] = {}
    # Developer only: the default levels of every perfiles rol, for the UI-only
    # "Ver como" view (the API keeps the developer's access).
    permisos_roles: dict[str, dict[str, Nivel]] = {}
    # QA "Ver como" mode (X-Ver-Como): the simulated Soporte role, else None.
    # `role`/`rol`/`permisos` are then the simulated role's.
    ver_como: str | None = None


# Resolved through the session context, not by usuario_id, so the response also
# proves that fn_usuario_actual()/fn_rol_actual() see the requesting user.
_ME = text(
    """
    select p.id, p.nombre_completo, p.correo, horarios.fn_rol_actual() as rol,
           u."Role" as role, p.activo, p.turno_habitual, p.sabado_rotativo
      from horarios.perfiles p
      join "Usuarios" u on u."Id" = p.usuario_id
     where p.id = horarios.fn_usuario_actual()
    """
)


@router.get("/me", response_model=PerfilOut)
def me(user: CurrentUser, db: AsignacionDb) -> PerfilOut:
    row = db.execute(_ME).one_or_none()
    if row is None:
        raise forbidden("Sin perfil de asignacion")
    return PerfilOut(
        usuario_id=user.id,
        perfil_id=row.id,
        nombre_completo=row.nombre_completo,
        correo=row.correo,
        rol=row.rol,
        role=user.role,
        can_view_dashboard=user.can_view_dashboard,
        activo=row.activo,
        turno_habitual=row.turno_habitual,
        sabado_rotativo=row.sabado_rotativo,
        permisos=permisos_de(db, user),
        excepciones=excepciones_de(db, user),
        google_email=user.google_email,
        es_developer=es_developer_real(user),
        permisos_base=permisos_base_de(db, user),
        permisos_roles=permisos_roles_de(db, user),
        ver_como=ver_como_de(user),
    )

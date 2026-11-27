"""Dashboards of the asignacion module: the SQL functions horarios.fn_dashboard_*.

Each function takes `(p_desde date, p_hasta date)`, checks
fn_puede_gestionar_auxiliares (the Software dashboard, migration 0058: `equipo`
editar OR `software` editar) and the range itself, and returns one jsonb
object. The API checks both first (403/422); a SQL rejection that still happens
(e.g. fn_dashboard_operacion counts the range inclusively) maps to the same
HTTP errors as any other DB error of the module.
"""

from enum import StrEnum
from typing import Any

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.schemas.asignacion_dashboards import FiltroLaboratorios, RangoDashboard
from app.services.asignacion.sql import Permission, http_error_from_db, require
from app.services.permisos import require_nivel


class Dashboard(StrEnum):
    """Whitelisted dashboards (value = suffix of horarios.fn_dashboard_<value>)."""

    OPERACION = "operacion"
    USO = "uso"
    DETALLE = "detalle"
    FALLAS = "fallas"
    SOFTWARE = "software"


_SQL = {
    d: text(f"select horarios.fn_dashboard_{d.value}(:desde, :hasta)")
    for d in Dashboard
}
_SQL_LABORATORIOS = text(
    "select horarios.fn_dashboard_laboratorios(:desde, :hasta, :turno, :ambiente_id)"
)


def obtener(db: Session, dashboard: Dashboard, rango: RangoDashboard) -> Any:
    """Run the dashboard function for the requesting user and return its JSON."""
    software = dashboard is Dashboard.SOFTWARE
    if software:
        # Jefe and Encargado: whoever manages the team or the software catalogue
        require_nivel(db, "equipo", "editar", "software")
    params = {"desde": rango.desde, "hasta": rango.hasta}
    return _ejecutar(db, _SQL[dashboard], params, gestion=not software)


def obtener_laboratorios(db: Session, filtro: FiltroLaboratorios) -> Any:
    """fn_dashboard_laboratorios: per lab x tipo/turno, optional turno/lab filter."""
    return _ejecutar(db, _SQL_LABORATORIOS, filtro.model_dump())


def _ejecutar(db: Session, sql: Any, params: dict[str, Any], gestion: bool = True) -> Any:
    """`gestion`: check fn_puede_gestionar_auxiliares first (403); the caller checked otherwise."""
    if gestion:
        require(db, Permission.GESTIONAR_AUXILIARES)
    try:
        return db.execute(sql, params).scalar_one()
    except DBAPIError as exc:
        db.rollback()
        mapped = http_error_from_db(exc)
        if mapped is None:
            raise
        raise mapped from None

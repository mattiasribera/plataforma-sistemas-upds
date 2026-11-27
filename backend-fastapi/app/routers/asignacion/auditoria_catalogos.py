"""Audit trail of catalog edits (mejoras-operacion T4, migration 0041).

The rows are written by the generic trigger `fn_trg_auditar_catalogo` on every
catalog table, so this router only reads them. Same permission as the Soporte
audit (`/api/auditoria`): module `auditoria` ver (Jefe or dashboard users).
Dates filter on the La Paz calendar day, both ends included.
"""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query
from sqlalchemy import text

from app.core.security import CurrentUser
from app.db.asignacion import AsignacionDb
from app.services.asignacion.sql import rows
from app.services.permisos import require_nivel

router = APIRouter()

TablaAuditada = Literal[
    "carreras",
    "materias",
    "docentes",
    "docente_carreras",
    "docente_materias",
    "ambientes",
    "ambiente_pcs",
    "feriados",
    "software",
    "ambiente_software",
    "plantillas_atencion",
    "checklist_items",
    "guias",
    "horarios_turno",
    "vencimientos",
]

_FILTRO = """
     where (cast(:tabla as text) is null or tabla = :tabla)
       and (cast(:registro as text) is null or registro = :registro)
       and (cast(:actor as uuid) is null or actor_id = :actor)
       and (cast(:desde as date) is null
            or (creado_en at time zone 'America/La_Paz')::date >= :desde)
       and (cast(:hasta as date) is null
            or (creado_en at time zone 'America/La_Paz')::date <= :hasta)
"""


@router.get("/auditoria-catalogos")
def listar_auditoria_catalogos(
    db: AsignacionDb,
    user: CurrentUser,
    tabla: TablaAuditada | None = None,
    registro: Annotated[str | None, Query(max_length=100)] = None,
    actor: UUID | None = None,
    desde: date | None = None,
    hasta: date | None = None,
    pagina: Annotated[int, Query(ge=1)] = 1,
    por_pagina: Annotated[int, Query(ge=1, le=200)] = 50,
) -> dict:
    """Catalog edits, newest first, with the total for the paginator."""
    require_nivel(db, "auditoria", "ver")
    params = {
        "tabla": tabla,
        "registro": registro or None,
        "actor": actor,
        "desde": desde,
        "hasta": hasta,
    }
    total = db.execute(
        text(f"select count(*) from horarios.auditoria_catalogos {_FILTRO}"), params
    ).scalar_one()
    filas = rows(
        db,
        text(
            f"""
            select id, tabla, registro, etiqueta, accion, actor_id, actor_nombre,
                   antes, despues, creado_en
              from horarios.auditoria_catalogos
              {_FILTRO}
             order by creado_en desc, id desc
             limit :limite offset :offset
            """
        ),
        {**params, "limite": por_pagina, "offset": (pagina - 1) * por_pagina},
    )
    return {"total": total, "filas": [dict(f) for f in filas]}


@router.get("/auditoria-catalogos/actores")
def actores_auditoria_catalogos(db: AsignacionDb, user: CurrentUser) -> list[dict]:
    """People who appear in the trail (for the "Quién" filter)."""
    require_nivel(db, "auditoria", "ver")
    sql = text(
        """
        select distinct on (actor_id) actor_id as id, actor_nombre as nombre
          from horarios.auditoria_catalogos
         where actor_id is not null
         order by actor_id, creado_en desc
        """
    )
    actores = [{"id": str(r["id"]), "nombre": r["nombre"]} for r in rows(db, sql)]
    return sorted(actores, key=lambda a: (a["nombre"] or "").lower())

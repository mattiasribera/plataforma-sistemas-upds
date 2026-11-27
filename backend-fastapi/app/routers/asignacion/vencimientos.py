"""Expirations tracking: licences, certificates, warranties, contracts, domains.

Permissions: module `vencimientos` (migration 0043); reads need `ver`, every
write `editar` (by default only the Jefe). Days left and the urgency bucket
(vencido / en_7 / en_15 / en_30 / mas_adelante) come from SQL
(fn_dias_para_vencer, La Paz date) so the list, the summary and the bell
warnings (fn_avisar_vencimientos, called from `/avisos`) always agree.
Changes are audited by the catalogue trigger (auditoria_catalogos). An item may
name the office asset it covers (`activo_id`, migration 0050; FK, SET NULL).
"""

from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion_vencimientos import (
    RenovacionIn,
    TipoVencimiento,
    VencimientoIn,
)
from app.services.asignacion.sql import error_detail, not_found, rows, writing
from app.services.permisos import require_nivel

router = APIRouter()

MODULO = "vencimientos"
TRAMOS_PROXIMOS = ("vencido", "en_7", "en_15", "en_30")


def _plano(expr: str) -> str:
    """Lower case without Spanish accents (no unaccent extension installed)."""
    return f"translate(lower({expr}), 'áéíóúüñ', 'aeiouun')"


_ITEM = """
    select v.id, v.tipo, v.nombre, v.proveedor, v.fecha_vencimiento,
           v.renovacion_automatica, v.costo, v.moneda, v.responsable_id,
           u."DisplayName" as responsable, v.ambiente_id, am.codigo as ambiente,
           v.activo_id, ac.codigo_activo as activo_codigo,
           v.notas, v.archivado, v.creado_en, v.actualizado_en,
           d.dias as dias_restantes, horarios.fn_tramo_vencimiento(d.dias) as tramo,
           (select count(*) from horarios.vencimientos_renovaciones r
             where r.vencimiento_id = v.id) as total_renovaciones
      from horarios.vencimientos v
      cross join lateral (select horarios.fn_dias_para_vencer(v.fecha_vencimiento) as dias) d
      left join "Usuarios" u on u."Id" = v.responsable_id
      left join horarios.ambientes am on am.id = v.ambiente_id
      left join horarios.activos ac on ac.id = v.activo_id
"""

_RENOVACIONES = text(
    """
    select r.id, r.fecha_anterior, r.fecha_nueva, r.costo, r.nota,
           p.nombre_completo as renovado_por, r.renovado_en
      from horarios.vencimientos_renovaciones r
      left join horarios.perfiles p on p.id = r.renovado_por
     where r.vencimiento_id = :id
     order by r.renovado_en desc, r.id desc
    """
)


_CERRAR_AVISOS = text(
    """
    update horarios.avisos set leido = true
     where tipo = 'vencimiento' and enlace = '/vencimientos?id=' || :id and not leido
    """
)
_OLVIDAR_AVISADOS = text(
    "delete from horarios.vencimientos_avisados where vencimiento_id = :id"
)


def _cerrar_avisos(db: Session, vencimiento_id: int) -> None:
    """Mark the item's bell warnings read for every user and forget which windows
    were warned, so the next cycle (new date, unarchived item) warns again.
    Runs inside the caller's write transaction."""
    params = {"id": vencimiento_id}
    db.execute(_CERRAR_AVISOS, params)
    db.execute(_OLVIDAR_AVISADOS, params)


def _item(db: Session, vencimiento_id: int) -> dict:
    found = rows(db, text(f"{_ITEM} where v.id = :id"), {"id": vencimiento_id})
    if not found:
        raise not_found()
    item = dict(found[0])
    item["renovaciones"] = [
        dict(r) for r in rows(db, _RENOVACIONES, {"id": vencimiento_id})
    ]
    return item


@router.get("/vencimientos")
def listar_vencimientos(
    db: AsignacionDb,
    tipo: TipoVencimiento | None = None,
    estado: Literal["activo", "archivado", "todos"] = "activo",
    q: Annotated[str | None, Query(max_length=100)] = None,
) -> list[dict]:
    """Items by expiry date; `q` matches nombre, proveedor and notas (all words)."""
    require_nivel(db, MODULO, "ver")
    palabras = (q or "").split()[:8]
    texto = _plano(
        "v.nombre || ' ' || coalesce(v.proveedor, '') || ' ' || coalesce(v.notas, '')"
    )
    filtros = [
        f" and {texto} like '%' || {_plano(f':p{i}')} || '%'"
        for i in range(len(palabras))
    ]
    sql = text(
        f"""
        {_ITEM}
         where (:estado = 'todos' or v.archivado = (:estado = 'archivado'))
           and (cast(:tipo as text) is null or v.tipo = :tipo)
           {"".join(filtros)}
         order by v.fecha_vencimiento, v.nombre, v.id
        """
    )
    params = {
        "estado": estado,
        "tipo": tipo,
        **{f"p{i}": p for i, p in enumerate(palabras)},
    }
    return [dict(r) for r in rows(db, sql, params)]


@router.get("/vencimientos/proximos")
def proximos_vencimientos(
    db: AsignacionDb,
    dias: Annotated[int, Query(ge=0, le=365)] = 30,
    limite: Annotated[int, Query(ge=1, le=50)] = 5,
) -> dict:
    """Summary for the Centro de control: active items per bucket (up to 30
    days) and the next `limite` items expiring within `dias` (today included)."""
    require_nivel(db, MODULO, "ver")
    conteo = dict.fromkeys(TRAMOS_PROXIMOS, 0)
    sql = text(
        """
        select horarios.fn_tramo_vencimiento(horarios.fn_dias_para_vencer(fecha_vencimiento))
                 as tramo, count(*) as total
          from horarios.vencimientos
         where not archivado
         group by 1
        """
    )
    for fila in db.execute(sql):
        if fila.tramo in conteo:
            conteo[fila.tramo] = fila.total
    items = rows(
        db,
        text(
            f"""
            {_ITEM}
             where not v.archivado and d.dias between 0 and :dias
             order by v.fecha_vencimiento, v.nombre, v.id
             limit :limite
            """
        ),
        {"dias": dias, "limite": limite},
    )
    return {"conteo": conteo, "items": [dict(r) for r in items]}


@router.get("/vencimientos/responsables")
def listar_responsables(db: AsignacionDb) -> list[dict]:
    """Active users that can be named responsible for an item."""
    require_nivel(db, MODULO, "ver")
    sql = text(
        """
        select "Id" as id, "DisplayName" as nombre from "Usuarios"
         where "Activo" order by "DisplayName", "Id"
        """
    )
    return [dict(r) for r in rows(db, sql)]


@router.get("/vencimientos/{vencimiento_id}")
def ver_vencimiento(vencimiento_id: int, db: AsignacionDb) -> dict:
    require_nivel(db, MODULO, "ver")
    return _item(db, vencimiento_id)


_COLUMNAS = (
    "tipo",
    "nombre",
    "proveedor",
    "fecha_vencimiento",
    "renovacion_automatica",
    "costo",
    "moneda",
    "responsable_id",
    "ambiente_id",
    "activo_id",
    "notas",
)


@router.post("/vencimientos", status_code=201)
def crear_vencimiento(body: VencimientoIn, db: AsignacionDb) -> dict:
    require_nivel(db, MODULO, "editar")
    sql = text(
        f"insert into horarios.vencimientos ({', '.join(_COLUMNAS)})"
        f" values ({', '.join(f':{c}' for c in _COLUMNAS)}) returning id"
    )
    with writing(db):
        vencimiento_id = db.execute(sql, body.model_dump()).scalar_one()
    return _item(db, vencimiento_id)


@router.put("/vencimientos/{vencimiento_id}")
def actualizar_vencimiento(
    vencimiento_id: int, body: VencimientoIn, db: AsignacionDb
) -> dict:
    require_nivel(db, MODULO, "editar")
    sql = text(
        f"update horarios.vencimientos set {', '.join(f'{c} = :{c}' for c in _COLUMNAS)}"
        " where id = :id returning id"
    )
    with writing(db):
        anterior = db.execute(
            text(
                "select fecha_vencimiento from horarios.vencimientos"
                " where id = :id for update"
            ),
            {"id": vencimiento_id},
        ).scalar()
        if anterior is None:
            raise not_found()
        db.execute(sql, {**body.model_dump(), "id": vencimiento_id})
        # Only a new expiry date makes the earlier warnings stale
        if anterior != body.fecha_vencimiento:
            _cerrar_avisos(db, vencimiento_id)
    return _item(db, vencimiento_id)


@router.post("/vencimientos/{vencimiento_id}/renovar")
def renovar_vencimiento(
    vencimiento_id: int, body: RenovacionIn, db: AsignacionDb
) -> dict:
    """Move the expiry date forward and keep the previous one in the history;
    a cost given here becomes the item's current cost."""
    require_nivel(db, MODULO, "editar")
    with writing(db):
        anterior = db.execute(
            text(
                "select fecha_vencimiento from horarios.vencimientos"
                " where id = :id for update"
            ),
            {"id": vencimiento_id},
        ).scalar()
        if anterior is None:
            raise not_found()
        if body.fecha_nueva <= anterior:
            raise HTTPException(
                422,
                error_detail(
                    "La nueva fecha debe ser posterior al vencimiento actual.", None
                ),
            )
        params = {"id": vencimiento_id, **body.model_dump()}
        db.execute(
            text(
                "insert into horarios.vencimientos_renovaciones"
                " (vencimiento_id, fecha_anterior, fecha_nueva, costo, nota)"
                " select id, fecha_vencimiento, :fecha_nueva, :costo, :nota"
                " from horarios.vencimientos where id = :id"
            ),
            params,
        )
        db.execute(
            text(
                "update horarios.vencimientos set fecha_vencimiento = :fecha_nueva,"
                " costo = coalesce(:costo, costo) where id = :id"
            ),
            params,
        )
        _cerrar_avisos(db, vencimiento_id)
    return _item(db, vencimiento_id)


def _archivar(db: Session, vencimiento_id: int, archivado: bool) -> dict:
    require_nivel(db, MODULO, "editar")
    sql = text(
        "update horarios.vencimientos set archivado = :a where id = :id returning id"
    )
    with writing(db):
        if db.execute(sql, {"a": archivado, "id": vencimiento_id}).first() is None:
            raise not_found()
        if archivado:
            _cerrar_avisos(db, vencimiento_id)
    return _item(db, vencimiento_id)


@router.post("/vencimientos/{vencimiento_id}/archivar")
def archivar_vencimiento(vencimiento_id: int, db: AsignacionDb) -> dict:
    return _archivar(db, vencimiento_id, True)


@router.post("/vencimientos/{vencimiento_id}/desarchivar")
def desarchivar_vencimiento(vencimiento_id: int, db: AsignacionDb) -> dict:
    return _archivar(db, vencimiento_id, False)


@router.delete("/vencimientos/{vencimiento_id}", status_code=204)
def eliminar_vencimiento(vencimiento_id: int, db: AsignacionDb) -> Response:
    """Delete an item without renewals (with history it can only be archived)."""
    require_nivel(db, MODULO, "editar")
    with writing(db):
        renovado = db.execute(
            text(
                "select exists (select 1 from horarios.vencimientos_renovaciones"
                " where vencimiento_id = :id)"
            ),
            {"id": vencimiento_id},
        ).scalar()
        if renovado:
            raise HTTPException(
                409,
                error_detail(
                    "Tiene renovaciones registradas: archívalo en lugar de eliminarlo.",
                    None,
                ),
            )
        _cerrar_avisos(db, vencimiento_id)
        borrado = db.execute(
            text("delete from horarios.vencimientos where id = :id returning 1"),
            {"id": vencimiento_id},
        ).first()
        if borrado is None:
            raise not_found()
    return Response(status_code=204)

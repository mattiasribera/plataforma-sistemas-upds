"""Preventive maintenance plans (feature mantenimiento-preventivo, migration 0057).

A plan targets a lab (`laboratorio`: module `laboratorios`) or an office asset
(`activo`: module `inventario`); reading needs `ver` of that module, managing a plan
or registering a maintenance `editar`. The list only returns the objetivos the reader
may see. Due date, days left and the semáforo (verde > 7, amarillo 0..7, rojo < 0)
come from SQL (fn_mantenimiento_proximo, fn_dias_para_vencer, La Paz date) so the
list and the bell (fn_avisar_mantenimiento_vencido, run from `/avisos`) agree.

Registros also come from resolved lab `preventivo` tickets (DB trigger
trg_atenciones_mantenimiento); the plan's `ultimo_en` is kept by a trigger too.
"""

from typing import Annotated, cast

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion.mantenimiento import (
    ObjetivoMantenimiento,
    PlanIn,
    RegistroIn,
    Semaforo,
)
from app.services.asignacion.sql import (
    FORBIDDEN_MESSAGE,
    error_detail,
    not_found,
    rows,
    writing,
)
from app.services.permisos import Nivel, puede_sesion

router = APIRouter(prefix="/mantenimiento")

MODULOS: dict[str, str] = {"laboratorio": "laboratorios", "activo": "inventario"}

_PLAN = """
    select p.id, p.objetivo, p.ambiente_id, am.codigo as ambiente_codigo,
           p.activo_id, ac.codigo_activo as activo_codigo,
           p.titulo, p.descripcion, p.frecuencia_dias, p.activo, p.ultimo_en,
           x.proximo, d.dias as dias_restantes,
           case when p.ultimo_en is not null then -horarios.fn_dias_para_vencer(
                  (p.ultimo_en at time zone 'America/La_Paz')::date) end as dias_desde,
           horarios.fn_mantenimiento_semaforo(d.dias) as semaforo,
           p.creado_por, u."DisplayName" as creado_por_nombre,
           p.created_at, p.updated_at,
           (select count(*) from horarios.mantenimiento_registros r
             where r.plan_id = p.id) as total_registros
      from horarios.mantenimiento_planes p
      cross join lateral (select horarios.fn_mantenimiento_proximo(
                                   p.ultimo_en, p.created_at, p.frecuencia_dias) as proximo) x
      cross join lateral (select horarios.fn_dias_para_vencer(x.proximo) as dias) d
      left join horarios.ambientes am on am.id = p.ambiente_id
      left join horarios.activos ac on ac.id = p.activo_id
      left join "Usuarios" u on u."Id" = p.creado_por
"""

_REGISTRO = """
    select r.id, r.plan_id, r.realizado_en, r.notas, r.usuario_id,
           u."DisplayName" as usuario, r.atencion_id, r.created_at
      from horarios.mantenimiento_registros r
      left join "Usuarios" u on u."Id" = r.usuario_id
"""
_REGISTROS = text(
    f"{_REGISTRO} where r.plan_id = :id order by r.realizado_en desc, r.id desc limit :limite"
)

_USUARIO_SESION = """(select case when s ~ '^[0-9]{1,9}$' then s::integer end
      from (select current_setting('app.usuario_id', true) as s) v)"""

_COLUMNAS = (
    "objetivo",
    "ambiente_id",
    "activo_id",
    "titulo",
    "descripcion",
    "frecuencia_dias",
    "activo",
)


def _prohibido() -> HTTPException:
    return HTTPException(403, error_detail(FORBIDDEN_MESSAGE, "42501"))


def _exigir(db: Session, objetivo: str, nivel: Nivel) -> None:
    if not puede_sesion(db, MODULOS[objetivo], nivel):
        raise _prohibido()


def _objetivo(db: Session, plan_id: int) -> str:
    objetivo = cast(
        str | None,
        db.execute(
            text("select objetivo from horarios.mantenimiento_planes where id = :id"),
            {"id": plan_id},
        ).scalar(),
    )
    if objetivo is None:
        raise not_found()
    return objetivo


def _plan(db: Session, plan_id: int) -> dict[str, object]:
    found = rows(db, text(f"{_PLAN} where p.id = :id"), {"id": plan_id})
    if not found:
        raise not_found()
    return dict(found[0])


def _validar_destino(db: Session, body: PlanIn) -> None:
    """422 in Spanish when the lab or the asset does not exist (instead of a 409 FK)."""
    if body.objetivo == "laboratorio":
        sql, mensaje = "select 1 from horarios.ambientes where id = :id", "El laboratorio no existe."
        destino = body.ambiente_id
    else:
        sql, mensaje = "select 1 from horarios.activos where id = :id", "El activo no existe."
        destino = body.activo_id
    if db.execute(text(sql), {"id": destino}).first() is None:
        raise HTTPException(422, error_detail(mensaje, None))


@router.get("/planes")
def listar_planes(
    db: AsignacionDb,
    objetivo: ObjetivoMantenimiento | None = None,
    ambiente_id: int | None = None,
    activo_id: int | None = None,
    semaforo: Semaforo | None = None,
    activo: bool | None = None,
    limite: Annotated[int, Query(ge=1, le=500)] = 200,
) -> list[dict[str, object]]:
    """Plans by due date; without `objetivo`, only those the reader may see."""
    if objetivo is not None:
        _exigir(db, objetivo, "ver")
        visibles = [objetivo]
    else:
        visibles = [o for o, m in MODULOS.items() if puede_sesion(db, m, "ver")]
        if not visibles:
            raise _prohibido()
    sql = text(
        f"""
        select * from ({_PLAN}) q
         where q.objetivo = any(:visibles)
           and (cast(:ambiente as bigint) is null or q.ambiente_id = :ambiente)
           and (cast(:activo_id as bigint) is null or q.activo_id = :activo_id)
           and (cast(:semaforo as text) is null or q.semaforo = :semaforo)
           and (cast(:activo as boolean) is null or q.activo = :activo)
         order by q.activo desc, q.proximo, q.titulo, q.id
         limit :limite
        """
    )
    params = {
        "visibles": visibles,
        "ambiente": ambiente_id,
        "activo_id": activo_id,
        "semaforo": semaforo,
        "activo": activo,
        "limite": limite,
    }
    return [dict(r) for r in rows(db, sql, params)]


@router.get("/planes/{plan_id}")
def ver_plan(plan_id: int, db: AsignacionDb) -> dict[str, object]:
    _exigir(db, _objetivo(db, plan_id), "ver")
    return _plan(db, plan_id)


@router.post("/planes", status_code=201)
def crear_plan(body: PlanIn, db: AsignacionDb) -> dict[str, object]:
    _exigir(db, body.objetivo, "editar")
    _validar_destino(db, body)
    sql = text(
        f"insert into horarios.mantenimiento_planes ({', '.join(_COLUMNAS)}, creado_por)"
        + f" values ({', '.join(f':{c}' for c in _COLUMNAS)}, {_USUARIO_SESION})"
        + " returning id"
    )
    with writing(db):
        plan_id = cast(int, db.execute(sql, body.model_dump()).scalar_one())
    return _plan(db, plan_id)


@router.put("/planes/{plan_id}")
def actualizar_plan(plan_id: int, body: PlanIn, db: AsignacionDb) -> dict[str, object]:
    """Moving a plan to another objetivo needs `editar` on both modules."""
    _exigir(db, _objetivo(db, plan_id), "editar")
    _exigir(db, body.objetivo, "editar")
    _validar_destino(db, body)
    sql = text(
        "update horarios.mantenimiento_planes set "
        + ", ".join(f"{c} = :{c}" for c in _COLUMNAS)
        + " where id = :id returning id"
    )
    with writing(db):
        if db.execute(sql, {**body.model_dump(), "id": plan_id}).first() is None:
            raise not_found()
    return _plan(db, plan_id)


@router.delete("/planes/{plan_id}", status_code=204)
def eliminar_plan(plan_id: int, db: AsignacionDb) -> Response:
    """Delete the plan with its registros; its bell avisos are removed too."""
    _exigir(db, _objetivo(db, plan_id), "editar")
    with writing(db):
        _ = db.execute(
            text(
                "delete from horarios.avisos where tipo = 'mantenimiento_vencido'"
                + " and enlace = '/mantenimiento?plan=' || :id"
            ),
            {"id": plan_id},
        )
        _ = db.execute(
            text("delete from horarios.mantenimiento_planes where id = :id"), {"id": plan_id}
        )
    return Response(status_code=204)


@router.get("/planes/{plan_id}/registros")
def listar_registros(
    plan_id: int,
    db: AsignacionDb,
    limite: Annotated[int, Query(ge=1, le=200)] = 50,
) -> list[dict[str, object]]:
    """The plan's registros, newest first (`atencion_id` = preventivo ticket)."""
    _exigir(db, _objetivo(db, plan_id), "ver")
    return [dict(r) for r in rows(db, _REGISTROS, {"id": plan_id, "limite": limite})]


@router.post("/planes/{plan_id}/registros", status_code=201)
def registrar_mantenimiento(plan_id: int, body: RegistroIn, db: AsignacionDb) -> dict[str, object]:
    """Register a maintenance done now by the requester (moves the due date)."""
    _exigir(db, _objetivo(db, plan_id), "editar")
    sql = text(
        "insert into horarios.mantenimiento_registros (plan_id, notas, usuario_id)"
        + f" values (:id, :notas, {_USUARIO_SESION}) returning id"
    )
    with writing(db):
        registro_id = cast(int, db.execute(sql, {"id": plan_id, "notas": body.notas}).scalar_one())
    return dict(rows(db, text(f"{_REGISTRO} where r.id = :id"), {"id": registro_id})[0])

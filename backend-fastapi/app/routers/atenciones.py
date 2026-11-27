"""Paridad de AtencionesController .NET (S3). Identidad temporal X-User-Id (RN-S3-01)."""

import calendar
from collections.abc import Mapping
from datetime import UTC, date, datetime
from typing import Annotated, Any, Literal, TypedDict
from typing import cast as type_cast

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy import (
    ColumnElement,
    Date,
    case,
    cast,
    extract,
    func,
    or_,
    select,
    text,
)

from app.core.errors import bad_request, conflict, forbidden, not_found, unauthorized
from app.core.security import CurrentUser, require_staff
from app.db.session import DbSession
from app.models.area import Area
from app.models.atencion import Atencion
from app.models.grupo import Grupo
from app.models.grupo_padre import GrupoPadre
from app.models.usuario import Usuario
from app.schemas.atencion import (
    AsignarIn,
    AtencionBatchIn,
    AtencionBatchOut,
    AtencionCreate,
    AtencionOut,
    AtencionPendienteOut,
    AtencionUpdate,
    CategoriaMes,
    DevolverIn,
    DiaTotal,
    FlujoSankey,
    JerarquiaAtencionIn,
    NodoConteo,
    PaginaAtencionesOut,
    PendientesAsignado,
    PorArea,
    PorCategoria,
    PorMedio,
    PorMes,
    PorTecnico,
    ResolverIn,
    StatsOut,
    TecnicoCategoria,
    TecnicoFuera,
    TipoSolicitante,
)
from app.services import insumos
from app.services import panel_soporte as panel
from app.services.atenciones_pendientes import hoy_la_paz, resuelta_en_para
from app.services.auditoria import registrar
from app.services.categorias import CATEGORIAS_VALIDAS, normalizar_categoria
from app.services.csv_import import parse_csv
from app.services.horarios import LA_PAZ, esta_fuera_de_horario, horario_del_dia
from app.services.permisos import puede, require_modulo
from app.services.puente_lab_soporte import cerrar_lab_desde_soporte, devolver
from app.services.semaforo_pendientes import RANGO, Semaforo, edad_minutos, semaforo

# An Invitado (still waiting for access) gets nothing from Soporte.
router = APIRouter(
    prefix="/api/atenciones", tags=["atenciones"], dependencies=[Depends(require_staff)]
)


def _nombres(
    db: DbSession, atenciones: list[Atencion]
) -> tuple[dict[int, str], dict[int, str], dict[int, str], dict[int, str]]:
    uids = {a.usuario_id for a in atenciones}
    for a in atenciones:
        uids |= {
            u
            for u in (a.colaborador_id, a.asignado_a_id, a.resuelta_por_id)
            if u is not None
        }
    usuarios = (
        db.scalars(select(Usuario).where(Usuario.id.in_(uids))).all() if uids else []
    )
    nombres_u = {u.id: u.display_name for u in usuarios}
    gpids = {a.grupo_padre_id for a in atenciones if a.grupo_padre_id is not None}
    grupos_p = (
        db.scalars(select(GrupoPadre).where(GrupoPadre.id.in_(gpids))).all()
        if gpids
        else []
    )
    nombres_gp = {g.id: g.nombre for g in grupos_p}
    gids = {a.grupo_id for a in atenciones if a.grupo_id is not None}
    grupos = db.scalars(select(Grupo).where(Grupo.id.in_(gids))).all() if gids else []
    nombres_g = {g.id: g.nombre for g in grupos}
    aids = {a.area_id for a in atenciones if a.area_id is not None}
    areas = db.scalars(select(Area).where(Area.id.in_(aids))).all() if aids else []
    nombres_a = {a.id: a.nombre for a in areas}
    return nombres_u, nombres_gp, nombres_g, nombres_a


_INSUMOS_USADOS = text(
    """
    select m.atencion_id, m.insumo_id, i.codigo, i.nombre, i.unidad, m.cantidad
      from horarios.insumos_movimientos m
      join horarios.insumos i on i.id = m.insumo_id
     where m.atencion_id = any(:ids) and m.tipo_movimiento = 'salida'
     order by m.id
    """
)


def _insumos_usados(
    db: DbSession, atenciones: list[Atencion]
) -> dict[int, list[dict[str, object]]]:
    """Salidas linked to the tickets (0051), one query for the whole list."""
    usados: dict[int, list[dict[str, object]]] = {}
    if not atenciones:
        return usados
    filas = db.execute(_INSUMOS_USADOS, {"ids": [a.id for a in atenciones]}).mappings()
    for fila in filas:
        datos = dict(fila)
        atencion_id = type_cast(int, datos.pop("atencion_id"))
        usados.setdefault(atencion_id, []).append(datos)
    return usados


def _serializar(db: DbSession, atenciones: list[Atencion]) -> list[dict[str, object]]:
    nombres_u, nombres_gp, nombres_g, nombres_a = _nombres(db, atenciones)
    usados = _insumos_usados(db, atenciones)
    out = []
    for a in atenciones:
        colab = (
            nombres_u.get(a.colaborador_id) if a.colaborador_id is not None else None
        )
        out.append(
            {
                "id": a.id,
                "usuario_id": a.usuario_id,
                "usuario_nombre": nombres_u.get(a.usuario_id, ""),
                "area_solicitante": a.area_solicitante,
                "grupo_padre_id": a.grupo_padre_id,
                "grupo_padre_nombre": (
                    nombres_gp.get(a.grupo_padre_id)
                    if a.grupo_padre_id is not None
                    else None
                ),
                "grupo_id": a.grupo_id,
                "grupo_nombre": (
                    nombres_g.get(a.grupo_id) if a.grupo_id is not None else None
                ),
                "area_id": a.area_id,
                "area_nombre": (
                    nombres_a.get(a.area_id) if a.area_id is not None else None
                ),
                "medio_solicitud": a.medio_solicitud,
                "usuario_solicitante": a.usuario_solicitante,
                "categoria": a.categoria,
                "descripcion": a.descripcion,
                "solucion": a.solucion,
                "observaciones": a.observaciones,
                "enlace_apoyo": a.enlace_apoyo,
                "colaborador_id": a.colaborador_id,
                "colaborador_nombre": colab,
                "fecha_registro": a.fecha_registro,
                "fuera_de_turno": a.fuera_de_turno,
                "created_at": a.created_at,
                "estado": a.estado,
                "prioridad": a.prioridad,
                "asignado_a_id": a.asignado_a_id,
                "asignado_a_nombre": (
                    nombres_u.get(a.asignado_a_id)
                    if a.asignado_a_id is not None
                    else None
                ),
                "motivo_pendiente": a.motivo_pendiente,
                "resuelta_en": a.resuelta_en,
                "resuelta_por_id": a.resuelta_por_id,
                "resuelta_por_nombre": (
                    nombres_u.get(a.resuelta_por_id)
                    if a.resuelta_por_id is not None
                    else None
                ),
                "atencion_lab_id": a.atencion_lab_id,
                "numero_tecnico": a.numero_tecnico,
                "activo_id": a.activo_id,
                "guia_id": a.guia_id,
                "insumos_usados": usados.get(a.id, []),
            }
        )
    return out


def _exigir_activo(db: DbSession, activo_id: int | None) -> None:
    """400 unless the linked office asset exists (horarios.activos, 0050)."""
    if activo_id is None:
        return
    existe = db.execute(
        text("select 1 from horarios.activos where id = :id"), {"id": activo_id}
    ).first()
    if existe is None:
        raise bad_request(f"El activo {activo_id} no existe.")


def _exigir_guia(db: DbSession, guia_id: int | None) -> None:
    """400 unless the guide applied exists (horarios.guias, 0056)."""
    if guia_id is None:
        return
    existe = db.execute(
        text("select 1 from horarios.guias where id = :id"), {"id": guia_id}
    ).first()
    if existe is None:
        raise bad_request(f"La guía {guia_id} no existe.")


def _resolver_jerarquia(
    db: DbSession, item: AtencionCreate
) -> tuple[int | None, int | None, int | None, str]:
    gp_id = item.grupo_padre_id
    g_id = item.grupo_id
    ar_id = item.area_id
    legacy = item.area_solicitante.strip()
    if ar_id is not None:
        area = db.get(Area, ar_id)
        if area is None:
            raise bad_request(f"AreaId {ar_id} no existe")
        return area.grupo_padre_id, area.grupo_id, area.id, area.nombre
    if g_id is not None:
        grupo = db.get(Grupo, g_id)
        if grupo is None:
            raise bad_request(f"GrupoId {g_id} no existe")
        return grupo.grupo_padre_id, grupo.id, None, legacy or grupo.nombre
    if legacy:
        area = db.scalars(select(Area).where(Area.nombre == legacy)).first()
        if area is not None:
            return area.grupo_padre_id, area.grupo_id, area.id, legacy
        grupo = db.scalars(select(Grupo).where(Grupo.nombre == legacy)).first()
        if grupo is not None:
            return grupo.grupo_padre_id, grupo.id, None, legacy
        gp = db.scalars(select(GrupoPadre).where(GrupoPadre.nombre == legacy)).first()
        if gp is not None:
            return gp.id, None, None, legacy
    if gp_id is None and not legacy:
        raise bad_request(
            "Debe enviar area_solicitante o grupo_padre_id/grupo_id/area_id"
        )
    if not legacy and gp_id is not None:
        gp = db.get(GrupoPadre, gp_id)
        legacy = gp.nombre if gp is not None else "Desconocido"
    return gp_id, g_id, ar_id, legacy


def _exigir_asignable(db: DbSession, usuario_id: int) -> Usuario:
    """400 unless the user exists, is active and can work Soporte tickets."""
    destino = db.get(Usuario, usuario_id)
    if (
        destino is None
        or not destino.activo
        or not puede(db, destino, "soporte_atenciones", "editar")
    ):
        raise bad_request(
            f"El usuario {usuario_id} no puede atender tickets de Soporte."
        )
    return destino


@router.get(
    "",
    response_model=list[AtencionOut],
    dependencies=[require_modulo("soporte_atenciones", "ver")],
)
def get_all(
    db: DbSession,
    user: CurrentUser,
    usuario_id: int | None = None,
    limit: Annotated[int | None, Query(ge=1, le=2000)] = None,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    q = select(Atencion).where(*_alcance(db, user, usuario_id))
    q = q.order_by(Atencion.fecha_registro.desc(), Atencion.id.desc())
    if offset:
        q = q.offset(offset)
    if limit is not None:
        q = q.limit(limit)
    rows = db.scalars(q).all()
    return _serializar(db, list(rows))


def _alcance(
    db: DbSession, user: Usuario, usuario_id: int | None
) -> list[ColumnElement[bool]]:
    """Rows the caller may list: everybody's with soporte_gestion ver (optionally one
    technician's), otherwise only their own."""
    # Seeing everybody's attentions is part of the Soporte management screens.
    if puede(db, user, "soporte_gestion", "ver"):
        return [] if usuario_id is None else [Atencion.usuario_id == usuario_id]
    return [Atencion.usuario_id == user.id]


def _patron_like(texto: str) -> str:
    """`%texto%` with LIKE wildcards in the user's text taken literally."""
    escapado = texto.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escapado}%"


@router.get(
    "/pagina",
    response_model=PaginaAtencionesOut,
    dependencies=[require_modulo("soporte_atenciones", "ver")],
)
def get_pagina(
    db: DbSession,
    user: CurrentUser,
    usuario_id: int | None = None,
    q: Annotated[str | None, Query(max_length=200)] = None,
    categoria: Annotated[str | None, Query(max_length=200)] = None,
    mes: Annotated[str | None, Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")] = None,
    pagina: Annotated[int, Query(ge=1)] = 1,
    por_pagina: Annotated[int, Query(ge=1, le=200)] = 50,
) -> dict[str, object]:
    """Same rows and order as `GET ""`, filtered and paged on the server: text in the
    description or área, category and month (YYYY-MM), with the total."""
    alcance = _alcance(db, user, usuario_id)
    filtros = list(alcance)
    texto = (q or "").strip()
    if texto:
        patron = _patron_like(texto)
        filtros.append(
            or_(
                Atencion.descripcion.ilike(patron, escape="\\"),
                Atencion.area_solicitante.ilike(patron, escape="\\"),
            )
        )
    if categoria:
        filtros.append(Atencion.categoria == categoria)
    if mes:
        anio, numero = (int(x) for x in mes.split("-"))
        ultimo = calendar.monthrange(anio, numero)[1]
        filtros.append(
            Atencion.fecha_registro.between(
                date(anio, numero, 1), date(anio, numero, ultimo)
            )
        )
    total = db.scalar(select(func.count()).select_from(Atencion).where(*filtros)) or 0
    filas = db.scalars(
        select(Atencion)
        .where(*filtros)
        .order_by(Atencion.fecha_registro.desc(), Atencion.id.desc())
        .offset((pagina - 1) * por_pagina)
        .limit(por_pagina)
    ).all()
    clave_mes = func.to_char(Atencion.fecha_registro, "YYYY-MM")
    meses = db.scalars(
        select(clave_mes).where(*alcance).group_by(clave_mes).order_by(clave_mes.desc())
    ).all()
    return {
        "items": _serializar(db, list(filas)),
        "total": total,
        "pagina": pagina,
        "por_pagina": por_pagina,
        "meses": list(meses),
    }


def _rango(
    desde_dia: int | None,
    desde_mes: int | None,
    desde_anio: int | None,
    hasta_dia: int | None,
    hasta_mes: int | None,
    hasta_anio: int | None,
) -> tuple[date | None, date | None]:
    desde = hasta = None
    if desde_anio is not None and desde_mes is not None:
        desde = date(desde_anio, desde_mes, desde_dia or 1)
    if hasta_anio is not None and hasta_mes is not None:
        ultimo = calendar.monthrange(hasta_anio, hasta_mes)[1]
        hasta = date(hasta_anio, hasta_mes, hasta_dia or ultimo)
    return desde, hasta


def _filtros_jerarquia(
    grupo_padre_id: int | None, grupo_id: int | None, area_id: int | None
) -> list[ColumnElement[bool]]:
    filtros: list[ColumnElement[bool]] = []
    if grupo_padre_id is not None:
        filtros.append(Atencion.grupo_padre_id == grupo_padre_id)
    if grupo_id is not None:
        filtros.append(Atencion.grupo_id == grupo_id)
    if area_id is not None:
        filtros.append(Atencion.area_id == area_id)
    return filtros


def _filtros(
    usuario_id: int | None,
    desde_dia: int | None,
    desde_mes: int | None,
    desde_anio: int | None,
    hasta_dia: int | None,
    hasta_mes: int | None,
    hasta_anio: int | None,
    grupo_padre_id: int | None = None,
    grupo_id: int | None = None,
    area_id: int | None = None,
) -> list[ColumnElement[bool]]:
    filtros = _filtros_jerarquia(grupo_padre_id, grupo_id, area_id)
    if usuario_id is not None:
        filtros.append(Atencion.usuario_id == usuario_id)
    desde, hasta = _rango(
        desde_dia, desde_mes, desde_anio, hasta_dia, hasta_mes, hasta_anio
    )
    if desde is not None:
        filtros.append(Atencion.fecha_registro >= desde)
    if hasta is not None:
        filtros.append(Atencion.fecha_registro <= hasta)
    return filtros


# Solved metrics: the La Paz day it was solved (rows without ResueltaEn, e.g.
# seeded ones, fall back to their FechaRegistro) and who solved it.
_DIA_RESUELTA = func.coalesce(
    cast(func.timezone("America/La_Paz", Atencion.resuelta_en), Date),
    Atencion.fecha_registro,
)
_RESOLVIO = func.coalesce(Atencion.resuelta_por_id, Atencion.usuario_id)


def _nombres_usuarios(db: DbSession, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    usuarios = db.scalars(select(Usuario).where(Usuario.id.in_(ids))).all()
    return {u.id: u.display_name for u in usuarios}


class _Estados(TypedDict):
    resueltas: int
    por_tecnico_resueltas: list[PorTecnico]
    pendientes: int
    pendientes_por_asignado: list[PendientesAsignado]


def _stats_estados(
    db: DbSession,
    usuario_id: int | None,
    desde: date | None,
    hasta: date | None,
    jerarquia: tuple[int | None, int | None, int | None],
) -> _Estados:
    """Solved in the range (by solver) and open right now (by assignee)."""
    f_res = _filtros_jerarquia(*jerarquia)
    f_res.append(Atencion.estado == "resuelta")
    # The SQL expression goes on the left so the comparison builds a typed
    # ColumnElement (ruff reads the module-level names as constants).
    if usuario_id is not None:
        f_res.append(_RESOLVIO == usuario_id)  # noqa: SIM300
    if desde is not None:
        f_res.append(_DIA_RESUELTA >= desde)  # noqa: SIM300
    if hasta is not None:
        f_res.append(_DIA_RESUELTA <= hasta)  # noqa: SIM300
    res_rows = (
        db.execute(
            select(_RESOLVIO, func.count())
            .where(*f_res)
            .group_by(_RESOLVIO)
            .order_by(func.count().desc(), _RESOLVIO)
        )
        .all()
    )
    f_pend = _filtros_jerarquia(*jerarquia)
    f_pend.append(Atencion.estado == "pendiente")
    if usuario_id is not None:
        f_pend.append(Atencion.asignado_a_id == usuario_id)
    pend_rows = (
        db.execute(
            select(Atencion.asignado_a_id, func.count())
            .where(*f_pend)
            .group_by(Atencion.asignado_a_id)
            .order_by(func.count().desc(), Atencion.asignado_a_id)
        )
        .all()
    )
    nombres = _nombres_usuarios(
        db, {r[0] for r in res_rows} | {r[0] for r in pend_rows if r[0] is not None}
    )
    return {
        "resueltas": sum(r[1] for r in res_rows),
        "por_tecnico_resueltas": [
            PorTecnico(usuario_id=r[0], display_name=nombres.get(r[0], ""), total=r[1])
            for r in res_rows
        ],
        "pendientes": sum(r[1] for r in pend_rows),
        "pendientes_por_asignado": [
            PendientesAsignado(
                usuario_id=r[0],
                display_name=nombres.get(r[0], "") if r[0] is not None else "",
                total=r[1],
            )
            for r in pend_rows
        ],
    }


@router.get("/stats", response_model=StatsOut)
def get_stats(
    db: DbSession,
    user: CurrentUser,
    usuario_id: int | None = None,
    grupo_padre_id: int | None = None,
    grupo_id: int | None = None,
    area_id: int | None = None,
    desde_dia: int | None = None,
    desde_mes: int | None = None,
    desde_anio: int | None = None,
    hasta_dia: int | None = None,
    hasta_mes: int | None = None,
    hasta_anio: int | None = None,
):
    if not puede(db, user, "soporte_gestion", "ver"):
        raise unauthorized("Sin permiso")
    return calcular_stats(
        db,
        usuario_id=usuario_id,
        grupo_padre_id=grupo_padre_id,
        grupo_id=grupo_id,
        area_id=area_id,
        desde_dia=desde_dia,
        desde_mes=desde_mes,
        desde_anio=desde_anio,
        hasta_dia=hasta_dia,
        hasta_mes=hasta_mes,
        hasta_anio=hasta_anio,
    )


def calcular_stats(
    db: DbSession,
    *,
    usuario_id: int | None = None,
    grupo_padre_id: int | None = None,
    grupo_id: int | None = None,
    area_id: int | None = None,
    desde_dia: int | None = None,
    desde_mes: int | None = None,
    desde_anio: int | None = None,
    hasta_dia: int | None = None,
    hasta_mes: int | None = None,
    hasta_anio: int | None = None,
) -> StatsOut:
    """Aggregates behind GET /stats; also used by /dashboard and /reporte."""
    jerarquia = (grupo_padre_id, grupo_id, area_id)
    f = _filtros(
        usuario_id,
        desde_dia,
        desde_mes,
        desde_anio,
        hasta_dia,
        hasta_mes,
        hasta_anio,
        *jerarquia,
    )
    total = db.scalar(select(func.count()).select_from(Atencion).where(*f)) or 0
    fuera = (
        db.scalar(
            select(func.count())
            .select_from(Atencion)
            .where(*f, Atencion.fuera_de_turno.is_(True))
        )
        or 0
    )
    por_tecnico_rows = db.execute(
        select(Atencion.usuario_id, func.count())
        .where(*f)
        .group_by(Atencion.usuario_id)
        .order_by(func.count().desc())
    ).all()
    nombres_u = {
        u.id: u.display_name
        for u in db.scalars(
            select(Usuario).where(
                Usuario.id.in_([r[0] for r in por_tecnico_rows] or [-1])
            )
        ).all()
    }
    por_tecnico = [
        PorTecnico(usuario_id=r[0], display_name=nombres_u.get(r[0], ""), total=r[1])
        for r in por_tecnico_rows
    ]
    por_categoria = [
        PorCategoria(categoria=r[0], total=r[1])
        for r in db.execute(
            select(Atencion.categoria, func.count())
            .where(*f)
            .group_by(Atencion.categoria)
            .order_by(func.count().desc())
        ).all()
    ]
    por_mes = [
        PorMes(anio=int(r[0]), mes=int(r[1]), total=r[2])
        for r in db.execute(
            select(
                extract("year", Atencion.fecha_registro),
                extract("month", Atencion.fecha_registro),
                func.count(),
            )
            .where(*f)
            .group_by(
                extract("year", Atencion.fecha_registro),
                extract("month", Atencion.fecha_registro),
            )
            .order_by(
                extract("year", Atencion.fecha_registro),
                extract("month", Atencion.fecha_registro),
            )
        ).all()
    ]
    por_area = [
        PorArea(area=r[0], total=r[1])
        for r in db.execute(
            select(Atencion.area_solicitante, func.count())
            .where(*f)
            .group_by(Atencion.area_solicitante)
            .order_by(func.count().desc())
        ).all()
    ]
    por_medio = [
        PorMedio(medio=r[0], total=r[1])
        for r in db.execute(
            select(Atencion.medio_solicitud, func.count())
            .where(*f)
            .group_by(Atencion.medio_solicitud)
            .order_by(func.count().desc())
        ).all()
    ]
    por_tipo_solicitante = [
        TipoSolicitante(tipo=r[0], total=r[1])
        for r in db.execute(
            select(Atencion.usuario_solicitante, func.count())
            .where(*f)
            .group_by(Atencion.usuario_solicitante)
            .order_by(func.count().desc())
        ).all()
    ]
    por_categoria_mes = [
        CategoriaMes(categoria=r[0], anio=int(r[1]), mes=int(r[2]), total=r[3])
        for r in db.execute(
            select(
                Atencion.categoria,
                extract("year", Atencion.fecha_registro),
                extract("month", Atencion.fecha_registro),
                func.count(),
            )
            .where(*f)
            .group_by(
                Atencion.categoria,
                extract("year", Atencion.fecha_registro),
                extract("month", Atencion.fecha_registro),
            )
        ).all()
    ]
    por_padre = [
        NodoConteo(id=r[0], nombre=r[1], total=r[2])
        for r in db.execute(
            select(GrupoPadre.id, GrupoPadre.nombre, func.count())
            .join(Atencion, Atencion.grupo_padre_id == GrupoPadre.id)
            .where(*f)
            .group_by(GrupoPadre.id, GrupoPadre.nombre)
        ).all()
    ]
    por_grupo = [
        NodoConteo(id=r[0], nombre=r[1], padre_id=r[2], total=r[3])
        for r in db.execute(
            select(Grupo.id, Grupo.nombre, Grupo.grupo_padre_id, func.count())
            .join(Atencion, Atencion.grupo_id == Grupo.id)
            .where(*f)
            .group_by(Grupo.id, Grupo.nombre, Grupo.grupo_padre_id)
        ).all()
    ]
    por_area_id = [
        NodoConteo(id=r[0], nombre=r[1], padre_id=r[2], grupo_id=r[3], total=r[4])
        for r in db.execute(
            select(
                Area.id, Area.nombre, Area.grupo_padre_id, Area.grupo_id, func.count()
            )
            .join(Atencion, Atencion.area_id == Area.id)
            .where(*f)
            .group_by(Area.id, Area.nombre, Area.grupo_padre_id, Area.grupo_id)
        ).all()
    ]
    por_dia = [
        DiaTotal(fecha=r[0], total=r[1])
        for r in db.execute(
            select(Atencion.fecha_registro, func.count())
            .where(*f)
            .group_by(Atencion.fecha_registro)
            .order_by(Atencion.fecha_registro)
        ).all()
    ]
    flujo_sankey = [
        FlujoSankey(medio=r[0], categoria=r[1], grupo_padre=r[2], total=r[3])
        for r in db.execute(
            select(
                Atencion.medio_solicitud,
                Atencion.categoria,
                GrupoPadre.nombre,
                func.count(),
            )
            .join(GrupoPadre, GrupoPadre.id == Atencion.grupo_padre_id)
            .where(*f)
            .group_by(Atencion.medio_solicitud, Atencion.categoria, GrupoPadre.nombre)
        ).all()
    ]
    tecnico_cat_rows = db.execute(
        select(Atencion.usuario_id, Atencion.categoria, func.count())
        .where(*f)
        .group_by(Atencion.usuario_id, Atencion.categoria)
    ).all()
    tecnico_fuera_rows = db.execute(
        select(
            Atencion.usuario_id,
            func.count(),
            func.sum(case((Atencion.fuera_de_turno.is_(True), 1), else_=0)),
        )
        .where(*f)
        .group_by(Atencion.usuario_id)
    ).all()
    ids_tec = {r[0] for r in tecnico_cat_rows} | {r[0] for r in tecnico_fuera_rows}
    nombres_tec = {
        u.id: u.display_name
        for u in db.scalars(
            select(Usuario).where(Usuario.id.in_(ids_tec or {-1}))
        ).all()
    }
    por_tecnico_fuera = [
        TecnicoFuera(
            usuario_id=r[0],
            display_name=nombres_tec.get(r[0], ""),
            total=r[1],
            fuera=int(r[2] or 0),
        )
        for r in tecnico_fuera_rows
    ]
    por_tecnico_categoria = [
        TecnicoCategoria(
            usuario_id=r[0],
            display_name=nombres_tec.get(r[0], ""),
            categoria=r[1],
            total=r[2],
        )
        for r in tecnico_cat_rows
    ]
    f_asis = _filtros(
        None,
        desde_dia,
        desde_mes,
        desde_anio,
        hasta_dia,
        hasta_mes,
        hasta_anio,
        *jerarquia,
    )
    if usuario_id is not None:
        f_asis.append(Atencion.colaborador_id == usuario_id)
    asis_rows = db.execute(
        select(Atencion.colaborador_id, func.count())
        .where(*f_asis, Atencion.colaborador_id.is_not(None))
        .group_by(Atencion.colaborador_id)
        .order_by(func.count().desc())
    ).all()
    nombres_c = {
        u.id: u.display_name
        for u in db.scalars(
            select(Usuario).where(
                Usuario.id.in_([r[0] for r in asis_rows if r[0] is not None] or [-1])
            )
        ).all()
    }
    asistencias = [
        PorTecnico(usuario_id=r[0], display_name=nombres_c.get(r[0], ""), total=r[1])
        for r in asis_rows
        if r[0] is not None
    ]
    estados = _stats_estados(
        db,
        usuario_id,
        *_rango(desde_dia, desde_mes, desde_anio, hasta_dia, hasta_mes, hasta_anio),
        jerarquia,
    )
    return StatsOut(
        registradas=total,
        **estados,
        total=total,
        fuera_de_turno=fuera,
        por_tecnico=por_tecnico,
        por_categoria=por_categoria,
        por_mes=por_mes,
        por_area=por_area,
        por_medio=por_medio,
        por_tipo_solicitante=por_tipo_solicitante,
        por_categoria_mes=por_categoria_mes,
        por_padre=por_padre,
        por_grupo=por_grupo,
        por_area_id=por_area_id,
        por_dia=por_dia,
        flujo_sankey=flujo_sankey,
        por_tecnico_fuera=por_tecnico_fuera,
        por_tecnico_categoria=por_tecnico_categoria,
        asistencias=asistencias,
    )


@router.post(
    "/batch",
    response_model=AtencionBatchOut,
    dependencies=[require_modulo("soporte_atenciones", "editar")],
)
def create_batch(dto: AtencionBatchIn, db: DbSession, user: CurrentUser):
    if not dto.atenciones:
        raise bad_request("La lista de atenciones está vacía.")
    invalidas = sorted(
        {normalizar_categoria(a.categoria) for a in dto.atenciones}
        - set(CATEGORIAS_VALIDAS)
    )
    if invalidas:
        raise bad_request(
            f"Categorías inválidas: {', '.join(invalidas)}. "
            f"Usa: {', '.join(sorted(CATEGORIAS_VALIDAS))}"
        )
    asignados = {
        a.asignado_a_id
        for a in dto.atenciones
        if a.estado == "pendiente" and a.asignado_a_id not in (None, user.id)
    }
    if asignados:
        if not puede(db, user, "soporte_gestion", "editar"):
            raise forbidden("Solo quien gestiona Soporte puede asignar a otra persona.")
        for uid in asignados:
            _ = _exigir_asignable(db, uid)
    for activo_id in {a.activo_id for a in dto.atenciones}:
        _exigir_activo(db, activo_id)
    for guia_id in {a.guia_id for a in dto.atenciones}:
        _exigir_guia(db, guia_id)
    now = datetime.now(UTC)
    horario = horario_del_dia(db, user.id, now)
    nuevas = []
    for a in dto.atenciones:
        gp_id, g_id, ar_id, legacy = _resolver_jerarquia(db, a)
        pendiente = a.estado == "pendiente"
        prioridad = a.prioridad
        if prioridad is None and ar_id is not None:
            area = db.get(Area, ar_id)
            prioridad = area.criticidad if area is not None else None
        fuera = (
            esta_fuera_de_horario(
                horario.hora_inicio1,
                horario.hora_fin1,
                horario.hora_inicio2,
                horario.hora_fin2,
                now,
            )
            if horario is not None
            else False
        )
        nuevas.append(
            Atencion(
                usuario_id=user.id,
                area_solicitante=legacy,
                grupo_padre_id=gp_id,
                grupo_id=g_id,
                area_id=ar_id,
                medio_solicitud=a.medio_solicitud,
                usuario_solicitante=a.usuario_solicitante,
                categoria=normalizar_categoria(a.categoria),
                descripcion=a.descripcion,
                solucion=a.solucion,
                observaciones=a.observaciones,
                enlace_apoyo=a.enlace_apoyo,
                colaborador_id=a.colaborador_id,
                fecha_registro=a.fecha_registro or hoy_la_paz(now),
                fuera_de_turno=fuera,
                created_at=now,
                estado=a.estado,
                prioridad=prioridad,
                asignado_a_id=(a.asignado_a_id or user.id) if pendiente else None,
                motivo_pendiente=a.motivo_pendiente,
                resuelta_en=(
                    None if pendiente else resuelta_en_para(a.fecha_registro, now)
                ),
                activo_id=a.activo_id,
                guia_id=a.guia_id,
            )
        )
    db.add_all(nuevas)
    db.commit()
    return AtencionBatchOut(registros_insertados=len(nuevas))


@router.get(
    "/pendientes",
    response_model=list[AtencionPendienteOut],
    dependencies=[require_modulo("soporte_atenciones", "ver")],
)
def get_pendientes(
    db: DbSession,
    user: CurrentUser,
    asignado: Literal["me", "todos"] = "me",
    orden: Literal["prioridad", "semaforo"] = "prioridad",
    semaforo_filtro: Annotated[Semaforo | None, Query(alias="semaforo")] = None,
):
    """Open tickets, most urgent first (Prioridad 1 = highest), oldest first.

    `me`: assigned to the caller. `todos` (soporte_gestion ver): every open
    ticket, unassigned ones included. Each row carries `edad_minutos` (since
    `CreatedAt`) and its `semaforo`; `orden=semaforo` puts rojo, then amarillo,
    then verde first (older first within a color) and `semaforo=` keeps one color.
    """
    q = select(Atencion).where(Atencion.estado == "pendiente")
    if asignado == "todos":
        if not puede(db, user, "soporte_gestion", "ver"):
            raise forbidden("Solo quien gestiona Soporte ve los pendientes de todos.")
    else:
        q = q.where(Atencion.asignado_a_id == user.id)
    q = q.order_by(
        Atencion.prioridad.asc().nulls_last(),
        Atencion.fecha_registro,
        Atencion.id,
    )
    atenciones = list(db.scalars(q).all())
    ahora = datetime.now(UTC)
    filas: list[dict[str, object]] = []
    for a, fila in zip(atenciones, _serializar(db, atenciones), strict=True):
        minutos = edad_minutos(a.created_at, ahora)
        fila["edad_minutos"] = minutos
        fila["semaforo"] = semaforo(a.prioridad, minutos)
        filas.append(fila)
    if semaforo_filtro is not None:
        filas = [f for f in filas if f["semaforo"] == semaforo_filtro]
    if orden == "semaforo":
        creadas = {a.id: a.created_at for a in atenciones}
        filas.sort(
            key=lambda f: (
                RANGO[type_cast(Semaforo, f["semaforo"])],
                creadas[type_cast(int, f["id"])],
                type_cast(int, f["id"]),
            )
        )
    return filas


def _pendiente_o_error(db: DbSession, atencion_id: int) -> Atencion:
    a = db.get(Atencion, atencion_id)
    if a is None:
        raise not_found("Atención no encontrada")
    if a.estado != "pendiente":
        raise conflict("Esta atención ya está resuelta.")
    return a


def _exigir_responsable(db: DbSession, user: Usuario, a: Atencion) -> None:
    """Who closes or returns a pending ticket: assignee, creator or management."""
    if user.id not in (a.asignado_a_id, a.usuario_id) and not puede(
        db, user, "soporte_gestion", "editar"
    ):
        raise forbidden("Solo la persona asignada o quien la registró puede cerrarla.")


@router.post(
    "/{atencion_id}/resolver",
    response_model=AtencionOut,
    dependencies=[require_modulo("soporte_atenciones", "editar")],
)
def resolver_atencion(
    atencion_id: int, dto: ResolverIn, db: DbSession, user: CurrentUser
):
    """Close a pending ticket: the assignee, its creator or Soporte management.

    A ticket escalated from a lab also closes that lab ticket. `insumos`
    (needs inventario editar) writes one salida per line in the same
    transaction; a line above the stock answers 409 and nothing is resolved.
    """
    a = _pendiente_o_error(db, atencion_id)
    _exigir_responsable(db, user, a)
    if "guia_id" in dto.model_fields_set:
        _exigir_guia(db, dto.guia_id)
        a.guia_id = dto.guia_id
    if dto.insumos:
        if not puede(db, user, "inventario", "editar"):
            raise forbidden(
                "Para registrar insumos usados necesitas permiso de edición en Inventario."
            )
        try:
            # Salidas first: on any error nothing below runs and all rolls back
            insumos.consumir_en_atencion(
                db,
                [(linea.insumo_id, linea.cantidad) for linea in dto.insumos],
                atencion_id=a.id,
                area_id=a.area_id,
                activo_id=a.activo_id,
                usuario_id=user.id,
            )
        except insumos.InsumoNoDisponible as exc:
            db.rollback()
            raise bad_request(str(exc)) from None
        except insumos.StockInsuficiente as exc:
            db.rollback()
            raise conflict(str(exc)) from None
    a.solucion = dto.solucion
    a.estado = "resuelta"
    a.resuelta_en = datetime.now(UTC)
    a.resuelta_por_id = user.id
    if a.atencion_lab_id is not None:
        # Escalated from a lab: its lab ticket closes in the same transaction
        cerrar_lab_desde_soporte(db, a.atencion_lab_id, dto.solucion, user)
    db.commit()
    db.refresh(a)
    return _serializar(db, [a])[0]


@router.post(
    "/{atencion_id}/devolver",
    dependencies=[require_modulo("soporte_atenciones", "editar")],
)
def devolver_atencion(
    atencion_id: int, dto: DevolverIn, db: DbSession, user: CurrentUser
) -> dict[str, object]:
    """Send a pending ticket escalated from a lab back to that lab.

    The lab ticket reopens with the reason, its auxiliar and the encargados are
    notified and this pending row is deleted (audited) in one transaction.
    """
    a = _pendiente_o_error(db, atencion_id)
    _exigir_responsable(db, user, a)
    lab_id = devolver(db, user, a, dto.motivo)
    db.commit()
    return {"lab_atencion_id": lab_id, "estado": "pendiente"}


@router.patch(
    "/{atencion_id}/asignar",
    response_model=AtencionOut,
    dependencies=[require_modulo("soporte_gestion", "editar")],
)
def asignar_atencion(
    atencion_id: int, dto: AsignarIn, db: DbSession, user: CurrentUser
):
    """Reassign a pending ticket (audited in AuditoriaCambios)."""
    a = _pendiente_o_error(db, atencion_id)
    if dto.asignado_a_id is not None:
        _ = _exigir_asignable(db, dto.asignado_a_id)
    anterior = a.asignado_a_id
    a.asignado_a_id = dto.asignado_a_id
    registrar(
        db,
        user,
        "asignar",
        "atencion",
        a.id,
        f"asignado: {anterior} -> {dto.asignado_a_id}",
    )
    db.commit()
    db.refresh(a)
    return _serializar(db, [a])[0]


@router.put(
    "/{atencion_id}",
    status_code=204,
    dependencies=[require_modulo("soporte_atenciones", "editar")],
)
def update_atencion(
    atencion_id: int, dto: AtencionUpdate, db: DbSession, user: CurrentUser
) -> None:
    a = db.get(Atencion, atencion_id)
    if a is None:
        raise not_found("Atención no encontrada")
    if a.usuario_id != user.id:
        raise forbidden("Solo el dueño puede editar la atención")
    if dto.area_solicitante is not None:
        a.area_solicitante = dto.area_solicitante
    if dto.area_id is not None:
        area = db.get(Area, dto.area_id)
        if area is None:
            raise bad_request(f"AreaId {dto.area_id} no existe")
        a.area_id = area.id
        a.grupo_padre_id = area.grupo_padre_id
        a.grupo_id = area.grupo_id
        a.area_solicitante = area.nombre
    else:
        if dto.grupo_padre_id is not None:
            a.grupo_padre_id = dto.grupo_padre_id
        if dto.grupo_id is not None:
            a.grupo_id = dto.grupo_id
            grupo = db.get(Grupo, dto.grupo_id)
            if grupo is not None and not dto.area_solicitante:
                a.area_solicitante = grupo.nombre
        elif (
            dto.grupo_padre_id is not None
            and dto.grupo_id is None
            and dto.area_id is None
        ):
            gp = db.get(GrupoPadre, dto.grupo_padre_id)
            if gp is not None and not dto.area_solicitante:
                a.area_solicitante = gp.nombre
    if dto.medio_solicitud is not None:
        a.medio_solicitud = dto.medio_solicitud
    if dto.usuario_solicitante is not None:
        a.usuario_solicitante = dto.usuario_solicitante
    if dto.categoria is not None:
        a.categoria = dto.categoria
    if dto.descripcion is not None:
        a.descripcion = dto.descripcion
    if dto.solucion is not None and a.estado == "pendiente":
        # Pending -> solved only through POST /{id}/resolver; a blank solution
        # (sent by forms that post every field) changes nothing.
        if dto.solucion.strip():
            raise conflict("Esta atención está pendiente: resuélvela desde Pendientes.")
    elif dto.solucion is not None:
        a.solucion = dto.solucion
    if dto.observaciones is not None:
        a.observaciones = dto.observaciones
    if dto.enlace_apoyo is not None:
        a.enlace_apoyo = dto.enlace_apoyo
    if dto.colaborador_id is not None:
        if db.get(Usuario, dto.colaborador_id) is None:
            raise bad_request(f"ColaboradorId {dto.colaborador_id} no existe")
        a.colaborador_id = dto.colaborador_id
    # Omitted keeps the link; an explicit null unlinks the asset.
    if "activo_id" in dto.model_fields_set:
        _exigir_activo(db, dto.activo_id)
        a.activo_id = dto.activo_id
    if "guia_id" in dto.model_fields_set:
        _exigir_guia(db, dto.guia_id)
        a.guia_id = dto.guia_id
    if dto.fecha_registro is not None:
        a.fecha_registro = dto.fecha_registro
        if a.estado == "resuelta" and a.resuelta_por_id is None:
            # Logged as already solved: it resolves on its (new) own day
            a.resuelta_en = resuelta_en_para(a.fecha_registro, datetime.now(UTC))
    db.commit()


@router.patch(
    "/{atencion_id}/jerarquia",
    status_code=204,
    dependencies=[require_modulo("soporte_gestion", "editar")],
)
def reclasificar_atencion(
    atencion_id: int, dto: JerarquiaAtencionIn, db: DbSession, user: CurrentUser
) -> None:
    """Un jefe cambia solo la clasificación, sin tocar el contenido de la atención."""
    a = db.get(Atencion, atencion_id)
    if a is None:
        raise not_found("Atención no encontrada")
    area = db.get(Area, dto.area_id)
    if area is None:
        raise bad_request(f"AreaId {dto.area_id} no existe")
    a.area_id = area.id
    a.grupo_padre_id = area.grupo_padre_id
    a.grupo_id = area.grupo_id
    a.area_solicitante = area.nombre
    db.commit()


@router.delete(
    "/{atencion_id}",
    status_code=204,
    dependencies=[require_modulo("soporte_atenciones", "editar")],
)
def delete_atencion(atencion_id: int, db: DbSession, user: CurrentUser) -> None:
    a = db.get(Atencion, atencion_id)
    if a is None:
        raise not_found("Atención no encontrada")
    if a.usuario_id != user.id:
        raise forbidden("Solo el dueño puede eliminar la atención")
    if a.estado == "pendiente" and a.atencion_lab_id is not None:
        raise conflict(
            "Esta atención viene escalada de un laboratorio: resuélvela desde Pendientes."
        )
    registrar(
        db,
        user,
        "eliminar",
        "atencion",
        atencion_id,
        f"{a.descripcion[:180]}",
    )
    db.delete(a)
    db.commit()


CSV_MAX_BYTES = 2 * 1024 * 1024


@router.post(
    "/import-csv", dependencies=[require_modulo("soporte_atenciones", "editar")]
)
def import_csv(
    db: DbSession, user: CurrentUser, file: Annotated[UploadFile, File(...)]
):
    nombre = file.filename or ""
    contenido = file.file.read(CSV_MAX_BYTES + 1)
    if len(contenido) > CSV_MAX_BYTES:
        raise HTTPException(status_code=413, detail="El CSV supera los 2 MB.")
    if not contenido:
        raise bad_request("Debes subir un archivo CSV.")
    if not nombre.lower().endswith(".csv"):
        raise bad_request("El archivo debe tener extensión .csv")
    filas, errores = parse_csv(contenido)
    if not filas:
        raise HTTPException(
            status_code=400,
            detail={
                "error": "No se encontraron registros válidos en el CSV.",
                "errores": errores,
            },
        )
    now = datetime.now(UTC)
    horario = horario_del_dia(db, user.id, now)
    nuevas = []
    for f in filas:
        gp_id, g_id, ar_id, _ = _resolver_jerarquia(
            db,
            AtencionCreate(
                area_solicitante=f.area,
                medio_solicitud=f.medio,
                usuario_solicitante=f.usuario_solicitante,
                categoria=f.categoria,
                descripcion=f.descripcion,
                solucion=f.solucion,
            ),
        )
        fuera = (
            esta_fuera_de_horario(
                horario.hora_inicio1,
                horario.hora_fin1,
                horario.hora_inicio2,
                horario.hora_fin2,
                now,
            )
            if horario is not None
            else False
        )
        nuevas.append(
            Atencion(
                usuario_id=user.id,
                area_solicitante=f.area,
                grupo_padre_id=gp_id,
                grupo_id=g_id,
                area_id=ar_id,
                medio_solicitud=f.medio,
                usuario_solicitante=f.usuario_solicitante,
                categoria=f.categoria,
                descripcion=f.descripcion,
                solucion=f.solucion,
                observaciones=f.observaciones,
                enlace_apoyo=f.enlace,
                fecha_registro=f.fecha,
                fuera_de_turno=fuera,
                created_at=now,
                resuelta_en=resuelta_en_para(f.fecha, now),
            )
        )
    db.add_all(nuevas)
    db.commit()
    return {"registros_insertados": len(nuevas), "errores": errores or None}


def _resumen_estados(stats: Mapping[str, object]) -> dict[str, int]:
    """Solved in the period and open now, next to the registered total."""
    return {
        "resueltas": type_cast(int, stats["resueltas"]),
        "pendientes": type_cast(int, stats["pendientes"]),
    }


def _stats_rango(db: DbSession, desde: date, hasta: date) -> dict[str, Any]:
    return calcular_stats(
        db,
        desde_dia=desde.day,
        desde_mes=desde.month,
        desde_anio=desde.year,
        hasta_dia=hasta.day,
        hasta_mes=hasta.month,
        hasta_anio=hasta.year,
    ).model_dump()


@router.get("/reporte")
def get_reporte(
    db: DbSession,
    user: CurrentUser,
    mes: Annotated[str | None, Query(max_length=7)] = None,
    vista: Annotated[str | None, Query(max_length=4)] = None,
) -> dict[str, Any]:
    """Monthly (or year-to-date) Soporte report, as Django `reportes_vista`.

    Module `soporte_gestion` (Django `_puede_dashboard`: Jefe or CanViewDashboard).
    """
    if not puede(db, user, "soporte_gestion", "ver"):
        raise forbidden("Solo un jefe o quien ve el dashboard puede ver reportes")
    ahora = datetime.now(UTC).astimezone(LA_PAZ)
    periodo = panel.periodo_reporte(mes, vista, ahora.date())
    anio, num = int(periodo["anio"]), int(periodo["mes_num"])
    if periodo["vista"] == "anio":
        principal = _stats_rango(db, *panel.rango_anio(anio, num))
        previo = None
        stats_evolucion = principal
    else:
        principal = _stats_rango(db, *panel.rango_mes(anio, num))
        previo = _stats_rango(db, *panel.rango_mes(*panel.mes_vecino(anio, num, -1)))
        stats_evolucion = _stats_rango(db, *panel.rango_anio(anio, num))
    dias = panel.dias_habiles(anio, None if periodo["vista"] == "anio" else num)
    charts = panel.charts_reporte(principal, stats_evolucion, anio, num)
    destacados: list[dict[str, Any]] = []
    top3 = charts["categoria"]["labels"][:3]
    if periodo["vista"] == "mes" and top3:
        inicio, fin = panel.rango_mes(anio, num)
        filas = db.scalars(
            select(Atencion).where(
                Atencion.fecha_registro >= inicio,
                Atencion.fecha_registro <= fin,
                Atencion.categoria.in_(top3),
                Atencion.estado == "resuelta",
            )
        ).all()
        destacados = panel.destacados(
            (
                {
                    "id": a.id,
                    "categoria": a.categoria,
                    "area_solicitante": a.area_solicitante,
                    "descripcion": a.descripcion,
                    "solucion": a.solucion,
                }
                for a in filas
            ),
            top3,
        )
    return {
        "periodo": {
            k: periodo[k] for k in ("vista", "mes", "etiqueta", "es_mes_en_curso")
        },
        "kpis": panel.kpis_reporte(principal, previo, stats_evolucion, dias)
        | _resumen_estados(principal),
        "charts": charts,
        "destacados": destacados,
        "metodologia": panel.metodologia(periodo, ahora),
    }


@router.get("/dashboard")
def get_dashboard(
    db: DbSession,
    user: CurrentUser,
    grupo_padre_id: int | None = None,
    grupo_id: int | None = None,
    area_id: int | None = None,
    desde: Annotated[str | None, Query(max_length=7)] = None,
    hasta: Annotated[str | None, Query(max_length=7)] = None,
) -> dict[str, Any]:
    """Soporte dashboard (Django `dashboard_vista` + `panel_stats_vista`).

    Month range `desde`/`hasta` ("YYYY-MM", invalid values ignored) and the
    sector > dependency > area drill-down. Module `soporte_gestion` (ver).
    """
    if not puede(db, user, "soporte_gestion", "ver"):
        raise forbidden("Solo un jefe o quien ve el dashboard puede verlo")
    d = panel.mes_valido(desde)
    h = panel.mes_valido(hasta)
    if d and h and d > h:
        raise bad_request("El mes Desde no puede ser posterior al mes Hasta.")
    rango: dict[str, int | None] = {
        "desde_anio": d[0] if d else None,
        "desde_mes": d[1] if d else None,
        "hasta_anio": h[0] if h else None,
        "hasta_mes": h[1] if h else None,
    }
    stats = calcular_stats(
        db, grupo_padre_id=grupo_padre_id, grupo_id=grupo_id, area_id=area_id, **rango
    ).model_dump()
    padre: dict[str, int] | None = None
    if grupo_id is not None or area_id is not None:
        # The sector alone (or everything), to compare the selection with it
        p = calcular_stats(db, grupo_padre_id=grupo_padre_id, **rango)
        padre = {"total": p.total, "fuera_de_turno": p.fuera_de_turno}
    scope = {
        "grupo_padre_id": str(grupo_padre_id or ""),
        "grupo_id": str(grupo_id or ""),
        "area_id": str(area_id or ""),
    }
    return {
        "charts": panel.graficos(stats),
        "ficha": panel.ficha(stats, scope, padre) | _resumen_estados(stats),
    }

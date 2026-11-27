"""Office assets (horarios.activos, migration 0050): queries of the inventory.

The history (alta, estado, área, responsable) is written by the table trigger
from the session context of `AsignacionDb`, so these queries never insert it.
Uniqueness and the área are checked here first so the requester gets a Spanish
422 instead of a constraint error; the DB checks stay the last word.
"""

from typing import cast

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.usuario import Usuario
from app.schemas.asignacion.activos import ActivoIn, ActivoPatch
from app.services import auditoria
from app.services.asignacion.sql import error_detail, not_found, rows, writing

COLUMNAS: tuple[str, ...] = (
    "codigo_activo",
    "tipo",
    "marca",
    "modelo",
    "numero_serie",
    "area_id",
    "responsable",
    "ubicacion",
    "estado",
    "fecha_compra",
    "garantia_hasta",
    "ip",
    "mac",
    "notas",
)

_SELECT = """
    select a.id, a.codigo_activo, a.tipo, a.marca, a.modelo, a.numero_serie,
           a.area_id, ar."Nombre" as area_nombre, ar."Codigo" as area_codigo,
           a.responsable, a.ubicacion, a.estado, a.fecha_compra, a.garantia_hasta,
           host(a.ip) as ip, a.mac, a.notas, a.created_at, a.updated_at
      from horarios.activos a
      join "Areas" ar on ar."Id" = a.area_id
"""

_RUTA_AREA = text(
    """
    select gp."Nombre" as sector, g."Nombre" as grupo, ar."Nombre" as area
      from "Areas" ar
      join "GruposPadres" gp on gp."Id" = ar."GrupoPadreId"
      left join "Grupos" g on g."Id" = ar."GrupoId"
     where ar."Id" = :id
    """
)

_REFERENCIAS = text(
    """
    select (select count(*) from "Atenciones" where "ActivoId" = :id) as atenciones,
           (select count(*) from horarios.vencimientos where activo_id = :id)
             as vencimientos
    """
)

# Every source of the timeline projected to the same columns, newest first.
# Insumo movements (0051): titulo = insumo, detalle = amount with unit,
# valor_anterior = motivo, valor_nuevo = linked Soporte ticket id.
# History rows moved by an acta (0052) carry acta_id, acta_numero and
# origen_acta (acta_emision / acta_anulacion); null everywhere else.
# Maintenance registros of the asset's plans (0057): titulo = plan, detalle = notas.
_EVENTOS = """
    select 'historial' as tipo, h.id, h.en, h.campo as subtipo,
           null::text as titulo, h.detalle, h.origen as estado,
           h.valor_anterior, h.valor_nuevo,
           case when h.campo = 'area' then
                  coalesce((select x."Nombre" from "Areas" x
                             where h.valor_anterior ~ '^[0-9]{1,9}$'
                               and x."Id" = h.valor_anterior::integer),
                           split_part(h.detalle, ' → ', 1))
                else h.valor_anterior end as anterior,
           case when h.campo = 'area' then
                  coalesce((select x."Nombre" from "Areas" x
                             where h.valor_nuevo ~ '^[0-9]{1,9}$'
                               and x."Id" = h.valor_nuevo::integer),
                           split_part(h.detalle, ' → ', 2))
                else h.valor_nuevo end as nuevo,
           coalesce(p.nombre_completo, u."DisplayName") as por,
           null::date as fecha,
           h.acta_id, ac.numero as acta_numero,
           case when h.acta_id is not null then h.origen end as origen_acta
      from horarios.activos_historial h
      left join horarios.perfiles p on p.id = h.por
      left join "Usuarios" u on u."Id" = h.usuario_id
      left join horarios.actas ac on ac.id = h.acta_id
     where h.activo_id = :id
    union all
    select 'atencion', t."Id", t."CreatedAt", t."Categoria",
           t."Descripcion", t."Solucion", t."Estado",
           null, null, null, null,
           u."DisplayName", t."FechaRegistro", null, null, null
      from "Atenciones" t
      left join "Usuarios" u on u."Id" = t."UsuarioId"
     where t."ActivoId" = :id
    union all
    select 'vencimiento', v.id, v.creado_en, v.tipo,
           v.nombre, v.proveedor,
           case when v.archivado then 'archivado'
                else horarios.fn_tramo_vencimiento(
                       horarios.fn_dias_para_vencer(v.fecha_vencimiento)) end,
           null, null, null, null,
           p.nombre_completo, v.fecha_vencimiento, null, null, null
      from horarios.vencimientos v
      left join horarios.perfiles p on p.id = v.creado_por
     where v.activo_id = :id
    union all
    select 'insumo', m.id, m.created_at, m.tipo_movimiento,
           i.nombre || ' (' || i.codigo || ')',
           horarios.fn_insumo_unidad(m.cantidad, i.unidad), null,
           m.motivo, m.atencion_id::text, null, null,
           coalesce(p.nombre_completo, u."DisplayName"), null, null, null, null
      from horarios.insumos_movimientos m
      join horarios.insumos i on i.id = m.insumo_id
      left join horarios.perfiles p on p.id = m.por
      left join "Usuarios" u on u."Id" = m.usuario_id
     where m.activo_id = :id
    union all
    select 'mantenimiento', r.id, r.realizado_en, 'registro',
           pl.titulo, r.notas, null, null, null, null, null,
           u."DisplayName", null, null, null, null
      from horarios.mantenimiento_registros r
      join horarios.mantenimiento_planes pl on pl.id = r.plan_id
      left join "Usuarios" u on u."Id" = r.usuario_id
     where pl.activo_id = :id
"""

_LINEA = text(
    f"""
    select e.* from ({_EVENTOS}) e
     order by e.en desc, e.id desc
     limit :limite offset :desde
    """
)
_TOTAL_LINEA = text(f"select count(*) from ({_EVENTOS}) e")


def _invalido(mensaje: str) -> HTTPException:
    return HTTPException(422, error_detail(mensaje, "23514"))


def plano(expr: str) -> str:
    """Lower case without Spanish accents (no unaccent extension installed)."""
    return f"translate(lower({expr}), 'áéíóúüñ', 'aeiouun')"


_plano = plano


def listar(
    db: Session,
    *,
    tipo: str | None,
    estado: str | None,
    area_id: int | None,
    texto: str | None,
    pagina: int,
    por_pagina: int,
) -> dict[str, object]:
    """One page of assets by code; `texto` matches every word against codigo,
    serie, marca, modelo, responsable and ubicacion."""
    palabras = (texto or "").split()[:8]
    buscable = _plano(
        "a.codigo_activo || ' ' || coalesce(a.numero_serie, '') || ' '"
        + " || coalesce(a.marca, '') || ' ' || coalesce(a.modelo, '') || ' '"
        + " || coalesce(a.responsable, '') || ' ' || coalesce(a.ubicacion, '')"
    )
    filtros = ["true"]
    params: dict[str, object] = {
        "limite": por_pagina,
        "desde": (pagina - 1) * por_pagina,
    }
    if tipo is not None:
        filtros.append("a.tipo = :tipo")
        params["tipo"] = tipo
    if estado is not None:
        filtros.append("a.estado = :estado")
        params["estado"] = estado
    if area_id is not None:
        filtros.append("a.area_id = :area_id")
        params["area_id"] = area_id
    for i, palabra in enumerate(palabras):
        filtros.append(f"{buscable} like '%' || {_plano(f':p{i}')} || '%'")
        params[f"p{i}"] = palabra
    donde = " and ".join(filtros)
    items = rows(
        db,
        text(
            f"{_SELECT} where {donde}"
            + " order by a.codigo_activo, a.id limit :limite offset :desde"
        ),
        params,
    )
    total = cast(
        int,
        db.execute(
            text(f"select count(*) from horarios.activos a where {donde}"), params
        ).scalar_one(),
    )
    return {
        "items": [dict(i) for i in items],
        "total": total,
        "pagina": pagina,
        "por_pagina": por_pagina,
    }


def ruta_area(db: Session, area_id: int) -> list[str]:
    """Names of the área path: sector › grupo › área (grupo may be missing)."""
    ruta = rows(db, _RUTA_AREA, {"id": area_id})
    partes: list[object] = (
        [ruta[0]["sector"], ruta[0]["grupo"], ruta[0]["area"]] if ruta else []
    )
    return [str(p) for p in partes if p]


def obtener(db: Session, activo_id: int) -> dict[str, object]:
    """The asset with its área path (sector › grupo › área) and link counts."""
    found = rows(db, text(f"{_SELECT} where a.id = :id"), {"id": activo_id})
    if not found:
        raise not_found()
    activo = dict(found[0])
    activo["ruta_area"] = ruta_area(db, cast(int, activo["area_id"]))
    refs = rows(db, _REFERENCIAS, {"id": activo_id})[0]
    activo["total_atenciones"] = refs["atenciones"]
    activo["total_vencimientos"] = refs["vencimientos"]
    return activo


def area_existe(db: Session, area_id: int) -> bool:
    return (
        db.execute(
            text('select 1 from "Areas" where "Id" = :id'), {"id": area_id}
        ).first()
        is not None
    )


def exigir_unicos(
    db: Session,
    codigo: str | None,
    serie: str | None,
    excepto: int | None = None,
) -> None:
    """422 when another asset already has this código or serial number."""
    if codigo is not None:
        repetido = db.execute(
            text(
                "select 1 from horarios.activos where codigo_activo = :c"
                + " and id is distinct from :e"
            ),
            {"c": codigo, "e": excepto},
        ).first()
        if repetido is not None:
            raise _invalido(f"Ya existe un activo con el código {codigo}.")
    if serie is not None:
        repetido = db.execute(
            text(
                "select 1 from horarios.activos where numero_serie = :s"
                + " and id is distinct from :e"
            ),
            {"s": serie, "e": excepto},
        ).first()
        if repetido is not None:
            raise _invalido(f"Ya existe un activo con el número de serie {serie}.")


def _exigir_area(db: Session, area_id: int) -> None:
    if not area_existe(db, area_id):
        raise _invalido("El área elegida no existe.")


def crear(db: Session, body: ActivoIn) -> dict[str, object]:
    _exigir_area(db, body.area_id)
    exigir_unicos(db, body.codigo_activo, body.numero_serie)
    sql = text(
        f"insert into horarios.activos ({', '.join(COLUMNAS)})"
        + f" values ({', '.join(f':{c}' for c in COLUMNAS)}) returning id"
    )
    with writing(db):
        nuevo = cast(int, db.execute(sql, body.model_dump()).scalar_one())
    return obtener(db, nuevo)


def actualizar(db: Session, activo_id: int, body: ActivoPatch) -> dict[str, object]:
    cambios = body.cambios()
    area = cambios.get("area_id")
    if isinstance(area, int):
        _exigir_area(db, area)
    codigo = cambios.get("codigo_activo")
    serie = cambios.get("numero_serie")
    exigir_unicos(
        db,
        codigo if isinstance(codigo, str) else None,
        serie if isinstance(serie, str) else None,
        excepto=activo_id,
    )
    with writing(db):
        if cambios:
            asignaciones = ", ".join(f"{c} = :{c}" for c in cambios)
            sql = text(
                f"update horarios.activos set {asignaciones} where id = :_id returning id"
            )
        else:
            sql = text("select id from horarios.activos where id = :_id")
        if db.execute(sql, {**cambios, "_id": activo_id}).first() is None:
            raise not_found()
    return obtener(db, activo_id)


_OTROS_VINCULOS = text(
    """
    select exists (select 1 from horarios.insumos_movimientos where activo_id = :id)
        or exists (select 1 from horarios.actas_items where activo_id = :id)
    """
)


def eliminar(db: Session, activo_id: int, user: Usuario) -> None:
    """Delete an asset nobody points at; with tickets, expirations, insumo
    movements or actas de entrega: 409 (the suggestion is the «Baja» estado,
    never applied here)."""
    activo = obtener(db, activo_id)
    if activo["total_atenciones"] or activo["total_vencimientos"]:
        raise HTTPException(
            409,
            error_detail(
                "Este activo tiene atenciones o vencimientos vinculados:"
                + " cámbialo a estado «Baja» en lugar de eliminarlo.",
                None,
            ),
        )
    if db.execute(_OTROS_VINCULOS, {"id": activo_id}).scalar():
        raise HTTPException(
            409,
            error_detail(
                "Este activo tiene movimientos de insumos o actas de entrega vinculados:"
                + " cámbialo a estado «Baja» en lugar de eliminarlo.",
                None,
            ),
        )
    with writing(db):
        _ = db.execute(text("delete from horarios.activos where id = :id"), {"id": activo_id})
        auditoria.registrar(
            db,
            user,
            "eliminar",
            "Activo",
            activo_id,
            f"{activo['codigo_activo']} ({activo['tipo']}, {activo['area_nombre']})",
        )


def historial(
    db: Session, activo_id: int, pagina: int, por_pagina: int
) -> dict[str, object]:
    """Timeline of the asset: history rows, linked Soporte tickets and linked
    expirations, newest first."""
    _ = obtener(db, activo_id)
    params: dict[str, object] = {
        "id": activo_id,
        "limite": por_pagina,
        "desde": (pagina - 1) * por_pagina,
    }
    items = rows(db, _LINEA, params)
    total = cast(int, db.execute(_TOTAL_LINEA, {"id": activo_id}).scalar_one())
    return {
        "items": [dict(i) for i in items],
        "total": total,
        "pagina": pagina,
        "por_pagina": por_pagina,
    }


def opciones(
    db: Session, texto: str | None, limite: int, area_id: int | None = None
) -> list[dict[str, object]]:
    """Short list for pickers (tickets, warranties, actas): id, código, tipo,
    marca/modelo, serie, área and the open acta borrador holding it (0052).

    `area_id` keeps only the assets of that área (Soporte ticket form)."""
    palabras = (texto or "").split()[:5]
    buscable = _plano(
        "a.codigo_activo || ' ' || coalesce(a.numero_serie, '') || ' '"
        + " || coalesce(a.marca, '') || ' ' || coalesce(a.modelo, '')"
    )
    filtros = ["true"] + [
        f"{buscable} like '%' || {_plano(f':p{i}')} || '%'" for i in range(len(palabras))
    ]
    if area_id is not None:
        filtros.append("a.area_id = :area_id")
    sql = text(
        """
        select a.id, a.codigo_activo, a.tipo, a.marca, a.modelo, a.numero_serie, a.estado,
               a.area_id, ar."Nombre" as area_nombre,
               (select min(i.acta_id) from horarios.actas_items i
                  join horarios.actas t on t.id = i.acta_id
                 where i.activo_id = a.id and t.estado = 'borrador') as acta_borrador_id
          from horarios.activos a join "Areas" ar on ar."Id" = a.area_id
         where """
        + " and ".join(filtros)
        + " order by a.codigo_activo limit :limite"
    )
    params: dict[str, object] = {"limite": limite, "area_id": area_id}
    params.update({f"p{i}": p for i, p in enumerate(palabras)})
    return [dict(r) for r in rows(db, sql, params)]

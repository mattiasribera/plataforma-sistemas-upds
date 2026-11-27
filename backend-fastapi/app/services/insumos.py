"""Insumos (horarios.insumos + insumos_movimientos, migration 0051): queries.

The stock is derived (`horarios.v_insumos_stock`). Postgres owns the stock
rules: the movements trigger locks the insumo row, refuses a salida above the
stock (SQLSTATE LS409 -> 409 through `writing`) and sends the low-stock aviso.
Uniqueness and the linked rows are checked here first so the requester gets a
Spanish 422 instead of a constraint error.
"""

from datetime import date
from typing import cast

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.models.usuario import Usuario
from app.schemas.asignacion.insumos import InsumoIn, InsumoPatch, MovimientoIn
from app.services import auditoria
from app.services.asignacion.sql import error_detail, not_found, rows, writing

COLUMNAS: tuple[str, ...] = (
    "codigo",
    "nombre",
    "tipo",
    "unidad",
    "stock_minimo",
    "compatible_con",
    "notas",
    "activo",
)
ULTIMOS_MOVIMIENTOS = 10

_SELECT = """
    select s.id, s.codigo, s.nombre, s.tipo, s.unidad, s.stock_minimo, s.compatible_con,
           s.notas, s.activo, s.created_at, s.updated_at, s.stock, s.bajo_minimo
      from horarios.v_insumos_stock s
"""

_MOVIMIENTOS = """
    select m.id, m.insumo_id, i.codigo as insumo_codigo, i.nombre as insumo_nombre,
           i.unidad, m.tipo_movimiento, m.cantidad,
           horarios.fn_insumo_delta(m.tipo_movimiento, m.cantidad) as delta,
           m.area_id, ar."Nombre" as area_nombre,
           m.activo_id, ac.codigo_activo as activo_codigo,
           m.atencion_id, m.motivo, m.referencia, m.usuario_id,
           coalesce(p.nombre_completo, u."DisplayName") as por, m.created_at
      from horarios.insumos_movimientos m
      join horarios.insumos i on i.id = m.insumo_id
      left join "Areas" ar on ar."Id" = m.area_id
      left join horarios.activos ac on ac.id = m.activo_id
      left join horarios.perfiles p on p.id = m.por
      left join "Usuarios" u on u."Id" = m.usuario_id
"""

_INSERT_MOVIMIENTO = text(
    """
    insert into horarios.insumos_movimientos
           (insumo_id, tipo_movimiento, cantidad, area_id, activo_id, atencion_id,
            acta_id, motivo, referencia, usuario_id, por)
    values (:insumo_id, :tipo_movimiento, :cantidad, :area_id, :activo_id, :atencion_id,
            :acta_id, :motivo, :referencia, :usuario_id,
            -- without a session context (Soporte routes) the perfil of usuario_id
            coalesce((select p.id from horarios.perfiles p where p.usuario_id = :usuario_id),
                     horarios.fn_usuario_actual()))
    returning id
    """
)


def _invalido(mensaje: str) -> HTTPException:
    return HTTPException(422, error_detail(mensaje, "23514"))


def _conflicto(mensaje: str) -> HTTPException:
    return HTTPException(409, error_detail(mensaje, None))


def _plano(expr: str) -> str:
    """Lower case without Spanish accents (no unaccent extension installed)."""
    return f"translate(lower({expr}), 'áéíóúüñ', 'aeiouun')"


def _filtro_texto(
    texto: str | None, columnas: str, filtros: list[str], params: dict[str, object]
) -> None:
    buscable = _plano(columnas)
    for i, palabra in enumerate((texto or "").split()[:8]):
        filtros.append(f"{buscable} like '%' || {_plano(f':p{i}')} || '%'")
        params[f"p{i}"] = palabra


def _pagina(
    db: Session,
    sql: str,
    donde: str,
    params: dict[str, object],
    pagina: int,
    por_pagina: int,
) -> tuple[list[dict[str, object]], int]:
    con_pagina = {**params, "limite": por_pagina, "desde": (pagina - 1) * por_pagina}
    items = rows(db, text(f"{sql} limit :limite offset :desde"), con_pagina)
    total = cast(
        int, db.execute(text(f"select count(*) from ({donde}) t"), params).scalar_one()
    )
    return [dict(i) for i in items], total


# --- catalogue ------------------------------------------------------------------------


def listar(
    db: Session,
    *,
    tipo: str | None,
    texto: str | None,
    bajo_minimo: bool,
    incluir_inactivos: bool,
    pagina: int,
    por_pagina: int,
) -> dict[str, object]:
    """One page of insumos by code with their stock; `texto` matches every word
    against código, nombre and compatible_con."""
    filtros = ["true"]
    params: dict[str, object] = {}
    if not incluir_inactivos:
        filtros.append("s.activo")
    if tipo is not None:
        filtros.append("s.tipo = :tipo")
        params["tipo"] = tipo
    if bajo_minimo:
        filtros.append("s.bajo_minimo")
    _filtro_texto(
        texto,
        "s.codigo || ' ' || s.nombre || ' ' || coalesce(s.compatible_con, '')",
        filtros,
        params,
    )
    donde = f"{_SELECT} where {' and '.join(filtros)}"
    items, total = _pagina(
        db, f"{donde} order by s.codigo, s.id", donde, params, pagina, por_pagina
    )
    return {"items": items, "total": total, "pagina": pagina, "por_pagina": por_pagina}


def _uno(db: Session, insumo_id: int) -> dict[str, object]:
    found = rows(db, text(f"{_SELECT} where s.id = :id"), {"id": insumo_id})
    if not found:
        raise not_found()
    return dict(found[0])


def obtener(db: Session, insumo_id: int) -> dict[str, object]:
    """The insumo with its stock and its latest movements."""
    insumo = _uno(db, insumo_id)
    insumo["movimientos"] = [
        dict(m)
        for m in rows(
            db,
            text(
                f"{_MOVIMIENTOS} where m.insumo_id = :id"
                + " order by m.created_at desc, m.id desc limit :limite"
            ),
            {"id": insumo_id, "limite": ULTIMOS_MOVIMIENTOS},
        )
    ]
    return insumo


def _exigir_codigo_unico(
    db: Session, codigo: str | None, excepto: int | None = None
) -> None:
    if codigo is None:
        return
    repetido = db.execute(
        text(
            "select 1 from horarios.insumos where codigo = :c and id is distinct from :e"
        ),
        {"c": codigo, "e": excepto},
    ).first()
    if repetido is not None:
        raise _invalido(f"Ya existe un insumo con el código {codigo}.")


def _detalle(insumo: dict[str, object]) -> str:
    return f"{insumo['codigo']} ({insumo['nombre']})"


def crear(db: Session, body: InsumoIn, user: Usuario) -> dict[str, object]:
    _exigir_codigo_unico(db, body.codigo)
    sql = text(
        f"insert into horarios.insumos ({', '.join(COLUMNAS)})"
        + f" values ({', '.join(f':{c}' for c in COLUMNAS)}) returning id"
    )
    with writing(db):
        nuevo = cast(int, db.execute(sql, body.model_dump()).scalar_one())
        auditoria.registrar(
            db, user, "crear", "Insumo", nuevo, f"{body.codigo} ({body.nombre})"
        )
    return _uno(db, nuevo)


def actualizar(
    db: Session, insumo_id: int, body: InsumoPatch, user: Usuario
) -> dict[str, object]:
    antes = _uno(db, insumo_id)
    cambios = body.cambios()
    codigo = cambios.get("codigo")
    _exigir_codigo_unico(
        db, codigo if isinstance(codigo, str) else None, excepto=insumo_id
    )
    if cambios:
        asignaciones = ", ".join(f"{c} = :{c}" for c in cambios)
        with writing(db):
            _ = db.execute(
                text(f"update horarios.insumos set {asignaciones} where id = :_id"),
                {**cambios, "_id": insumo_id},
            )
            auditoria.registrar(
                db,
                user,
                "editar",
                "Insumo",
                insumo_id,
                auditoria.diff({c: antes[c] for c in cambios}, cambios),
            )
    return _uno(db, insumo_id)


def eliminar(db: Session, insumo_id: int, user: Usuario) -> None:
    """Delete an insumo without movements; with movements: 409 (desactivar)."""
    insumo = _uno(db, insumo_id)
    con_movimientos = db.execute(
        text(
            "select 1 from horarios.insumos_movimientos where insumo_id = :id limit 1"
        ),
        {"id": insumo_id},
    ).first()
    if con_movimientos is not None:
        raise _conflicto(
            "Este insumo tiene movimientos registrados: desactívalo en lugar de eliminarlo."
        )
    with writing(db):
        _ = db.execute(
            text("delete from horarios.insumos where id = :id"), {"id": insumo_id}
        )
        auditoria.registrar(db, user, "eliminar", "Insumo", insumo_id, _detalle(insumo))


# --- movements ------------------------------------------------------------------------


def _existe(db: Session, sql: str, valor: int) -> bool:
    return db.execute(text(sql), {"v": valor}).first() is not None


def validar_vinculos(
    db: Session, area_id: int | None, activo_id: int | None, atencion_id: int | None
) -> None:
    """422 when a linked área, asset or Soporte ticket does not exist."""
    if area_id is not None and not _existe(
        db, 'select 1 from "Areas" where "Id" = :v', area_id
    ):
        raise _invalido("El área elegida no existe.")
    if activo_id is not None and not _existe(
        db, "select 1 from horarios.activos where id = :v", activo_id
    ):
        raise _invalido("El activo elegido no existe.")
    if atencion_id is not None and not _existe(
        db, 'select 1 from "Atenciones" where "Id" = :v', atencion_id
    ):
        raise _invalido(f"La atención #{atencion_id} no existe.")


def insertar_movimiento(db: Session, insumo_id: int, datos: dict[str, object]) -> int:
    """Insert one ledger row in the current transaction (no commit). The
    trigger may raise LS409 (stock insuficiente): the caller maps it.
    `usuario_id` None: the trigger takes it from app.usuario_id."""
    params: dict[str, object] = {
        "usuario_id": None,
        "area_id": None,
        "activo_id": None,
        "atencion_id": None,
        "acta_id": None,
        "motivo": None,
        "referencia": None,
        **datos,
        "insumo_id": insumo_id,
    }
    return cast(int, db.execute(_INSERT_MOVIMIENTO, params).scalar_one())


class InsumoNoDisponible(Exception):
    """A resolve line points at a missing or inactive insumo (message in Spanish)."""


class StockInsuficiente(Exception):
    """A resolve line exceeds the stock (message in Spanish, from the trigger)."""


def consumir_en_atencion(
    db: Session,
    lineas: list[tuple[int, int]],
    *,
    atencion_id: int,
    area_id: int | None,
    activo_id: int | None,
    usuario_id: int,
) -> None:
    """One salida per `(insumo_id, cantidad)` linked to a Soporte ticket, in
    the caller's transaction (no commit). On error the caller rolls back."""
    for insumo_id, cantidad in lineas:
        fila = db.execute(
            text("select codigo, activo from horarios.insumos where id = :id"),
            {"id": insumo_id},
        ).first()
        if fila is None:
            raise InsumoNoDisponible(f"El insumo {insumo_id} no existe.")
        codigo = cast(str, fila[0])
        if not fila[1]:
            raise InsumoNoDisponible(f"El insumo {codigo} está desactivado.")
        try:
            with db.begin_nested():
                _ = insertar_movimiento(
                    db,
                    insumo_id,
                    {
                        "tipo_movimiento": "salida",
                        "cantidad": cantidad,
                        "area_id": area_id,
                        "activo_id": activo_id,
                        "atencion_id": atencion_id,
                        "motivo": f"Atención #{atencion_id}",
                        "usuario_id": usuario_id,
                    },
                )
        except DBAPIError as exc:
            if getattr(exc.orig, "sqlstate", None) != "LS409":
                raise
            diag = getattr(exc.orig, "diag", None)
            mensaje = cast(str | None, getattr(diag, "message_primary", None))
            raise StockInsuficiente(
                f"{mensaje or 'Stock insuficiente'} de {codigo}."
            ) from None


def registrar_movimiento(
    db: Session, insumo_id: int, body: MovimientoIn
) -> dict[str, object]:
    """One movement, committed; returns it with the resulting stock."""
    insumo = _uno(db, insumo_id)
    if not insumo["activo"]:
        raise _conflicto(
            "Este insumo está desactivado: actívalo para registrar movimientos."
        )
    validar_vinculos(db, body.area_id, body.activo_id, body.atencion_id)
    with writing(db):
        nuevo = insertar_movimiento(db, insumo_id, body.model_dump())
    movimiento = dict(
        rows(db, text(f"{_MOVIMIENTOS} where m.id = :id"), {"id": nuevo})[0]
    )
    despues = _uno(db, insumo_id)
    return {
        "movimiento": movimiento,
        "stock": despues["stock"],
        "bajo_minimo": despues["bajo_minimo"],
    }


def movimientos(
    db: Session,
    *,
    insumo_id: int | None,
    tipo: str | None,
    desde: date | None,
    hasta: date | None,
    area_id: int | None,
    activo_id: int | None,
    atencion_id: int | None,
    pagina: int,
    por_pagina: int,
) -> dict[str, object]:
    """Ledger rows, newest first; dates are La Paz calendar days."""
    filtros = ["true"]
    params: dict[str, object] = {}
    for columna, dato in (
        ("insumo_id", insumo_id),
        ("tipo_movimiento", tipo),
        ("area_id", area_id),
        ("activo_id", activo_id),
        ("atencion_id", atencion_id),
    ):
        if dato is not None:
            filtros.append(f"m.{columna} = :{columna}")
            params[columna] = dato
    dia = "(m.created_at at time zone 'America/La_Paz')::date"
    if desde is not None:
        filtros.append(f"{dia} >= :f_desde")
        params["f_desde"] = desde
    if hasta is not None:
        filtros.append(f"{dia} <= :f_hasta")
        params["f_hasta"] = hasta
    donde = f"{_MOVIMIENTOS} where {' and '.join(filtros)}"
    items, total = _pagina(
        db,
        f"{donde} order by m.created_at desc, m.id desc",
        donde,
        params,
        pagina,
        por_pagina,
    )
    return {"items": items, "total": total, "pagina": pagina, "por_pagina": por_pagina}


def de_atencion(db: Session, atencion_id: int) -> list[dict[str, object]]:
    """Insumos consumed by a Soporte ticket (its salidas), oldest first."""
    return [
        dict(m)
        for m in rows(
            db,
            text(f"{_MOVIMIENTOS} where m.atencion_id = :id order by m.id"),
            {"id": atencion_id},
        )
    ]


# --- panels and pickers -----------------------------------------------------------------


def bajo_minimo(db: Session) -> dict[str, object]:
    """Active insumos below their mínimo, lowest stock first (Centro de control)."""
    items = [
        dict(i)
        for i in rows(
            db,
            text(
                """
                select s.id, s.codigo, s.nombre, s.tipo, s.unidad, s.stock, s.stock_minimo
                  from horarios.v_insumos_stock s
                 where s.bajo_minimo
                 order by s.stock - s.stock_minimo, s.codigo
                """
            ),
        )
    ]
    return {"conteo": len(items), "items": items}


def opciones(db: Session, texto: str | None, limite: int) -> list[dict[str, object]]:
    """Short list of active insumos with stock for pickers (Soporte resolve)."""
    filtros = ["s.activo"]
    params: dict[str, object] = {"limite": limite}
    _filtro_texto(texto, "s.codigo || ' ' || s.nombre", filtros, params)
    sql = text(
        """
        select s.id, s.codigo, s.nombre, s.tipo, s.unidad, s.stock, s.stock_minimo
          from horarios.v_insumos_stock s
         where """
        + " and ".join(filtros)
        + " order by s.nombre, s.codigo limit :limite"
    )
    return [dict(r) for r in rows(db, sql, params)]

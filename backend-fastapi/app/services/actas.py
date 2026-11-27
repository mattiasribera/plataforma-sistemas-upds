"""Actas de entrega (horarios.actas, migration 0052): drafts, emit, annul, firma.

A borrador has no number and can be edited or deleted. Emitting is one
transaction: the number comes from `actas_correlativos` (INSERT … ON CONFLICT
DO UPDATE: the counter row lock serializes concurrent emits, and a rollback
gives the number back), every asset moves to the acta's área / receptor /
ubicación (the history trigger attributes it to the session user), every
insumo leaves the stock through a salida linked to the acta. Annulling is the
inverse, Jefe only: the assets go back to the snapshot kept in the items
unless one changed after the acta, and compensating entradas return the
insumos (the original salidas stay, the ledger is immutable).

A devolución (tipo `devolucion`, 0054) carries assets only, each with its
`estado_destino`: emitting sets that estado, releases the responsable and
moves `en_deposito` assets to the acta área (and ubicación destino), while
`baja` assets keep their área; its annulment also restores the estado. Both
tipos share the ACTA-YYYY-NNN sequence.
"""

from collections.abc import Generator, Sequence
from contextlib import contextmanager
from datetime import date
from typing import cast

from fastapi import HTTPException
from sqlalchemy import RowMapping, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.core.security import actua_como_jefe
from app.models.usuario import Usuario
from app.schemas.asignacion.actas import ActaIn, ActaPatch, ItemIn
from app.services import activos, auditoria, insumos
from app.services.asignacion import fotos
from app.services.asignacion.sql import error_detail, not_found, rows, writing

CARPETA_FIRMAS = "actas"
ENTIDAD = "acta"
DEVOLUCION = "devolucion"

_SELECT = """
    select a.id, a.tipo, a.numero, a.anio, a.area_id, ar."Nombre" as area_nombre,
           ar."Codigo" as area_codigo, a.receptor_nombre, a.receptor_ci, a.receptor_cargo,
           a.ubicacion_destino, a.emisor_id, ue."DisplayName" as emisor_nombre,
           a.observaciones, a.estado, a.emitida_en, a.emitida_por,
           up."DisplayName" as emitida_por_nombre, a.anulada_en, a.anulada_por,
           ua."DisplayName" as anulada_por_nombre, a.motivo_anulacion, a.firma_tipo,
           a.firma_path is not null as tiene_firma, a.created_at, a.updated_at,
           (select count(*) from horarios.actas_items i where i.acta_id = a.id)::integer
             as total_items
      from horarios.actas a
      join "Areas" ar on ar."Id" = a.area_id
      join "Usuarios" ue on ue."Id" = a.emisor_id
      left join "Usuarios" up on up."Id" = a.emitida_por
      left join "Usuarios" ua on ua."Id" = a.anulada_por
"""

_ITEMS = text(
    """
    select i.id, i.activo_id, i.insumo_id, i.cantidad, i.area_anterior_id,
           ara."Nombre" as area_anterior_nombre, i.responsable_anterior,
           i.ubicacion_anterior, i.estado_anterior, i.estado_destino, i.movimiento_id,
           ac.codigo_activo, ac.tipo as activo_tipo, ac.marca, ac.modelo, ac.numero_serie,
           ac.estado as activo_estado,
           s.codigo as insumo_codigo, s.nombre as insumo_nombre, s.unidad, s.stock,
           s.activo as insumo_activo
      from horarios.actas_items i
      left join horarios.activos ac on ac.id = i.activo_id
      left join horarios.v_insumos_stock s on s.id = i.insumo_id
      left join "Areas" ara on ara."Id" = i.area_anterior_id
     where i.acta_id = :id
     order by i.activo_id is null, coalesce(ac.codigo_activo, s.codigo), i.id
    """
)

_DIA = "((coalesce(a.emitida_en, a.created_at)) at time zone 'America/La_Paz')::date"


def _invalido(mensaje: str) -> HTTPException:
    return HTTPException(422, error_detail(mensaje, "23514"))


def _conflicto(mensaje: str, code: str | None = None) -> HTTPException:
    return HTTPException(409, error_detail(mensaje, code))


@contextmanager
def _transaccion(db: Session) -> Generator[None]:
    """`writing` plus a rollback when the block refuses with an HTTP error, so
    nothing done before the refusal (counter, asset moves) survives."""
    try:
        with writing(db):
            yield
    except HTTPException:
        db.rollback()
        raise


# --- reads --------------------------------------------------------------------------------


def listar(
    db: Session,
    *,
    estado: str | None,
    area_id: int | None,
    texto: str | None,
    tipo: str | None = None,
    desde: date | None,
    hasta: date | None,
    pagina: int,
    por_pagina: int,
) -> dict[str, object]:
    """Newest first; `texto` matches every word against número and receptor;
    `desde`/`hasta` are La Paz days of the emission (creation for a borrador)."""
    filtros = ["true"]
    params: dict[str, object] = {}
    if estado is not None:
        filtros.append("a.estado = :estado")
        params["estado"] = estado
    if area_id is not None:
        filtros.append("a.area_id = :area_id")
        params["area_id"] = area_id
    if tipo is not None:
        filtros.append("a.tipo = :tipo")
        params["tipo"] = tipo
    if desde is not None:
        filtros.append(f"{_DIA} >= :desde")
        params["desde"] = desde
    if hasta is not None:
        filtros.append(f"{_DIA} <= :hasta")
        params["hasta"] = hasta
    buscable = activos.plano(
        "coalesce(a.numero, '') || ' ' || a.receptor_nombre || ' ' || coalesce(a.receptor_ci, '')"
    )
    for i, palabra in enumerate((texto or "").split()[:8]):
        filtros.append(f"{buscable} like '%' || {activos.plano(f':p{i}')} || '%'")
        params[f"p{i}"] = palabra
    donde = " and ".join(filtros)
    items = rows(
        db,
        text(f"{_SELECT} where {donde} order by a.created_at desc, a.id desc limit :limite offset :desde_fila"),
        {**params, "limite": por_pagina, "desde_fila": (pagina - 1) * por_pagina},
    )
    total = cast(
        int,
        db.execute(text(f"select count(*) from horarios.actas a where {donde}"), params).scalar_one(),
    )
    return {"items": [dict(i) for i in items], "total": total, "pagina": pagina, "por_pagina": por_pagina}


def _cabecera(db: Session, acta_id: int, bloquear: bool = False) -> dict[str, object]:
    sql = f"{_SELECT} where a.id = :id"
    if bloquear:
        sql += " for update of a"
    found = rows(db, text(sql), {"id": acta_id})
    if not found:
        raise not_found()
    return dict(found[0])


def items_de(db: Session, acta_id: int) -> list[dict[str, object]]:
    return [dict(i) for i in rows(db, _ITEMS, {"id": acta_id})]


def obtener(db: Session, acta_id: int) -> dict[str, object]:
    """The acta with its área path and its items expanded."""
    acta = _cabecera(db, acta_id)
    acta["ruta_area"] = activos.ruta_area(db, cast(int, acta["area_id"]))
    acta["items"] = items_de(db, acta_id)
    return acta


def firma_path(db: Session, acta_id: int) -> str | None:
    fila = db.execute(text("select firma_path from horarios.actas where id = :id"), {"id": acta_id}).first()
    if fila is None:
        raise not_found()
    return cast(str | None, fila[0])


# --- drafts ---------------------------------------------------------------------------------


def _validar_tipo(tipo: str, items: Sequence[ItemIn]) -> None:
    """A devolución carries assets only, each with its estado destino; an entrega
    line never has one (422)."""
    for item in items:
        if tipo == DEVOLUCION:
            if item.insumo_id is not None:
                raise _invalido("Un acta de devolución solo lleva activos, no insumos.")
            if item.estado_destino is None:
                raise _invalido("Elige el estado destino de cada activo devuelto.")
        elif item.estado_destino is not None:
            raise _invalido("El estado destino solo aplica a un acta de devolución.")


def _validar(
    db: Session, area_id: int | None, items: Sequence[ItemIn], acta_id: int | None, tipo: str
) -> None:
    """422 for unknown references or lines that do not fit the tipo, 409 for a
    baja asset, an asset in another open borrador or an inactive insumo (the DB
    trigger is the last word)."""
    _validar_tipo(tipo, items)
    if area_id is not None and not activos.area_existe(db, area_id):
        raise _invalido("El área elegida no existe.")
    for item in items:
        if item.activo_id is not None:
            fila = rows(
                db,
                text(
                    """
                    select a.codigo_activo, a.estado,
                           (select min(i.acta_id) from horarios.actas_items i
                              join horarios.actas t on t.id = i.acta_id
                             where i.activo_id = a.id and t.estado = 'borrador'
                               and i.acta_id is distinct from :acta) as otra
                      from horarios.activos a where a.id = :id
                    """
                ),
                {"id": item.activo_id, "acta": acta_id},
            )
            if not fila:
                raise _invalido(f"El activo #{item.activo_id} no existe.")
            if fila[0]["estado"] == "baja":
                raise _conflicto(f"El activo {fila[0]['codigo_activo']} está dado de baja.")
            if fila[0]["otra"] is not None:
                raise _conflicto(
                    f"El activo {fila[0]['codigo_activo']} ya está en otro borrador de acta"
                    + f" (#{fila[0]['otra']})."
                )
        if item.insumo_id is not None:
            fila = rows(
                db,
                text("select codigo, activo from horarios.insumos where id = :id"),
                {"id": item.insumo_id},
            )
            if not fila:
                raise _invalido(f"El insumo #{item.insumo_id} no existe.")
            if not fila[0]["activo"]:
                raise _conflicto(f"El insumo {fila[0]['codigo']} está desactivado.")


def _guardar_items(db: Session, acta_id: int, items: Sequence[ItemIn]) -> None:
    _ = db.execute(text("delete from horarios.actas_items where acta_id = :id"), {"id": acta_id})
    for item in items:
        _ = db.execute(
            text(
                """
                insert into horarios.actas_items
                       (acta_id, activo_id, insumo_id, cantidad, estado_destino)
                values (:acta, :activo, :insumo, :cantidad, :destino)
                """
            ),
            {
                "acta": acta_id,
                "activo": item.activo_id,
                "insumo": item.insumo_id,
                "cantidad": item.cantidad,
                "destino": item.estado_destino,
            },
        )


def _detalle(acta: dict[str, object]) -> str:
    if acta.get("tipo") == DEVOLUCION:
        return (
            f"Devolución {acta['numero'] or 'borrador'} ← {acta['receptor_nombre']}"
            + f" ({acta['area_nombre']})"
        )
    return f"{acta['numero'] or 'Borrador'} → {acta['receptor_nombre']} ({acta['area_nombre']})"


def crear(db: Session, body: ActaIn, user: Usuario) -> dict[str, object]:
    _validar(db, body.area_id, body.items, None, body.tipo)
    with _transaccion(db):
        nuevo = cast(
            int,
            db.execute(
                text(
                    """
                    insert into horarios.actas
                           (tipo, area_id, receptor_nombre, receptor_ci, receptor_cargo,
                            ubicacion_destino, observaciones, emisor_id)
                    values (:tipo, :area_id, :receptor_nombre, :receptor_ci, :receptor_cargo,
                            :ubicacion_destino, :observaciones, :emisor)
                    returning id
                    """
                ),
                {**body.datos(), "emisor": user.id},
            ).scalar_one(),
        )
        _guardar_items(db, nuevo, body.items)
        db.flush()
        auditoria.registrar(db, user, "crear", ENTIDAD, nuevo, _detalle(_cabecera(db, nuevo)))
    return obtener(db, nuevo)


def _exigir_borrador(acta: dict[str, object]) -> None:
    if acta["estado"] != "borrador":
        raise _conflicto("Solo se puede modificar un acta en borrador.")


def actualizar(db: Session, acta_id: int, body: ActaPatch, user: Usuario) -> dict[str, object]:
    cambios = body.cambios()
    area = cambios.get("area_id")
    tipo = cast(str, _cabecera(db, acta_id)["tipo"])
    _validar(db, area if isinstance(area, int) else None, body.items or [], acta_id, tipo)
    with _transaccion(db):
        acta = _cabecera(db, acta_id, bloquear=True)
        _exigir_borrador(acta)
        if cambios:
            asignaciones = ", ".join(f"{c} = :{c}" for c in cambios)
            _ = db.execute(
                text(f"update horarios.actas set {asignaciones} where id = :_id"),
                {**cambios, "_id": acta_id},
            )
        if body.items is not None:
            _guardar_items(db, acta_id, body.items)
        auditoria.registrar(db, user, "editar", ENTIDAD, acta_id, _detalle(_cabecera(db, acta_id)))
    return obtener(db, acta_id)


def eliminar(db: Session, acta_id: int, user: Usuario) -> None:
    with _transaccion(db):
        acta = _cabecera(db, acta_id, bloquear=True)
        _exigir_borrador(acta)
        anterior = firma_path(db, acta_id)
        _ = db.execute(text("delete from horarios.actas where id = :id"), {"id": acta_id})
        auditoria.registrar(db, user, "eliminar", ENTIDAD, acta_id, _detalle(acta))
    fotos.borrar([anterior], CARPETA_FIRMAS)


# --- emit -------------------------------------------------------------------------------------


def _siguiente_numero(db: Session) -> tuple[int, str]:
    anio = cast(
        int,
        db.execute(text("select extract(year from now() at time zone 'America/La_Paz')::integer")).scalar_one(),
    )
    ultimo = cast(
        int,
        db.execute(
            text(
                """
                insert into horarios.actas_correlativos as c (anio, ultimo) values (:anio, 1)
                on conflict (anio) do update set ultimo = c.ultimo + 1
                returning ultimo
                """
            ),
            {"anio": anio},
        ).scalar_one(),
    )
    return anio, f"ACTA-{anio}-{ultimo:03d}"


def _lineas(db: Session, acta_id: int) -> list[RowMapping]:
    """Items with the asset row locked (FOR UPDATE) and the insumo state."""
    return rows(
        db,
        text(
            """
            select i.id, i.activo_id, i.insumo_id, i.cantidad, i.area_anterior_id,
                   i.responsable_anterior, i.ubicacion_anterior, i.estado_anterior,
                   i.estado_destino, ac.codigo_activo, ac.estado, ac.area_id, ac.responsable, ac.ubicacion,
                   s.codigo as insumo_codigo, s.activo as insumo_activo
              from horarios.actas_items i
              left join horarios.activos ac on ac.id = i.activo_id
              left join horarios.insumos s on s.id = i.insumo_id
             where i.acta_id = :id
             order by i.id
               for update of i
            """
        ),
        {"id": acta_id},
    )


def _bloquear_activos(db: Session, lineas: Sequence[RowMapping]) -> None:
    ids = [cast(int, linea["activo_id"]) for linea in lineas if linea["activo_id"] is not None]
    if ids:
        _ = db.execute(
            text("select id from horarios.activos where id = any(:ids) order by id for update"),
            {"ids": ids},
        ).all()


def _movimiento(db: Session, insumo_id: int, codigo: str, datos: dict[str, object]) -> int:
    """One ledger row; LS409 (stock) becomes a 409 naming the insumo."""
    try:
        with db.begin_nested():
            return insumos.insertar_movimiento(db, insumo_id, datos)
    except DBAPIError as exc:
        if getattr(exc.orig, "sqlstate", None) != "LS409":
            raise
        diag = getattr(exc.orig, "diag", None)
        mensaje = cast(str | None, getattr(diag, "message_primary", None))
        raise _conflicto(f"{mensaje or 'Stock insuficiente'} de {codigo}.", "LS409") from None


def _origen_historial(db: Session, acta_id: int | None, origen: str | None) -> None:
    """Transaction-local context read by fn_trg_activos_historial (0052): the
    asset history rows written meanwhile carry this acta and origen. Called
    again with None to clear it before the transaction goes on."""
    _ = db.execute(
        text("select set_config('app.acta_id', :a, true), set_config('app.acta_origen', :o, true)"),
        {"a": "" if acta_id is None else str(acta_id), "o": origen or ""},
    )


def emitir(db: Session, acta_id: int, user: Usuario) -> dict[str, object]:
    with _transaccion(db):
        acta = _cabecera(db, acta_id, bloquear=True)
        if acta["estado"] != "borrador":
            raise _conflicto("Esta acta ya fue emitida.")
        _bloquear_activos(db, _lineas(db, acta_id))
        lineas = _lineas(db, acta_id)
        if not lineas:
            raise _invalido("Agrega al menos un activo o insumo para emitir el acta.")
        for linea in lineas:
            if linea["activo_id"] is not None and linea["estado"] == "baja":
                raise _conflicto(f"El activo {linea['codigo_activo']} está dado de baja.")
            if linea["insumo_id"] is not None and not linea["insumo_activo"]:
                raise _conflicto(f"El insumo {linea['insumo_codigo']} está desactivado.")
        devolucion = acta["tipo"] == DEVOLUCION
        if devolucion and any(
            linea["insumo_id"] is not None or linea["estado_destino"] is None for linea in lineas
        ):
            raise _invalido("Cada línea de una devolución es un activo con su estado destino.")
        anio, numero = _siguiente_numero(db)
        _origen_historial(db, acta_id, "acta_devolucion" if devolucion else "acta_emision")
        for linea in lineas:
            if linea["activo_id"] is not None:
                _ = db.execute(
                    text(
                        """
                        update horarios.actas_items
                           set area_anterior_id = :area, responsable_anterior = :resp,
                               ubicacion_anterior = :ubic, estado_anterior = :estado
                         where id = :id
                        """
                    ),
                    {
                        "area": linea["area_id"],
                        "resp": linea["responsable"],
                        "ubic": linea["ubicacion"],
                        "estado": linea["estado"],
                        "id": linea["id"],
                    },
                )
                if devolucion:
                    _devolver_activo(db, acta, linea)
                    continue
                _ = db.execute(
                    text(
                        """
                        update horarios.activos
                           set area_id = :area, responsable = :resp,
                               ubicacion = coalesce(:ubic, ubicacion)
                         where id = :id
                        """
                    ),
                    {
                        "area": acta["area_id"],
                        "resp": acta["receptor_nombre"],
                        "ubic": acta["ubicacion_destino"],
                        "id": linea["activo_id"],
                    },
                )
            else:
                movimiento = _movimiento(
                    db,
                    cast(int, linea["insumo_id"]),
                    cast(str, linea["insumo_codigo"]),
                    {
                        "tipo_movimiento": "salida",
                        "cantidad": linea["cantidad"],
                        "area_id": acta["area_id"],
                        "acta_id": acta_id,
                        "motivo": f"Entrega {numero}",
                    },
                )
                _ = db.execute(
                    text("update horarios.actas_items set movimiento_id = :m where id = :id"),
                    {"m": movimiento, "id": linea["id"]},
                )
        _origen_historial(db, None, None)
        _ = db.execute(
            text(
                """
                update horarios.actas
                   set estado = 'emitida', numero = :numero, anio = :anio,
                       emitida_en = now(), emitida_por = :por
                 where id = :id
                """
            ),
            {"numero": numero, "anio": anio, "por": user.id, "id": acta_id},
        )
        auditoria.registrar(db, user, "emitir", ENTIDAD, acta_id, _detalle({**acta, "numero": numero}))
    return obtener(db, acta_id)


def _devolver_activo(db: Session, acta: dict[str, object], linea: RowMapping) -> None:
    """Devolución of one asset: its estado destino, responsable released; an
    `en_deposito` asset moves to the acta área (and ubicación destino when set),
    a `baja` asset keeps its área and ubicación."""
    _ = db.execute(
        text(
            """
            update horarios.activos
               set estado = cast(:destino as text),
                   area_id = case when cast(:destino as text) = 'en_deposito'
                                  then :area else area_id end,
                   responsable = null,
                   ubicacion = case when cast(:destino as text) = 'en_deposito'
                                    then coalesce(:ubic, ubicacion) else ubicacion end
             where id = :id
            """
        ),
        {
            "destino": linea["estado_destino"],
            "area": acta["area_id"],
            "ubic": acta["ubicacion_destino"],
            "id": linea["activo_id"],
        },
    )


def _esperado(acta: dict[str, object], linea: RowMapping) -> tuple[object, ...]:
    """What the acta left on the asset: (área, responsable, ubicación, estado).
    An entrega does not touch the estado, so its current value is expected."""
    if acta["tipo"] != DEVOLUCION:
        ubicacion = acta["ubicacion_destino"] or linea["ubicacion_anterior"]
        return (acta["area_id"], acta["receptor_nombre"], ubicacion, linea["estado"])
    if linea["estado_destino"] == "en_deposito":
        ubicacion = acta["ubicacion_destino"] or linea["ubicacion_anterior"]
        return (acta["area_id"], None, ubicacion, "en_deposito")
    return (linea["area_anterior_id"], None, linea["ubicacion_anterior"], linea["estado_destino"])


# --- annul ------------------------------------------------------------------------------------


def anular(db: Session, acta_id: int, user: Usuario, motivo: str) -> dict[str, object]:
    """Jefe only (or a developer, `actua_como_jefe`). Restores the assets that still hold what this acta set and
    returns the insumos with compensating entradas; else 409, nothing changes."""
    if not actua_como_jefe(user):
        raise HTTPException(403, error_detail("Solo la Jefatura puede anular un acta.", "42501"))
    with _transaccion(db):
        acta = _cabecera(db, acta_id, bloquear=True)
        if acta["estado"] != "emitida":
            raise _conflicto("Solo se puede anular un acta emitida.")
        _bloquear_activos(db, _lineas(db, acta_id))
        lineas = _lineas(db, acta_id)
        for linea in lineas:
            if linea["activo_id"] is None:
                continue
            actual = (linea["area_id"], linea["responsable"], linea["ubicacion"], linea["estado"])
            if actual != _esperado(acta, linea):
                raise _conflicto(
                    f"El activo {linea['codigo_activo']} cambió después de esta acta;"
                    + " no se puede anular."
                )
        _origen_historial(db, acta_id, "acta_anulacion")
        for linea in lineas:
            if linea["activo_id"] is not None:
                # A devolución also changed the estado; an entrega did not
                estado = linea["estado_anterior"] if acta["tipo"] == DEVOLUCION else None
                _ = db.execute(
                    text(
                        """
                        update horarios.activos
                           set area_id = :area, responsable = :resp, ubicacion = :ubic,
                               estado = coalesce(cast(:estado as text), estado)
                         where id = :id
                        """
                    ),
                    {
                        "area": linea["area_anterior_id"],
                        "resp": linea["responsable_anterior"],
                        "ubic": linea["ubicacion_anterior"],
                        "estado": estado,
                        "id": linea["activo_id"],
                    },
                )
            else:
                _ = insumos.insertar_movimiento(
                    db,
                    cast(int, linea["insumo_id"]),
                    {
                        "tipo_movimiento": "entrada",
                        "cantidad": linea["cantidad"],
                        "area_id": acta["area_id"],
                        "acta_id": acta_id,
                        "motivo": f"Anulación {acta['numero']}",
                    },
                )
        _origen_historial(db, None, None)
        _ = db.execute(
            text(
                """
                update horarios.actas
                   set estado = 'anulada', anulada_en = now(), anulada_por = :por,
                       motivo_anulacion = :motivo
                 where id = :id
                """
            ),
            {"por": user.id, "motivo": motivo, "id": acta_id},
        )
        auditoria.registrar(db, user, "anular", ENTIDAD, acta_id, f"{acta['numero']}: {motivo}")
    return obtener(db, acta_id)


# --- firma ------------------------------------------------------------------------------------


def guardar_firma(
    db: Session, acta_id: int, tipo: str, content_type: str | None, contenido: bytes, user: Usuario
) -> dict[str, object]:
    """Store the signature image (WebP via fotos.py) and drop the previous file."""
    acta = _cabecera(db, acta_id)
    if acta["estado"] == "anulada":
        raise _conflicto("El acta está anulada: no se puede adjuntar la firma.")
    ruta = fotos.guardar(content_type, contenido, CARPETA_FIRMAS)
    try:
        with _transaccion(db):
            bloqueada = _cabecera(db, acta_id, bloquear=True)
            if bloqueada["estado"] == "anulada":
                raise _conflicto("El acta está anulada: no se puede adjuntar la firma.")
            anterior = firma_path(db, acta_id)
            _ = db.execute(
                text("update horarios.actas set firma_path = :p, firma_tipo = :t where id = :id"),
                {"p": ruta, "t": tipo, "id": acta_id},
            )
            auditoria.registrar(db, user, "firmar", ENTIDAD, acta_id, f"{_detalle(acta)}: firma {tipo}")
    except Exception:
        fotos.borrar([ruta], CARPETA_FIRMAS)
        raise
    fotos.borrar([anterior], CARPETA_FIRMAS)
    return obtener(db, acta_id)

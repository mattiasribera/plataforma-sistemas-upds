"""Quick guides for frequent problems (auxiliares A3, migration 0039).

Permissions (same SQL helpers as the rest of the module):
- read guides and their photos: fn_puede_ver;
- create, edit, delete and manage photos: fn_puede_gestionar_auxiliares
  (Jefe, Encargado).
Photos reuse `app.services.asignacion.fotos` (folder `guias`, WebP, 5 MB) and
are served by an authenticated endpoint, like the shift-report photo. The search
matches titulo, problema, pasos and tags, case and Spanish accents ignored.

Links (B3, migration 0056): a guide lists the PC fallas (`fallas_ids`, checked
against horarios.fallas_pc here) and the Soporte categories it helps with.
GET /guias/sugeridas ranks the active guides for a ticket being written: each
shared falla 100, same lab categoría 10, same Soporte categoría 10, each word of
`q` found 1; only score > 0, best 5. It serves both the lab forms (`guias` ver)
and the Soporte forms (`soporte_atenciones` ver).
"""

from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.db.asignacion import AsignacionDb
from app.schemas.asignacion_guias import CategoriaGuia, GuiaIn
from app.services.asignacion import fotos
from app.services.asignacion.sql import (
    error_detail,
    not_found,
    rows,
    writing,
)
from app.services.categorias import CATEGORIAS_VALIDAS, normalizar_categoria
from app.services.permisos import require_nivel

router = APIRouter()

CARPETA = "guias"
MAX_FOTOS = 6


def _plano(expr: str) -> str:
    """Lower case without Spanish accents (no unaccent extension installed)."""
    return f"translate(lower({expr}), 'áéíóúüñ', 'aeiouun')"


_GUIA = """
    select g.*, au.nombre_completo as autor,
           coalesce((select json_agg(json_build_object('id', f.id, 'orden', f.orden)
                                     order by f.orden, f.id)
                       from horarios.guia_fotos f where f.guia_id = g.id), '[]'::json)
             as fotos
      from horarios.guias g
      left join horarios.perfiles au on au.id = g.autor_id
"""


def _guia(db: Session, guia_id: int) -> dict:
    found = rows(db, text(f"{_GUIA} where g.id = :id"), {"id": guia_id})
    if not found:
        raise not_found()
    return dict(found[0])


@router.get("/guias")
def listar_guias(
    db: AsignacionDb,
    q: Annotated[str | None, Query(max_length=100)] = None,
    categoria: CategoriaGuia | None = None,
    activas: bool = True,
) -> list[dict]:
    """Guides by title; `q` searches every text (all words must appear)."""
    require_nivel(db, "guias", "ver")
    palabras = (q or "").split()[:8]
    filtros = [
        f"{
            _plano(
                'g.titulo || $$ $$ || g.problema || $$ $$ || array_to_string(g.pasos, $$ $$)'
                ' || $$ $$ || array_to_string(g.tags, $$ $$)'
            )
        }"
        f" like '%' || {_plano(f':p{i}')} || '%'"
        for i in range(len(palabras))
    ]
    sql = text(
        f"""
        {_GUIA}
         where (not :activas or g.activo)
           and (cast(:categoria as text) is null or g.categoria = :categoria)
           {"".join(f" and {f}" for f in filtros)}
         order by g.titulo, g.id
        """
    )
    params = {
        "activas": activas,
        "categoria": categoria,
        **{f"p{i}": p for i, p in enumerate(palabras)},
    }
    return [dict(r) for r in rows(db, sql, params)]


SUGERIDAS_MAX = 5


def _ids_fallas(texto: str | None) -> list[int]:
    """`fallas=1,2` as ints (422 on anything else)."""
    try:
        return [int(x) for x in (texto or "").split(",") if x.strip()][:20]
    except ValueError:
        raise HTTPException(
            422, error_detail("Las fallas deben ser números separados por comas.", None)
        ) from None


@router.get("/guias/sugeridas")
def sugerir_guias(
    db: AsignacionDb,
    fallas: Annotated[str | None, Query(max_length=200)] = None,
    categoria: CategoriaGuia | None = None,
    categoria_soporte: Annotated[str | None, Query(max_length=60)] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
) -> list[dict[str, object]]:
    """Active guides for a ticket being written, best match first (see module doc)."""
    require_nivel(db, "guias", "ver", "soporte_atenciones")
    soporte = normalizar_categoria(categoria_soporte.strip()) if categoria_soporte else None
    if soporte is not None and soporte not in CATEGORIAS_VALIDAS:
        raise HTTPException(
            422, error_detail(f"La categoría {soporte} no es de Soporte.", None)
        )
    palabras = (q or "").split()[:8]
    texto = _plano(
        "g.titulo || $$ $$ || g.problema || $$ $$ || array_to_string(g.pasos, $$ $$)"
        + " || $$ $$ || array_to_string(g.tags, $$ $$)"
    )
    coincidencias = " + ".join(
        [f"(case when {texto} like '%' || {_plano(f':p{i}')} || '%' then 1 else 0 end)"
         for i in range(len(palabras))]
        or ["0"]
    )
    sql = text(
        f"""
        select x.* from (
          select g.id, g.titulo, g.problema, g.categoria, g.fallas_ids,
                 g.categorias_soporte,
                 100 * cardinality(array(
                         select unnest(g.fallas_ids)
                         intersect select unnest(cast(:fallas as bigint[]))))
                 + case when g.categoria = cast(:categoria as text) then 10 else 0 end
                 + case when cast(:soporte as text) = any(g.categorias_soporte) then 10 else 0 end
                 + {coincidencias} as puntaje
            from horarios.guias g
           where g.activo
        ) x
         where x.puntaje > 0
         order by x.puntaje desc, x.titulo, x.id
         limit {SUGERIDAS_MAX}
        """
    )
    params = {
        "fallas": _ids_fallas(fallas),
        "categoria": categoria,
        "soporte": soporte,
        **{f"p{i}": p for i, p in enumerate(palabras)},
    }
    filas: list[dict[str, object]] = [dict(r) for r in rows(db, sql, params)]
    return filas


@router.get("/guias/{guia_id}")
def ver_guia(guia_id: int, db: AsignacionDb) -> dict:
    require_nivel(db, "guias", "ver")
    return _guia(db, guia_id)


_VALORES = (
    "titulo = :titulo, problema = :problema, pasos = cast(:pasos as text[]),"
    " categoria = :categoria, tags = cast(:tags as text[]), activo = :activo,"
    " fallas_ids = cast(:fallas_ids as bigint[]),"
    " categorias_soporte = cast(:categorias_soporte as text[])"
)


def _exigir_fallas(db: Session, fallas_ids: list[int]) -> None:
    """422 unless every linked falla exists in horarios.fallas_pc."""
    if not fallas_ids:
        return
    existentes = set(
        db.execute(
            text("select id from horarios.fallas_pc where id = any(:ids)"),
            {"ids": fallas_ids},
        ).scalars()
    )
    faltan = [str(f) for f in fallas_ids if f not in existentes]
    if faltan:
        raise HTTPException(
            422, error_detail(f"No existen las fallas: {', '.join(faltan)}.", None)
        )


@router.post("/guias", status_code=201)
def crear_guia(body: GuiaIn, db: AsignacionDb) -> dict:
    require_nivel(db, "guias", "editar")
    _exigir_fallas(db, body.fallas_ids)
    sql = text(
        "insert into horarios.guias (titulo, problema, pasos, categoria, tags, activo,"
        " fallas_ids, categorias_soporte)"
        " values (:titulo, :problema, cast(:pasos as text[]), :categoria,"
        " cast(:tags as text[]), :activo, cast(:fallas_ids as bigint[]),"
        " cast(:categorias_soporte as text[])) returning id"
    )
    with writing(db):
        guia_id = db.execute(sql, body.model_dump()).scalar_one()
    return _guia(db, guia_id)


@router.put("/guias/{guia_id}")
def actualizar_guia(guia_id: int, body: GuiaIn, db: AsignacionDb) -> dict:
    require_nivel(db, "guias", "editar")
    _exigir_fallas(db, body.fallas_ids)
    sql = text(f"update horarios.guias set {_VALORES} where id = :id returning id")
    with writing(db):
        if db.execute(sql, {**body.model_dump(), "id": guia_id}).first() is None:
            raise not_found()
    return _guia(db, guia_id)


@router.delete("/guias/{guia_id}", status_code=204)
def eliminar_guia(guia_id: int, db: AsignacionDb) -> Response:
    require_nivel(db, "guias", "editar")
    with writing(db):
        rutas = list(
            db.execute(
                text("select foto_path from horarios.guia_fotos where guia_id = :id"),
                {"id": guia_id},
            ).scalars()
        )
        borrada = db.execute(
            text("delete from horarios.guias where id = :id returning 1"),
            {"id": guia_id},
        ).first()
        if borrada is None:
            raise not_found()
    fotos.borrar(rutas, CARPETA)
    return Response(status_code=204)


# --- photos ---------------------------------------------------------------------------


@router.post("/guias/{guia_id}/fotos", status_code=201)
def subir_foto(
    guia_id: int, db: AsignacionDb, foto: Annotated[UploadFile, File()]
) -> dict:
    """Add one photo at the end; returns the guide."""
    require_nivel(db, "guias", "editar")
    total = db.execute(
        text(
            "select (select count(*) from horarios.guia_fotos where guia_id = g.id)"
            " from horarios.guias g where g.id = :id"
        ),
        {"id": guia_id},
    ).scalar()
    if total is None:
        raise not_found()
    if total >= MAX_FOTOS:
        raise HTTPException(
            422, error_detail(f"Una guía tiene como máximo {MAX_FOTOS} fotos.", None)
        )
    ruta = fotos.guardar(
        foto.content_type, foto.file.read(fotos.MAX_BYTES + 1), CARPETA
    )
    try:
        with writing(db):
            db.execute(
                text(
                    "insert into horarios.guia_fotos (guia_id, foto_path, orden)"
                    " values (:g, :r, :o)"
                ),
                {"g": guia_id, "r": ruta, "o": total},
            )
    except BaseException:
        fotos.borrar([ruta], CARPETA)
        raise
    return _guia(db, guia_id)


_FOTO = text("select foto_path from horarios.guia_fotos where id = :f and guia_id = :g")


@router.get("/guias/{guia_id}/fotos/{foto_id}")
def ver_foto(guia_id: int, foto_id: int, db: AsignacionDb) -> FileResponse:
    require_nivel(db, "guias", "ver")
    return fotos.servir(
        db.execute(_FOTO, {"f": foto_id, "g": guia_id}).scalar(), CARPETA
    )


@router.delete("/guias/{guia_id}/fotos/{foto_id}", status_code=204)
def eliminar_foto(guia_id: int, foto_id: int, db: AsignacionDb) -> Response:
    require_nivel(db, "guias", "editar")
    with writing(db):
        ruta = db.execute(
            text(
                "delete from horarios.guia_fotos where id = :f and guia_id = :g"
                " returning foto_path"
            ),
            {"f": foto_id, "g": guia_id},
        ).scalar()
        if ruta is None:
            raise not_found()
    fotos.borrar([ruta], CARPETA)
    return Response(status_code=204)

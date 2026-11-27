"""Ficha de PC: one PC with its software and its whole story (P3).

`GET /ambiente-pcs/{pc_id}/ficha` returns, in one call:
- `pc`: the ambiente_pcs row (specs, inventory, current state), the name of whoever
  changed the state last (`cambio`) and its lab (`ambiente` {id, codigo, nombre});
- `software`: the lab's software with its state on this PC (same as
  `GET /ambiente-pcs/{id}/software`);
- `linea`: one timeline, newest first and paginated, merging
  `atencion` (tickets on this PC), `estado` (pc_estado_historial, 0036),
  `software` (last mark per software, pc_software keeps only the latest) and
  `baja` (baja requests); `tipo` (repeatable) filters it;
- `conteos`: events per type, unfiltered, for the filter chips.
Read access is fn_puede_ver, like every other read of these tables.
"""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query
from sqlalchemy import text

from app.db.asignacion import AsignacionDb
from app.services.asignacion import software as software_servicio
from app.services.asignacion.sql import Permission, not_found, require, rows

router = APIRouter()

TipoEvento = Literal["atencion", "estado", "software", "baja"]
TIPOS: tuple[str, ...] = ("atencion", "estado", "software", "baja")

_PC = text(
    """
    select p.*,
           case when pf.id is null then null
                else json_build_object('nombre_completo', pf.nombre_completo)
           end as cambio,
           json_build_object('id', am.id, 'codigo', am.codigo, 'nombre', am.nombre)
             as ambiente
      from horarios.ambiente_pcs p
      join horarios.ambientes am on am.id = p.ambiente_id
      left join horarios.perfiles pf on pf.id = p.estado_por
     where p.id = :pc
    """
)

# Every source projected to the same columns. `orden` breaks ties of events
# written in the same transaction (a software mark and its 'programas' ticket).
_EVENTOS = """
    select 'atencion' as tipo, a.id, a.creado_en as en, 1 as orden,
           a.tipo as subtipo, a.descripcion as titulo, a.solucion as detalle,
           a.estado, null::text as estado_anterior, null::text as estado_nuevo,
           au.nombre_completo as por, a.id as atencion_id
      from horarios.atenciones a
      left join horarios.perfiles au on au.id = a.auxiliar_id
     where a.pc_id = :pc
    union all
    select 'estado', h.id, h.en, 0,
           h.origen, null, h.detalle,
           null, h.estado_anterior, h.estado_nuevo,
           pf.nombre_completo, h.atencion_id
      from horarios.pc_estado_historial h
      left join horarios.perfiles pf on pf.id = h.por
     where h.pc_id = :pc
    union all
    select 'software', ps.software_id, ps.actualizado_en, 2,
           null, s.nombre, null,
           ps.estado, null, null,
           pf.nombre_completo, null
      from horarios.pc_software ps
      join horarios.software s on s.id = ps.software_id
      left join horarios.perfiles pf on pf.id = ps.actualizado_por
     where ps.pc_id = :pc
    union all
    select 'baja', sb.id, sb.solicitado_en, 0,
           null, sb.motivo, sb.respuesta,
           sb.estado, null, null,
           pf.nombre_completo, sb.atencion_id
      from horarios.solicitudes_baja sb
      left join horarios.perfiles pf on pf.id = sb.solicitado_por
     where sb.pc_id = :pc
"""

_LINEA = text(
    f"""
    select e.*
      from ({_EVENTOS}) e
     where e.tipo = any(cast(:tipos as text[]))
     order by e.en desc, e.orden, e.id desc
     limit :limite offset :desde
    """
)
_CONTEOS = text(f"select e.tipo, count(*) as n from ({_EVENTOS}) e group by e.tipo")


@router.get("/ambiente-pcs/{pc_id}/ficha")
def ficha_pc(
    pc_id: int,
    db: AsignacionDb,
    tipo: Annotated[list[TipoEvento] | None, Query()] = None,
    pagina: Annotated[int, Query(ge=1)] = 1,
    por_pagina: Annotated[int, Query(ge=1, le=100)] = 20,
) -> dict[str, Any]:
    require(db, Permission.VER)
    encontrado = rows(db, _PC, {"pc": pc_id})
    if not encontrado:
        raise not_found()
    tipos = list(tipo or TIPOS)
    filas = rows(
        db,
        _LINEA,
        {
            "pc": pc_id,
            "tipos": tipos,
            "limite": por_pagina,
            "desde": (pagina - 1) * por_pagina,
        },
    )
    conteos = {t: 0 for t in TIPOS}
    conteos.update({r["tipo"]: r["n"] for r in rows(db, _CONTEOS, {"pc": pc_id})})
    return {
        "pc": dict(encontrado[0]),
        "software": software_servicio.de_pc(db, pc_id),
        "linea": {
            "items": [dict(f) for f in filas],
            "total": sum(conteos[t] for t in set(tipos)),
            "pagina": pagina,
            "por_pagina": por_pagina,
        },
        "conteos": conteos,
    }

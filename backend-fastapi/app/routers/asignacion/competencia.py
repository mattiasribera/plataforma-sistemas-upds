"""Competencia de auxiliares by period (upstream scripts 45-47, migration 0046).

- GET    /competencia: running period (`desde`, live `ranking`) and the closed
  periods, newest first, each with the ranking stored on its meeting day;
- POST   /competencia/periodos: close the running period (meeting), optional nota;
- DELETE /competencia/periodos/ultimo: undo the last close.

Permissions (no new module): seeing it needs `desempeno` ver, closing and
undoing need `equipo` editar; both are the Jefe and the Encargado by default,
like upstream's fn_puede_gestionar_auxiliares. The SQL functions check the
same levels, so a direct call cannot skip them.
"""

from typing import ClassVar, cast

from fastapi import APIRouter, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text

from app.db.asignacion import AsignacionDb
from app.services.asignacion.sql import rows, writing
from app.services.permisos import require_nivel

router = APIRouter(prefix="/competencia", tags=["asignacion-competencia"])


class CierreIn(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")
    nota: str | None = Field(default=None, max_length=300)


_ACTUAL = text("select horarios.fn_competencia_actual()")
_PERIODOS = text(
    """
    select pc.id, pc.desde, pc.hasta, pc.nota, pc.ranking,
           p.nombre_completo as autor
      from horarios.periodos_competencia pc
      left join horarios.perfiles p on p.id = pc.cerrado_por
     order by pc.hasta desc, pc.id desc
    """
)
_CERRAR = text("select horarios.fn_cerrar_periodo(:nota)")
_DESHACER = text("select horarios.fn_deshacer_ultimo_periodo()")


@router.get("")
def competencia(db: AsignacionDb) -> dict[str, object]:
    require_nivel(db, "desempeno", "ver")
    actual = cast(dict[str, object], db.execute(_ACTUAL).scalar_one())
    periodos = [dict[str, object](r) for r in rows(db, _PERIODOS)]
    return {**actual, "periodos": periodos}


@router.post("/periodos", status_code=201)
def cerrar_periodo(body: CierreIn, db: AsignacionDb) -> dict[str, int]:
    require_nivel(db, "equipo", "editar")
    with writing(db):
        periodo = cast(int, db.execute(_CERRAR, {"nota": body.nota}).scalar_one())
    return {"id": periodo}


@router.delete("/periodos/ultimo", status_code=204)
def deshacer_ultimo(db: AsignacionDb) -> Response:
    require_nivel(db, "equipo", "editar")
    with writing(db):
        _ = db.execute(_DESHACER)
    return Response(status_code=204)

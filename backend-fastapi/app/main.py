from typing import Annotated

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.rate_limit import api_rate_limit
from app.core.renovacion import HEADER as HEADER_RENOVADO
from app.core.renovacion import renovar_sesion
from app.core.tiempos import TiemposMiddleware
from app.core.ver_como import HEADER as HEADER_VER_COMO
from app.core.ver_como import VerComoMiddleware
from app.db.session import get_db
from app.realtime.ws import router as ws_router
from app.routers import (
    announcements,
    areas,
    asignacion,
    atenciones,
    auditoria,
    auth,
    horarios,
    jerarquia,
    sugerencias,
    usuarios,
)


def configure_cors(target: FastAPI, origins: list[str]) -> None:
    """Allow browser calls from `origins` (e.g. the Angular dev server).

    No origins means no middleware: same behaviour as before CORS_ORIGINS existed.
    """
    if not origins:
        return
    target.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["Authorization", "Content-Type", HEADER_VER_COMO],
        expose_headers=[HEADER_RENOVADO],
    )


app = FastAPI(title="Soporte Tecnico API (Python)")
# Added last = runs first: CORS, then the rate limit, then session renewal, then
# the QA "Ver como" read-only barrier.
app.add_middleware(VerComoMiddleware)
app.middleware("http")(renovar_sesion)
app.middleware("http")(api_rate_limit)
configure_cors(app, settings.cors_origin_list)
# Added after everything else, so it is the outermost middleware: the timing covers
# CORS, the rate limit, session renewal and "Ver como" as well as the route itself.
app.add_middleware(TiemposMiddleware)
app.include_router(ws_router)
app.include_router(jerarquia.router)
app.include_router(sugerencias.router)
app.include_router(areas.router)
app.include_router(asignacion.router)
app.include_router(auth.router)
app.include_router(horarios.router)
app.include_router(usuarios.router)
app.include_router(announcements.router)
app.include_router(atenciones.router)
app.include_router(auditoria.router)


@app.get("/health")
def health(db: Annotated[Session, Depends(get_db)]):
    try:
        _ = db.execute(text("SELECT 1"))
        return {"status": "ok", "db": "up"}
    except SQLAlchemyError:
        return {"status": "degraded", "db": "down"}

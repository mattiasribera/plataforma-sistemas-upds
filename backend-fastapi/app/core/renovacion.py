"""Automatic session renewal: active users never have to log in again.

After a successful /api response, a valid token older than `RENOVAR_TRAS`
comes back renewed in the `X-Token-Renovado` header (the frontend stores it).
The user is re-checked first, so a revoked or deactivated session is never
renewed, not even on a public endpoint that ignores the token.
"""

from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

import jwt
from fastapi import Request
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool
from starlette.responses import Response

from app.core.config import settings
from app.core.security import motivo_de_rechazo
from app.db.base import SessionLocal
from app.models.usuario import Usuario
from app.services.tokens import RENOVAR_TRAS, renovar_token, validar_token

HEADER = "X-Token-Renovado"

Siguiente = Callable[[Request], Awaitable[Response]]


def _renovado(token: str) -> str | None:
    """The renewed token, or None when invalid, recent, no longer valid or at its cap."""
    try:
        payload = validar_token(token, settings.JWT_SECRET)
        emitido = datetime.fromtimestamp(int(str(payload["iat"])), UTC)
        uid = int(str(payload["sub"]))
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        return None
    if datetime.now(UTC) - emitido < RENOVAR_TRAS:
        return None
    # Renewal is a bonus: a database error must not turn a done request into a 500.
    try:
        with SessionLocal() as db:
            user = db.get(Usuario, uid)
            if user is None or motivo_de_rechazo(payload, user) is not None:
                return None
    except SQLAlchemyError:
        return None
    return renovar_token(payload, settings.JWT_SECRET)


async def renovar_sesion(request: Request, call_next: Siguiente) -> Response:
    response = await call_next(request)
    auth = request.headers.get("authorization", "")
    if (
        request.url.path.startswith("/api/")
        and auth.startswith("Bearer ")
        and 200 <= response.status_code < 300
    ):
        nuevo = await run_in_threadpool(_renovado, auth[7:])
        if nuevo:
            response.headers[HEADER] = nuevo
    return response

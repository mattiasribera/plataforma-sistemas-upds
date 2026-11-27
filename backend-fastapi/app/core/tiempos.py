"""How long each request takes: a `Server-Timing` header and one log line.

The header (`app;dur=<ms>`) shows up in the browser DevTools under Timing. It
measures up to the moment the response headers are sent, which is all a header
can carry. The log line measures until the whole body was sent, so streamed or
file responses are counted in full.

Only method, path (never the query string: it can carry personal data), status
and duration are logged. Never headers, tokens, bodies or who the user is.
"""

import logging
import sys
import time

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

LOGGER = "upds.tiempos"
# Requests slower than this log at WARNING; the rest at INFO.
UMBRAL_LENTO_MS = 1000.0

logger = logging.getLogger(LOGGER)


def _configurar_logger() -> None:
    """uvicorn only configures its own loggers: without a handler, INFO lines from
    this one would never reach `docker logs`. Touches no other logger."""
    if logger.handlers:
        return
    handler = logging.StreamHandler(sys.stderr)
    handler.setFormatter(logging.Formatter("%(levelname)s:     %(name)s %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


_configurar_logger()


def _ms_desde(inicio: float) -> float:
    return (time.perf_counter() - inicio) * 1000


class TiemposMiddleware:
    """Pure ASGI, so streaming and file responses pass through untouched."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        inicio = time.perf_counter()
        estado = 500  # what the client gets if the app raises before answering

        async def enviar(message: Message) -> None:
            nonlocal estado
            if message["type"] == "http.response.start":
                estado = message["status"]
                MutableHeaders(scope=message).append(
                    "Server-Timing", f"app;dur={_ms_desde(inicio):.1f}"
                )
            await send(message)

        try:
            await self.app(scope, receive, enviar)
        finally:
            ms = _ms_desde(inicio)
            nivel = logging.WARNING if ms >= UMBRAL_LENTO_MS else logging.INFO
            logger.log(
                nivel, "%s %s %d %.1f ms", scope["method"], scope["path"], estado, ms
            )

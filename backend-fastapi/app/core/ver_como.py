"""QA "Ver como" mode: a developer's request answered exactly as another role.

The frontend sends `X-Ver-Como: <Role>` (one of ROLES_QA). Then:

- `require_user` checks it against the DB row (only an active developer; anyone
  else gets 403, an unknown value 422) and swaps the request's user to the
  simulated role: `role`, no CanViewDashboard, no developer flag. The real role
  stays in `role_real` and is the only one ever persisted (ensure_perfil).
- The asignacion session sets `app.rol_override`, which the SQL resolver
  (migration 0066) honours for an active developer only.
- It is read-only: `VerComoMiddleware` rejects any write method with 403 before
  the app runs, and every DB transaction of the request is READ ONLY.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

from fastapi import HTTPException
from sqlalchemy import Connection, event
from sqlalchemy.orm import Session, SessionTransaction
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.models.usuario import Usuario

HEADER = "X-Ver-Como"
ROLES_QA: tuple[str, ...] = ("Jefe", "Encargado", "Tecnico", "Auxiliar", "Decano")
METODOS_LECTURA = frozenset({"GET", "HEAD", "OPTIONS"})
SOLO_LECTURA = "Modo QA: solo lectura."
SOLO_DEVELOPER = "Solo un developer puede usar el modo QA."
ROL_DESCONOCIDO = "Modo QA: rol desconocido."

_solo_lectura: ContextVar[bool] = ContextVar("ver_como_solo_lectura", default=False)


def ver_como_de(user: Usuario) -> str | None:
    """The role this request simulates, or None outside QA mode."""
    valor = getattr(user, "ver_como", None)
    return valor if isinstance(valor, str) else None


def role_real(user: Usuario) -> str:
    """Usuarios.Role as stored, whatever the request simulates."""
    valor = getattr(user, "role_real", None)
    return valor if isinstance(valor, str) else user.role


def es_developer_real(user: Usuario) -> bool:
    """The developer flag as it really applies: set by `aplicar` in QA mode, else
    only for an active account with a real role (an Invitado is a revoked account,
    so a flag left behind opens nothing, same rule as `aplicar` and fn_nivel_de)."""
    marcado = getattr(user, "es_developer_real", None)
    if marcado is not None:
        return bool(marcado)
    return bool(user.es_developer and user.activo and role_real(user) in ROLES_QA)


def aplicar(user: Usuario, valor: str, metodo: str) -> None:
    """Turn the (detached) request user into the simulated role, or raise."""
    # Same rule as fn_nivel_de (0064): an active developer with a real role. An
    # Invitado (or unknown role) is how access gets revoked (0049), so a leftover
    # flag opens nothing.
    if not (user.es_developer and user.activo) or user.role not in ROLES_QA:
        raise HTTPException(403, SOLO_DEVELOPER)
    if valor not in ROLES_QA:
        raise HTTPException(422, ROL_DESCONOCIDO)
    if metodo.upper() not in METODOS_LECTURA:
        raise HTTPException(403, SOLO_LECTURA)
    # Plain attributes on the instance, never mapped columns: nothing here is saved.
    user.role_real = user.role  # type: ignore[attr-defined]
    user.es_developer_real = True  # type: ignore[attr-defined]
    user.ver_como = valor  # type: ignore[attr-defined]
    user.role = valor
    user.can_view_dashboard = False
    user.es_developer = False


@contextmanager
def solo_lectura() -> Iterator[None]:
    """Every DB transaction begun inside runs READ ONLY."""
    token = _solo_lectura.set(True)
    try:
        yield
    finally:
        _solo_lectura.reset(token)


@event.listens_for(Session, "after_begin")
def _transaccion_solo_lectura(
    _session: Session, _tx: SessionTransaction, conn: Connection
) -> None:
    if _solo_lectura.get():
        _ = conn.exec_driver_sql("SET TRANSACTION READ ONLY")


class VerComoMiddleware:
    """First barrier: a request carrying the header never writes.

    Writes get 403 before routing (whoever sends them); reads run with every DB
    transaction READ ONLY. Pure ASGI so the context variable reaches the
    endpoint and its thread-pool dependencies.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not _tiene_cabecera(scope):
            await self.app(scope, receive, send)
            return
        if scope["method"].upper() not in METODOS_LECTURA:
            respuesta = JSONResponse({"detail": SOLO_LECTURA}, status_code=403)
            await respuesta(scope, receive, send)
            return
        with solo_lectura():
            await self.app(scope, receive, send)


def _tiene_cabecera(scope: Scope) -> bool:
    nombre = HEADER.lower().encode()
    return any(k.lower() == nombre for k, _ in scope.get("headers", []))

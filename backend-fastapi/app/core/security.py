"""Identidad por JWT Bearer compatible .NET (S5)."""

from typing import Annotated

import jwt
from fastapi import Depends, Header, Request

from app.core import ver_como
from app.core.config import settings
from app.core.errors import forbidden, unauthorized
from app.db.base import SessionLocal
from app.models.usuario import Usuario
from app.services.asignacion_perfiles import DEFAULT_ROL, map_role
from app.services.tokens import CLAIM_VERSION, validar_token


def motivo_de_rechazo(payload: dict[str, object], user: Usuario) -> str | None:
    """Por qué hay que rechazar esta sesión, o None si sigue valiendo.

    Vive acá y no en cada guard para que el HTTP y el WebSocket no se desincronicen.
    """
    if not user.activo:
        return "Usuario desactivado"
    emitida = payload.get(CLAIM_VERSION)
    # A token without the claim predates revocation and could never be revoked.
    if not isinstance(emitida, int) or emitida != user.token_version:
        return "Tu sesión ya no es válida: vuelve a entrar"
    return None


def require_user(
    request: Request,
    authorization: str | None = Header(default=None),
    x_ver_como: str | None = Header(default=None, alias=ver_como.HEADER),
) -> Usuario:
    if not authorization or not authorization.startswith("Bearer "):
        raise unauthorized("Falta token Bearer")
    try:
        payload = validar_token(authorization[7:], settings.JWT_SECRET)
    except jwt.InvalidTokenError:
        raise unauthorized("Token inválido o expirado") from None
    sub = payload.get("sub")
    try:
        uid = int(str(sub))
    except (TypeError, ValueError):
        raise unauthorized("Token inválido o expirado") from None
    with SessionLocal() as db:
        user = db.get(Usuario, uid)
        if user is None:
            raise unauthorized("Usuario inexistente")
        motivo = motivo_de_rechazo(payload, user)
        if motivo is not None:
            raise unauthorized(motivo)
        db.expunge(user)
    # QA mode: from here on the request sees the simulated role (app/core/ver_como.py).
    if x_ver_como is not None:
        ver_como.aplicar(user, x_ver_como, request.method)
    return user


ROL_JEFE = "Jefe"


def actua_como_jefe(user: Usuario) -> bool:
    """Whether `user` passes a Jefe-only role check.

    The Jefe role, or an active developer whose real role is not Invitado (same
    rule as fn_nivel_de, migration 0064). In QA mode `ver_como.aplicar` already
    cleared the developer flag, so the simulated role decides alone. The one
    helper every literal Jefe check uses; never re-implement it inline.
    """
    if user.role == ROL_JEFE:
        return True
    return bool(user.es_developer and user.activo and user.role in ver_como.ROLES_QA)


def is_privileged(user: Usuario) -> bool:
    return actua_como_jefe(user) or user.can_view_dashboard


CurrentUser = Annotated[Usuario, Depends(require_user)]

EN_ESPERA = "Tu cuenta todavía está en espera: aún no tienes acceso"


def en_espera(user: Usuario) -> bool:
    """An Invitado (or an unknown role): an account still waiting for access."""
    return map_role(user.role) == DEFAULT_ROL


def require_staff(user: CurrentUser) -> Usuario:
    """Session of an account that already has access (not waiting as Invitado).

    Any Google account that signs in for the first time gets an Invitado session,
    which only serves the waiting screen (`/espera` reads `/api/asignacion/me`).
    The Soporte routers take this dependency so that session sees no team data.
    """
    if en_espera(user):
        raise forbidden(EN_ESPERA)
    return user


StaffUser = Annotated[Usuario, Depends(require_staff)]

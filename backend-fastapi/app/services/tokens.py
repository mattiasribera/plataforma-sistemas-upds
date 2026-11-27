"""JWT compatible .NET: HS256, mismos claims/iss/aud/expiración. Puro, sin DB."""

from datetime import UTC, datetime, timedelta

import jwt

ISSUER = "SoporteTecnico"
AUDIENCE = "SoporteTecnicoApp"
ALGORITHM = "HS256"
# A session token lasts 30 days; an active user gets a fresh one (see
# app/core/renovacion.py) once theirs is older than RENOVAR_TRAS.
DIAS_EXPIRACION = 30
RENOVAR_TRAS = timedelta(days=1)
# Renewals never reach past this long after the login: then the user logs in again.
TOPE_SESION = timedelta(days=90)
# Unix time of the login; it travels unchanged through every renewal.
CLAIM_LOGIN = "login"

CLAIM_ID = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier"
CLAIM_NOMBRE = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name"
CLAIM_ROL = "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"
CLAIM_EMAIL = "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress"
CLAIM_VERSION = "token_version"


def crear_token(
    usuario_id: int,
    display_name: str,
    role: str,
    email: str,
    secret: str,
    token_version: int = 0,
) -> str:
    ahora = datetime.now(UTC)
    return jwt.encode(
        {
            CLAIM_ID: str(usuario_id),
            CLAIM_NOMBRE: display_name,
            CLAIM_ROL: role,
            CLAIM_EMAIL: email,
            CLAIM_VERSION: token_version,
            "sub": str(usuario_id),
            "iss": ISSUER,
            "aud": AUDIENCE,
            "iat": ahora,
            "exp": ahora + timedelta(days=DIAS_EXPIRACION),
            CLAIM_LOGIN: int(ahora.timestamp()),
        },
        secret,
        algorithm=ALGORITHM,
    )


def validar_token(token: str, secret: str) -> dict[str, object]:
    return jwt.decode(
        token, secret, algorithms=[ALGORITHM], audience=AUDIENCE, issuer=ISSUER
    )


def renovar_token(payload: dict[str, object], secret: str) -> str | None:
    """Same claims as an already validated `payload`, with a new 30-day lifetime.

    The new expiry never passes `TOPE_SESION` after the login (a token without
    the claim counts from its `iat`); None when renewing would not extend it.
    """
    ahora = datetime.now(UTC)
    login = int(str(payload.get(CLAIM_LOGIN, payload["iat"])))
    tope = datetime.fromtimestamp(login, UTC) + TOPE_SESION
    exp = min(ahora + timedelta(days=DIAS_EXPIRACION), tope)
    if int(exp.timestamp()) <= int(str(payload["exp"])):
        return None
    claims = {k: v for k, v in payload.items() if k not in ("iat", "exp", "nbf")}
    claims[CLAIM_LOGIN] = login
    claims["iat"] = ahora
    claims["exp"] = exp
    return jwt.encode(claims, secret, algorithm=ALGORITHM)

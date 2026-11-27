"""Sign in with Google: verify the GIS ID token and resolve the Soporte account.

The browser gets an ID token (a JWT signed by Google, RS256) from the official
"Sign in with Google" button and posts it to `/api/auth/google`. Here it is
verified against Google's published keys (JWKS, cached) and then mapped to a
`Usuarios` account, in this order:

1. the account linked to that Google account (`Usuarios.GoogleSub` = `sub`);
2. the account whose `Email` is the Google email (the link is stored on first use);
3. an imported perfil (auxiliar/encargado) still without account: the account is
   created from it, already linked;
4. otherwise a new Invitado account, linked, that waits on `/espera` until an
   Encargado or the Jefe enables it (one `cuenta_en_espera` aviso to them).

An unlinked imported perfil that is not eligible (e.g. admin, inactive) keeps
the 403: adopting it as Invitado would rewrite its rol.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import cast

import jwt
from jwt import PyJWK, PyJWKClient
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import GOOGLE_CLIENT_ID_PUBLICO
from app.models.usuario import Usuario
from app.services import auditoria_usuarios
from app.services.asignacion_perfiles import NOMBRE_MAX, ROL_TO_ROLE, ensure_perfil

__all__ = [
    "GOOGLE_CLIENT_ID_PUBLICO",
    "ROLES_AUTOALTA",
    "ROL_INVITADO",
    "CuentaDesactivada",
    "GoogleYaVinculada",
    "IdentidadGoogle",
    "SinAcceso",
    "TokenGoogleInvalido",
    "avisar_cuenta_en_espera",
    "desvincular",
    "normalizar_email",
    "resolver_cuenta",
    "verificar_credencial",
    "vincular",
]

logger = logging.getLogger(__name__)

JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
EMISORES = frozenset({"accounts.google.com", "https://accounts.google.com"})
# Clock skew tolerated on exp/iat/nbf.
TOLERANCIA_SEGUNDOS = 60
# Google rotates its keys every few days; an unknown `kid` refetches anyway.
JWKS_TTL_SEGUNDOS = 3600
JWKS_TIMEOUT_SEGUNDOS = 5
# Imported perfiles that may turn into an account on their first Google sign-in.
ROLES_AUTOALTA = ("auxiliar", "encargado")

# Usuarios.GoogleSub / GoogleEmail widths (migration 0059).
SUB_MAX = 255
GOOGLE_EMAIL_MAX = 320
ROL_INVITADO = "Invitado"
ENLACE_ESPERA = "/usuarios"

ResolverClave = Callable[[str], PyJWK]


class TokenGoogleInvalido(Exception):
    """The credential is not a valid Google ID token for this app."""


class CuentaDesactivada(Exception):
    """The email belongs to a deactivated account."""


class SinAcceso(Exception):
    """An unlinked imported perfil that may not become an account owns the email."""


class GoogleYaVinculada(Exception):
    """The Google account (or its email) already belongs to another user."""


@dataclass(frozen=True)
class IdentidadGoogle:
    email: str
    nombre: str | None = None
    # Google's stable account id (`sub` claim); the email may change, this never does.
    sub: str = ""


_jwks: PyJWKClient | None = None


def _clave_jwks(token: str) -> PyJWK:
    global _jwks
    if _jwks is None:
        _jwks = PyJWKClient(
            JWKS_URL,
            cache_keys=True,
            lifespan=JWKS_TTL_SEGUNDOS,
            timeout=JWKS_TIMEOUT_SEGUNDOS,
        )
    return _jwks.get_signing_key_from_jwt(token)


def normalizar_email(email: str) -> str:
    return email.strip().lower()


def verificar_credencial(
    credential: str,
    client_id: str,
    resolver_clave: ResolverClave = _clave_jwks,
) -> IdentidadGoogle:
    """Check signature, aud, iss, exp and email_verified; raise TokenGoogleInvalido.

    The reason is only logged (never the token) and never returned to the client.
    """
    try:
        clave = resolver_clave(credential)
        claims: dict[str, object] = jwt.decode(
            credential,
            clave,
            algorithms=["RS256"],
            audience=client_id,
            leeway=TOLERANCIA_SEGUNDOS,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except jwt.PyJWTError as e:
        logger.warning("Google ID token rejected: %s", type(e).__name__)
        raise TokenGoogleInvalido(type(e).__name__) from e
    if claims.get("iss") not in EMISORES:
        logger.warning("Google ID token rejected: unexpected issuer")
        raise TokenGoogleInvalido("iss")
    if claims.get("email_verified") is not True:
        logger.warning("Google ID token rejected: email not verified")
        raise TokenGoogleInvalido("email_verified")
    email = claims.get("email")
    if not isinstance(email, str) or not normalizar_email(email):
        logger.warning("Google ID token rejected: no email")
        raise TokenGoogleInvalido("email")
    sub = claims.get("sub")
    if not isinstance(sub, str) or not sub.strip() or len(sub) > SUB_MAX:
        logger.warning("Google ID token rejected: bad sub")
        raise TokenGoogleInvalido("sub")
    nombre = claims.get("name")
    return IdentidadGoogle(
        email=normalizar_email(email),
        nombre=nombre if isinstance(nombre, str) else None,
        sub=sub,
    )


_PERFIL_LIBRE = text(
    """
    select id, nombre_completo, rol
      from horarios.perfiles
     where usuario_id is null
       and activo
       and rol in ('auxiliar', 'encargado')
       and lower(btrim(correo)) = :correo
     order by creado_en
     limit 1
       for update
    """
)

_VINCULAR = text(
    """
    update horarios.perfiles
       set usuario_id = :usuario_id
     where id = :perfil_id
       and usuario_id is null
    """
)


_PERFIL_NO_ELEGIBLE = text(
    """
    select 1
      from horarios.perfiles
     where usuario_id is null
       and lower(btrim(correo)) = :correo
     limit 1
    """
)

# fn_avisar dedupes the recipients; no author (the new account has no say here).
_AVISO_ESPERA = text(
    """
    select horarios.fn_avisar(
             horarios.fn_perfiles_con_rol('{encargado,admin}'),
             'cuenta_en_espera', :titulo, :enlace, null)
    """
)


def _buscar_usuario(db: Session, email: str) -> Usuario | None:
    return db.scalars(
        select(Usuario).where(func.lower(func.trim(Usuario.email)) == email)
    ).first()


def _por_sub(db: Session, sub: str) -> Usuario | None:
    return db.scalars(select(Usuario).where(Usuario.google_sub == sub)).first()


def _activa(usuario: Usuario) -> Usuario:
    if not usuario.activo:
        raise CuentaDesactivada()
    return usuario


def _enlazar(usuario: Usuario, identidad: IdentidadGoogle) -> None:
    usuario.google_sub = identidad.sub
    usuario.google_email = identidad.email[:GOOGLE_EMAIL_MAX]


def resolver_cuenta(db: Session, identidad: IdentidadGoogle) -> Usuario:
    """The active account for this Google identity (see the module docstring).

    Raises CuentaDesactivada or SinAcceso. Created accounts have no password
    (the password login refuses them) and are audited; the caller commits.
    """
    email = normalizar_email(identidad.email)
    if identidad.sub:
        vinculada = _por_sub(db, identidad.sub)
        if vinculada is not None:
            return _activa(vinculada)

    usuario = _buscar_usuario(db, email)
    if usuario is not None:
        _ = _activa(usuario)
        # First Google sign-in of an account matched by email: remember the
        # Google account. A different link already on the account is kept.
        if identidad.sub and usuario.google_sub is None:
            _enlazar(usuario, identidad)
        return usuario

    perfil = db.execute(_PERFIL_LIBRE, {"correo": email}).first()
    if perfil is None:
        # A concurrent first sign-in may have just linked it (the row lock
        # waited for that commit): its account is now visible.
        usuario = _buscar_usuario(db, email)
        if usuario is not None:
            return _activa(usuario)
        if db.execute(_PERFIL_NO_ELEGIBLE, {"correo": email}).first() is not None:
            raise SinAcceso()
        return _crear_invitado(db, identidad)
    perfil_id = cast(object, perfil[0])
    nombre_perfil = cast(str, perfil[1])
    rol = cast(str, perfil[2])
    if rol not in ROLES_AUTOALTA:
        raise SinAcceso()

    usuario = _nueva_cuenta(email, nombre_perfil.strip()[:NOMBRE_MAX] or email, ROL_TO_ROLE[rol])
    if identidad.sub:
        _enlazar(usuario, identidad)
    db.add(usuario)
    db.flush()
    vinculado = db.execute(
        _VINCULAR, {"usuario_id": usuario.id, "perfil_id": perfil_id}
    )
    if getattr(vinculado, "rowcount", 0) != 1:
        raise SinAcceso()
    auditoria_usuarios.registrar_alta_google(db, usuario)
    return usuario


def _nueva_cuenta(email: str, nombre: str, role: str) -> Usuario:
    ahora = datetime.now(UTC)
    return Usuario(
        email=email,
        display_name=nombre,
        role=role,
        activo=True,
        password_hash=None,
        can_view_dashboard=False,
        token_version=0,
        created_at=ahora,
        updated_at=ahora,
    )


def _crear_invitado(db: Session, identidad: IdentidadGoogle) -> Usuario:
    """New account that waits as Invitado; Encargados and the Jefe get one aviso."""
    email = normalizar_email(identidad.email)
    nombre = (identidad.nombre or "").strip()[:NOMBRE_MAX] or email.split("@")[0]
    usuario = _nueva_cuenta(email, nombre, ROL_INVITADO)
    if identidad.sub:
        _enlazar(usuario, identidad)
    db.add(usuario)
    db.flush()
    _ = ensure_perfil(db, usuario)
    auditoria_usuarios.registrar_espera_google(db, usuario)
    avisar_cuenta_en_espera(db, nombre)
    return usuario


def avisar_cuenta_en_espera(db: Session, nombre: str) -> None:
    """One `cuenta_en_espera` aviso to every Encargado and the Jefe; the caller commits."""
    _ = db.execute(
        _AVISO_ESPERA,
        {"titulo": f"Nueva cuenta en espera: {nombre}", "enlace": ENLACE_ESPERA},
    )


def vincular(db: Session, usuario: Usuario, identidad: IdentidadGoogle) -> None:
    """Link `usuario` to this Google account; GoogleYaVinculada if it is someone else's.

    Also refused: the Google email being another account's `Email` (that account
    would otherwise lose its own Google sign-in), and replacing a different link
    (unlink first). Linking the same Google account again is a no-op. Audited;
    the caller commits.
    """
    if not identidad.sub:
        raise TokenGoogleInvalido("sub")
    duena = _por_sub(db, identidad.sub)
    if duena is not None and duena.id != usuario.id:
        raise GoogleYaVinculada("Esa cuenta de Google ya está vinculada a otro usuario.")
    if usuario.google_sub == identidad.sub:
        return
    if usuario.google_sub is not None:
        raise GoogleYaVinculada(
            "Ya tienes otra cuenta de Google vinculada. Desvincúlala primero."
        )
    otra = _buscar_usuario(db, normalizar_email(identidad.email))
    if otra is not None and otra.id != usuario.id:
        raise GoogleYaVinculada("Ese correo de Google pertenece a otro usuario.")
    _enlazar(usuario, identidad)
    usuario.updated_at = datetime.now(UTC)
    auditoria_usuarios.registrar_google(
        db, usuario, usuario, f"cuenta de Google vinculada: {usuario.google_email}"
    )


def desvincular(db: Session, actor: Usuario, usuario: Usuario) -> None:
    """Drop the Google link of `usuario` (no-op without one). Audited; the caller commits.

    Sessions are not revoked: the link only matters when signing in.
    """
    if usuario.google_sub is None and usuario.google_email is None:
        return
    anterior = usuario.google_email or "(sin correo)"
    usuario.google_sub = None
    usuario.google_email = None
    usuario.updated_at = datetime.now(UTC)
    auditoria_usuarios.registrar_google(
        db, actor, usuario, f"cuenta de Google desvinculada: {anterior}"
    )

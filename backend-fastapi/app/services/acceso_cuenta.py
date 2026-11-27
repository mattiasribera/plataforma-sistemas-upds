"""Account access before signing in: the login's email step and the account request.

The login asks for the email first (`POST /api/auth/verificar`) and then shows
the step that email needs:

- `password`: an active account with a password;
- `google`: an active account without a password (it signs in with Google), or
  an imported auxiliar/encargado perfil whose account Google creates on first use;
- `espera`: an Invitado account without a password, still waiting for access;
- `sin_acceso`: a deactivated account, or an imported perfil that may not
  become an account (Google refuses it too);
- `nueva`: nothing under that email, so the person may request an account.

The password login already answers "Correo no registrado", so this reveals
nothing new. `solicitar_cuenta` is the form version of an unknown Google
sign-in: a new Invitado account (no password, no Google link) that waits until
an Encargado or the Jefe enables it, with the same `cuenta_en_espera` aviso.
Once enabled it signs in with Google (matched by email) or with the password
the Jefe sets from Usuarios.
"""

from datetime import UTC, datetime, timedelta
from typing import Literal, cast

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.models.usuario import Usuario
from app.services import auditoria_usuarios
from app.services.asignacion_perfiles import NOMBRE_MAX, ensure_perfil
from app.services.google_auth import (
    ROL_INVITADO,
    ROLES_AUTOALTA,
    avisar_cuenta_en_espera,
    normalizar_email,
)

EstadoCorreo = Literal["password", "google", "espera", "sin_acceso", "nueva"]

# Usuarios.Email width.
EMAIL_MAX = 255
MOTIVO_MAX = 500
# Requests per hour, across everyone: each one notifies every Encargado and the Jefe.
SOLICITUDES_POR_HORA = 20

_PERFIL_SIN_CUENTA = text(
    """
    select rol, activo
      from horarios.perfiles
     where usuario_id is null
       and lower(btrim(correo)) = :correo
     order by activo desc, creado_en
     limit 1
    """
)


class CorreoRegistrado(Exception):
    """The email already has an account or a perfil: there is nothing to request."""

    def __init__(self, estado: EstadoCorreo) -> None:
        super().__init__(estado)
        self.estado: EstadoCorreo = estado


class DemasiadasSolicitudes(Exception):
    """Too many account requests in the last hour."""


def correo_valido(email: str) -> str | None:
    """The normalized email, or None if it does not look like one."""
    correo = normalizar_email(email)
    usuario, arroba, dominio = correo.partition("@")
    if (
        not arroba
        or not usuario
        or "." not in dominio.strip(".")
        or "@" in dominio
        or any(c.isspace() for c in correo)
        or len(correo) > EMAIL_MAX
    ):
        return None
    return correo


def _usuario(db: Session, email: str) -> Usuario | None:
    return db.scalars(
        select(Usuario).where(func.lower(func.trim(Usuario.email)) == email)
    ).first()


def estado_correo(db: Session, email: str) -> EstadoCorreo:
    """Which second step the login needs for `email` (already normalized)."""
    usuario = _usuario(db, email)
    if usuario is not None:
        if not usuario.activo:
            return "sin_acceso"
        if usuario.password_hash:
            return "password"
        return "espera" if usuario.role == ROL_INVITADO else "google"
    perfil = db.execute(_PERFIL_SIN_CUENTA, {"correo": email}).first()
    if perfil is None:
        return "nueva"
    rol = cast(str, perfil[0])
    activo = cast(bool, perfil[1])
    return "google" if activo and rol in ROLES_AUTOALTA else "sin_acceso"


def _solicitudes_recientes(db: Session) -> int:
    desde = datetime.now(UTC) - timedelta(hours=1)
    return db.scalar(
        select(func.count())
        .select_from(Usuario)
        .where(
            Usuario.role == ROL_INVITADO,
            Usuario.google_sub.is_(None),
            Usuario.created_at >= desde,
        )
    ) or 0


def solicitar_cuenta(
    db: Session, email: str, nombre: str, motivo: str | None
) -> Usuario:
    """New Invitado account requested from the login form; the caller commits.

    Raises CorreoRegistrado when the email is already known and
    DemasiadasSolicitudes past the hourly limit.
    """
    estado = estado_correo(db, email)
    if estado != "nueva":
        raise CorreoRegistrado(estado)
    if _solicitudes_recientes(db) >= SOLICITUDES_POR_HORA:
        raise DemasiadasSolicitudes()
    ahora = datetime.now(UTC)
    nombre_limpio = " ".join(nombre.split())[:NOMBRE_MAX]
    motivo_limpio = (motivo or "").strip()[:MOTIVO_MAX]
    usuario = Usuario(
        email=email,
        display_name=nombre_limpio,
        role=ROL_INVITADO,
        activo=True,
        password_hash=None,
        notas=f"Solicitud de cuenta: {motivo_limpio}" if motivo_limpio else None,
        can_view_dashboard=False,
        token_version=0,
        created_at=ahora,
        updated_at=ahora,
    )
    db.add(usuario)
    db.flush()
    _ = ensure_perfil(db, usuario)
    auditoria_usuarios.registrar_solicitud(db, usuario)
    avisar_cuenta_en_espera(db, nombre_limpio)
    return usuario

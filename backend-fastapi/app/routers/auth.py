from collections.abc import Callable
from datetime import UTC, datetime
from functools import partial
from typing import Annotated

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.core import rate_limit
from app.core.config import settings
from app.core.errors import bad_request, conflict, forbidden, not_found, unauthorized
from app.core.security import CurrentUser
from app.db.session import DbSession
from app.models.usuario import Usuario
from app.schemas.auth import (
    AuthConfigOut,
    CorreoIn,
    DemoLoginIn,
    EstadoCorreoOut,
    GoogleLoginIn,
    GoogleVinculoOut,
    LoginIn,
    LoginOut,
    PasswordIn,
    SolicitudCuentaIn,
)
from app.services.acceso_cuenta import (
    CorreoRegistrado,
    DemasiadasSolicitudes,
    correo_valido,
    estado_correo,
    solicitar_cuenta,
)
from app.services.demo import CUENTAS_DEMO, exigir_no_demo
from app.services.google_auth import (
    CuentaDesactivada,
    GoogleYaVinculada,
    IdentidadGoogle,
    SinAcceso,
    TokenGoogleInvalido,
    desvincular,
    resolver_cuenta,
    verificar_credencial,
    vincular,
)
from app.services.tokens import crear_token

MINIMO_PASSWORD = 8

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/login", response_model=LoginOut)
def login(dto: LoginIn, db: DbSession, request: Request):
    intento = rate_limit.reservar_intento(request, dto.email)
    try:
        user = _verificar_login(dto, db)
    except HTTPException as e:
        if e.status_code != 401:
            intento.cancel()
        raise
    except Exception:
        intento.cancel()
        raise
    intento.ok()
    return _sesion(user)


def _verificar_login(dto: LoginIn, db: DbSession) -> Usuario:
    email = dto.email.strip().lower()
    user = db.scalars(select(Usuario).where(func.lower(Usuario.email) == email)).first()
    if user is None:
        raise unauthorized("Correo no registrado")
    if not user.activo:
        raise forbidden("Usuario desactivado")
    if not user.password_hash:
        raise unauthorized(
            "Este usuario no tiene contraseña asignada. Contacta al administrador."
        )
    if not bcrypt.checkpw(dto.password.encode(), user.password_hash.encode()):
        raise unauthorized("Contraseña incorrecta")
    return user


CORREO_INVALIDO = "Ingresa un correo válido."
CORREO_YA_REGISTRADO = (
    "Ese correo ya tiene una cuenta o una solicitud. Vuelve e inicia sesión con él."
)
MUCHAS_SOLICITUDES = (
    "Hay muchas solicitudes en este momento. Inténtalo de nuevo en unos minutos."
)


def _correo(email: str) -> str:
    correo = correo_valido(email)
    if correo is None:
        raise bad_request(CORREO_INVALIDO)
    return correo


@router.post("/verificar", response_model=EstadoCorreoOut)
def verificar_correo(dto: CorreoIn, db: DbSession) -> EstadoCorreoOut:
    """Which second step the login needs for this email (no session needed)."""
    return EstadoCorreoOut(estado=estado_correo(db, _correo(dto.email)))


@router.post("/solicitud", response_model=EstadoCorreoOut, status_code=201)
def solicitar(dto: SolicitudCuentaIn, db: DbSession) -> EstadoCorreoOut:
    """Request an account: a new Invitado waits until an Encargado or the Jefe enables it."""
    correo = _correo(dto.email)
    if len(" ".join(dto.nombre.split())) < 3:
        raise bad_request("Ingresa tu nombre completo.")
    try:
        _ = solicitar_cuenta(db, correo, dto.nombre, dto.motivo)
        db.commit()
    except CorreoRegistrado:
        db.rollback()
        raise conflict(CORREO_YA_REGISTRADO) from None
    except DemasiadasSolicitudes:
        db.rollback()
        raise HTTPException(status_code=429, detail=MUCHAS_SOLICITUDES) from None
    except IntegrityError:
        # The same email requested twice at once: the other request won.
        db.rollback()
        raise conflict(CORREO_YA_REGISTRADO) from None
    return EstadoCorreoOut(estado="espera")


def _sesion(user: Usuario) -> dict[str, object]:
    """The app JWT and user summary returned by every login flavour."""
    token = crear_token(
        user.id,
        user.display_name,
        user.role,
        user.email,
        settings.JWT_SECRET,
        token_version=user.token_version,
    )
    return {
        "token": token,
        "user": {
            "id": user.id,
            "display_name": user.display_name,
            "role": user.role,
            "email": user.email,
            "estado_actual": user.estado_actual,
            "can_view_dashboard": user.can_view_dashboard,
        },
    }


Verificador = Callable[[str], IdentidadGoogle]

GOOGLE_INVALIDO = "No se pudo verificar tu cuenta de Google. Inténtalo de nuevo."
GOOGLE_SIN_ACCESO = "No tienes acceso. Pide al Encargado o a la Jefatura que te habilite."


def get_verificador() -> Verificador:
    """Google ID token verifier; tests override it to avoid the network."""
    return partial(verificar_credencial, client_id=settings.GOOGLE_CLIENT_ID)


@router.get("/config", response_model=AuthConfigOut, response_model_exclude_none=True)
def config() -> AuthConfigOut:
    """Public login options for the login page (no session needed)."""
    return AuthConfigOut(
        google_client_id=settings.GOOGLE_CLIENT_ID,
        google_enabled=settings.GOOGLE_LOGIN_ENABLED,
        demo=True if settings.DEMO_MODE else None,
    )


DEMO_PREPARANDO = "La demo se está preparando. Inténtalo de nuevo en un minuto."


def _exigir_demo() -> None:
    # A dependency, so with DEMO_MODE off even a malformed body answers 404.
    if not settings.DEMO_MODE:
        raise not_found()


@router.post("/demo", response_model=LoginOut, dependencies=[Depends(_exigir_demo)])
def login_demo(dto: DemoLoginIn, db: DbSession, request: Request):
    """Portfolio demo only: sign in as the seeded demo account of a role, no password."""
    rate_limit.limitar_demo(request)
    email = CUENTAS_DEMO[dto.rol].email
    user = db.scalars(select(Usuario).where(func.lower(Usuario.email) == email)).first()
    if user is None or not user.activo:
        raise HTTPException(status_code=503, detail=DEMO_PREPARANDO)
    return _sesion(user)


@router.post("/google", response_model=LoginOut)
def login_google(
    dto: GoogleLoginIn,
    db: DbSession,
    verificar: Annotated[Verificador, Depends(get_verificador)],
):
    """Sign in with a Google ID token; an unknown Google account waits as Invitado."""
    if not settings.GOOGLE_LOGIN_ENABLED:
        raise not_found()
    try:
        identidad = verificar(dto.credential)
    except TokenGoogleInvalido:
        raise unauthorized(GOOGLE_INVALIDO) from None
    # A concurrent first sign-in of the same Google account may win the unique
    # Email/GoogleSub race: retry once, it then resolves to that account.
    for intento in range(2):
        try:
            user = resolver_cuenta(db, identidad)
            db.commit()
            return _sesion(user)
        except CuentaDesactivada:
            db.rollback()
            raise forbidden("Usuario desactivado") from None
        except SinAcceso:
            db.rollback()
            raise forbidden(GOOGLE_SIN_ACCESO) from None
        except IntegrityError:
            db.rollback()
            if intento:
                raise
    raise AssertionError("unreachable")


def _verificar_para_vincular(verificar: Verificador, credential: str) -> IdentidadGoogle:
    # 400, not 401: the session is valid and the app drops a session on any 401.
    if not settings.GOOGLE_LOGIN_ENABLED:
        raise not_found()
    try:
        return verificar(credential)
    except TokenGoogleInvalido:
        raise bad_request(GOOGLE_INVALIDO) from None


def _mi_usuario(db: DbSession, user: Usuario) -> Usuario:
    usuario = db.get(Usuario, user.id)
    if usuario is None:
        raise not_found("Usuario no encontrado")
    return usuario


@router.get("/google/vinculo", response_model=GoogleVinculoOut)
def estado_vinculo(db: DbSession, user: CurrentUser) -> GoogleVinculoOut:
    """The Google account linked to the session's account (null = none)."""
    return GoogleVinculoOut(google_email=_mi_usuario(db, user).google_email)


@router.post("/google/vincular", response_model=GoogleVinculoOut)
def vincular_google(
    dto: GoogleLoginIn,
    db: DbSession,
    user: CurrentUser,
    verificar: Annotated[Verificador, Depends(get_verificador)],
) -> GoogleVinculoOut:
    """Link the session's own account to the Google account of the ID token."""
    identidad = _verificar_para_vincular(verificar, dto.credential)
    usuario = _mi_usuario(db, user)
    try:
        vincular(db, usuario, identidad)
        db.commit()
    except GoogleYaVinculada as e:
        db.rollback()
        raise conflict(str(e)) from None
    except IntegrityError:
        db.rollback()
        raise conflict("Esa cuenta de Google ya está vinculada a otro usuario.") from None
    return GoogleVinculoOut(google_email=usuario.google_email)


@router.delete("/google/vincular", response_model=GoogleVinculoOut)
def desvincular_google(db: DbSession, user: CurrentUser) -> GoogleVinculoOut:
    """Unlink the session's own account (its sessions stay valid)."""
    usuario = _mi_usuario(db, user)
    desvincular(db, user, usuario)
    db.commit()
    return GoogleVinculoOut(google_email=None)


@router.post("/password", status_code=204)
def cambiar_password(
    dto: PasswordIn, db: DbSession, user: CurrentUser, request: Request
) -> None:
    """Cada uno cambia su propia contraseña: nunca la de otro."""
    # Shared demo accounts: one visitor must not lock the others out.
    exigir_no_demo(user.email)
    if len(dto.nueva) < MINIMO_PASSWORD:
        raise bad_request(
            f"La contraseña nueva necesita al menos {MINIMO_PASSWORD} caracteres"
        )
    if dto.nueva == dto.actual:
        raise bad_request("La contraseña nueva tiene que ser distinta a la actual")
    usuario = db.get(Usuario, user.id)
    if usuario is None:
        raise not_found("Usuario no encontrado")
    intento = rate_limit.reservar_intento(request, user.email)
    if not usuario.password_hash or not bcrypt.checkpw(
        dto.actual.encode(), usuario.password_hash.encode()
    ):
        raise unauthorized("La contraseña actual no coincide")
    intento.ok()
    usuario.password_hash = bcrypt.hashpw(dto.nueva.encode(), bcrypt.gensalt()).decode()
    usuario.token_version += 1
    usuario.updated_at = datetime.now(UTC)
    db.commit()

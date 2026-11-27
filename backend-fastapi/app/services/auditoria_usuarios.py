"""Audit trail of the general user management (entidad `usuario`).

Shared by `/api/usuarios` and `/api/asignacion/usuarios`, so every path that
creates or edits an account leaves one `AuditoriaCambios` row per request:
take a `foto` before the change, apply it, then `registrar_cambios` writes the
fields that really changed as `campo: anterior → nuevo` (nothing when no field
changed). The password is never written, only "contraseña restablecida".
Like `auditoria.registrar`, it only adds the row; the caller commits.
"""

from collections.abc import Mapping

from sqlalchemy.orm import Session

from app.models.usuario import Usuario
from app.services import auditoria

ENTIDAD = "usuario"

# Usuario attribute -> Spanish label shown in the audit trail.
ETIQUETAS: dict[str, str] = {
    "display_name": "nombre",
    "email": "correo",
    "role": "rol",
    "activo": "activo",
    "especialidad": "especialidad",
}

Valores = Mapping[str, object]


def foto(target: Usuario) -> dict[str, object]:
    """The audited identity fields of `target`, to compare after a change."""
    return {campo: getattr(target, campo) for campo in ETIQUETAS}


def _texto(valor: object) -> str:
    if valor is None or valor == "":
        return "(vacío)"
    if isinstance(valor, bool):
        return "sí" if valor else "no"
    return str(valor)


def describir(
    antes: Valores, despues: Valores, etiquetas: Mapping[str, str] = ETIQUETAS
) -> list[str]:
    """`etiqueta: anterior → nuevo` for every key whose value changed."""
    return [
        f"{etiquetas.get(campo, campo)}: {_texto(antes[campo])} → {_texto(despues.get(campo))}"
        for campo in antes
        if antes[campo] != despues.get(campo)
    ]


def _registrar(
    db: Session, actor: Usuario, accion: str, target: Usuario, detalle: str
) -> None:
    auditoria.registrar(
        db, actor, accion, ENTIDAD, target.id, f"{target.email}: {detalle}"
    )


def registrar_alta(db: Session, actor: Usuario, target: Usuario) -> None:
    estado = "activo" if target.activo else "inactivo"
    _registrar(
        db,
        actor,
        "crear",
        target,
        f"alta como {target.role} ({target.display_name}, {estado})",
    )


def registrar_alta_google(db: Session, target: Usuario) -> None:
    """Account created by its own first Google sign-in: the actor is the account."""
    _registrar(db, target, "crear", target, "cuenta creada al iniciar sesión con Google")


def registrar_espera_google(db: Session, target: Usuario) -> None:
    """Unknown Google account that signed in: created as Invitado, waiting for access."""
    _registrar(
        db, target, "crear", target, "cuenta creada en espera al iniciar sesión con Google"
    )


def registrar_solicitud(db: Session, target: Usuario) -> None:
    """Account requested from the login form: created as Invitado, waiting for access."""
    _registrar(
        db, target, "crear", target, "cuenta solicitada desde el inicio de sesión (en espera)"
    )


def registrar_google(db: Session, actor: Usuario, target: Usuario, detalle: str) -> None:
    """Google account linked or unlinked (by its owner or the Jefe)."""
    _registrar(db, actor, "editar", target, detalle)


def registrar_cambios(
    db: Session,
    actor: Usuario,
    target: Usuario,
    antes: Valores,
    extra: list[str] | None = None,
) -> bool:
    """One `editar` row with every changed field (plus `extra`); False if none."""
    cambios = describir(antes, foto(target)) + (extra or [])
    if not cambios:
        return False
    _registrar(db, actor, "editar", target, "; ".join(cambios))
    return True


def registrar_password(db: Session, actor: Usuario, target: Usuario) -> None:
    _registrar(db, actor, "editar", target, "contraseña restablecida")

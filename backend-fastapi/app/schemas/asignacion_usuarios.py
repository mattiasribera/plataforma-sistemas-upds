"""Schemas for asignacion user management (old Supabase `perfiles` screen).

Identity lives in Soporte `Usuarios`; these schemas speak the asignacion rol
names and are translated in `routers/asignacion/usuarios.py`.
"""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.asignacion_turnos import TurnoCodigo

RolAsignacion = Literal[
    "admin", "auxiliar", "decano", "encargado", "invitado", "tecnico"
]
# A new account always gets access (old fn_crear_usuario set, plus tecnico).
RolNuevo = Literal["admin", "auxiliar", "decano", "encargado", "tecnico"]


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class UsuarioAsignacionOut(BaseModel):
    """A perfil joined with its Soporte user (`role` = Usuarios.Role).

    The action flags come from `services/politica_usuarios.py` for the actor
    asking; the screen only offers what the API would accept.
    """

    id: UUID
    # Null for an imported perfil without account (`sin_cuenta`): read-only.
    usuario_id: int | None
    nombre_completo: str
    # Null (like google_email and especialidad) for the read-only team list of an
    # Auxiliar (politica_usuarios.ve_contacto).
    correo: str | None
    rol: RolAsignacion
    role: str
    activo: bool
    turno_habitual: TurnoCodigo | None
    sabado_rotativo: bool
    # Email of the linked Google account (null = not linked).
    google_email: str | None = None
    # Soporte `Usuarios.Especialidad`; edited through /api/usuarios/{id}/especialidad.
    especialidad: str | None = None
    # Imported perfil (auxiliar/encargado) whose person has no account yet;
    # it gets one on the first Google sign-in.
    sin_cuenta: bool = False
    # The actor may change name, password, activo and turno fields.
    editable: bool = False
    # The actor may reset its password (never a Jefe's, unless the actor is a Jefe).
    puede_cambiar_password: bool = False
    # The actor may deactivate it (for an invitado: reject it).
    puede_desactivar: bool = False
    # Rols the actor may move it to (its current rol excluded).
    roles_permitidos: list[RolAsignacion] = []


class AlcanceOut(BaseModel):
    """What the actor may do on the users screen as a whole."""

    alcance: str
    # Rols a new account may get from this actor (empty = no "Nueva cuenta").
    roles_creables: list[RolNuevo]
    puede_desvincular_google: bool


class UsuarioAsignacionCreateIn(_In):
    # perfiles_textos_check: 1..120 chars after trim.
    nombre_completo: str = Field(max_length=120)
    correo: str = Field(max_length=255)
    password: str = Field(max_length=72)
    rol: RolNuevo


class UsuarioAsignacionUpdateIn(_In):
    """Only the fields sent are changed (`turno_habitual: null` clears it)."""

    nombre_completo: str | None = Field(default=None, max_length=120)
    rol: RolAsignacion | None = None
    activo: bool | None = None
    turno_habitual: TurnoCodigo | None = None
    sabado_rotativo: bool | None = None


class PasswordIn(_In):
    password: str = Field(max_length=72)

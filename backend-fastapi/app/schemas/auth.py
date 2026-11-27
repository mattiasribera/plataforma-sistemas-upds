from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.services.demo import RolDemo


class LoginIn(BaseModel):
    email: str
    password: str


class PasswordIn(BaseModel):
    actual: str
    nueva: str


class LoginUserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    display_name: str
    role: str
    email: str
    estado_actual: str
    can_view_dashboard: bool


class LoginOut(BaseModel):
    token: str
    user: LoginUserOut


class GoogleLoginIn(BaseModel):
    credential: str = Field(min_length=1, max_length=8192)


class AuthConfigOut(BaseModel):
    google_client_id: str
    google_enabled: bool
    # Only present (true) with DEMO_MODE: the login page then offers the demo sign-in.
    demo: bool | None = None


class DemoLoginIn(BaseModel):
    rol: RolDemo


class GoogleVinculoOut(BaseModel):
    """Google account linked to an account (its email; null = not linked)."""

    google_email: str | None


class CorreoIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)


class EstadoCorreoOut(BaseModel):
    """The login step an email needs (see `services/acceso_cuenta.py`)."""

    estado: Literal["password", "google", "espera", "sin_acceso", "nueva"]


class SolicitudCuentaIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    nombre: str = Field(min_length=3, max_length=120)
    motivo: str | None = Field(default=None, max_length=500)

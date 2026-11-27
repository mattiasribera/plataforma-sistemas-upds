"""User-facing API messages address the user as "tú" (feature limpieza-ia-tu-sabados)."""

from app.routers.usuarios import ROL_INVALIDO
from app.services.asignacion.sql import FORBIDDEN_MESSAGE


def test_forbidden_message_uses_tu() -> None:
    assert FORBIDDEN_MESSAGE == "No tienes permisos para realizar esta acción."


def test_invalid_role_message_uses_tu() -> None:
    assert ROL_INVALIDO.startswith("Rol inválido. Usa: ")

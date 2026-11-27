"""The login's email step and the account request.

`POST /api/auth/verificar` answers which second step an email needs
(password, google, espera, sin_acceso or nueva). `POST /api/auth/solicitud`
creates a waiting Invitado account from the login form, with one
`cuenta_en_espera` aviso per Encargado/Jefe and an audit row.

Everything lives under a test-only domain and is deleted afterwards (the test
DB has no seed users); avisos are found by the marker in their title.
"""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import cast
from uuid import uuid4

import bcrypt
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services import acceso_cuenta
from app.services.acceso_cuenta import correo_valido
from app.services.asignacion_perfiles import ensure_perfil

client: httpx.Client = TestClient(app)
DOMAIN = "test-acceso-cuenta.local"
MARCA = "Prueba Solicitud"


def _correo() -> str:
    return f"{uuid4().hex[:10]}@{DOMAIN}"


@pytest.fixture(autouse=True)
def limpieza() -> Iterator[None]:
    yield
    patron = f"%@{DOMAIN}"
    with SessionLocal() as db:
        for sql, params in (
            (
                """delete from horarios.avisos
                    where tipo = 'cuenta_en_espera' and titulo like :m""",
                {"m": f"%{MARCA}%"},
            ),
            (
                """delete from horarios.avisos where destinatario_id in
                     (select id from horarios.perfiles where lower(correo) like :p)""",
                {"p": patron},
            ),
            (
                """delete from "AuditoriaCambios" where "UsuarioId" in
                     (select "Id" from "Usuarios" where "Email" like :p)""",
                {"p": patron},
            ),
            (
                """delete from horarios.permisos_usuario where usuario_id in
                     (select "Id" from "Usuarios" where "Email" like :p)""",
                {"p": patron},
            ),
            ("delete from horarios.perfiles where lower(correo) like :p", {"p": patron}),
            ('delete from "Usuarios" where "Email" like :p', {"p": patron}),
        ):
            _ = db.execute(text(sql), params)
        db.commit()


def _usuario(
    email: str,
    role: str = "Tecnico",
    activo: bool = True,
    password: str | None = None,
    perfil: bool = False,
) -> int:
    now = datetime.now(UTC)
    with SessionLocal() as db:
        usuario = Usuario(
            email=email,
            display_name=f"{MARCA} {role}",
            role=role,
            activo=activo,
            password_hash=(
                bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
                if password
                else None
            ),
            created_at=now,
            updated_at=now,
        )
        db.add(usuario)
        db.flush()
        if perfil:
            _ = ensure_perfil(db, usuario)
        db.commit()
        return usuario.id


def _perfil_importado(email: str, rol: str, activo: bool = True) -> None:
    """A perfil without account, as the auxiliares import leaves it."""
    with SessionLocal() as db:
        _ = db.execute(
            text(
                """insert into horarios.perfiles (nombre_completo, correo, rol, activo)
                   values (:n, :c, :r, :a)"""
            ),
            {"n": f"{MARCA} importado", "c": email, "r": rol, "a": activo},
        )
        db.commit()


def _uno(sql: str, **params: object) -> object:
    with SessionLocal() as db:
        return cast(object, db.execute(text(sql), params).scalar_one())


def _verificar(email: str) -> httpx.Response:
    return client.post("/api/auth/verificar", json={"email": email})


def _estado(email: str) -> str:
    respuesta = _verificar(email)
    assert respuesta.status_code == 200, respuesta.text
    return cast(str, respuesta.json()["estado"])


def _solicitar(email: str, nombre: str = f"{MARCA} Persona", motivo: str | None = None):
    return client.post(
        "/api/auth/solicitud",
        json={"email": email, "nombre": nombre, "motivo": motivo},
    )


# --- Email format (no DB) ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("entrada", "esperado"),
    [
        ("  Ana.Perez@UPDS.edu.bo ", "ana.perez@upds.edu.bo"),
        ("x@y.co", "x@y.co"),
        ("sin-arroba.com", None),
        ("@upds.edu.bo", None),
        ("ana@localhost", None),
        ("ana@@upds.edu.bo", None),
        ("ana perez@upds.edu.bo", None),
        ("ana@.com", None),
    ],
)
def test_correo_valido(entrada: str, esperado: str | None) -> None:
    assert correo_valido(entrada) == esperado


# --- POST /api/auth/verificar --------------------------------------------------------------


def test_unknown_email_is_nueva() -> None:
    assert _estado(_correo()) == "nueva"


def test_account_with_password_is_password_case_insensitive() -> None:
    email = _correo()
    _ = _usuario(email, password="secreta-123")
    assert _estado(f"  {email.upper()} ") == "password"


def test_account_without_password_signs_in_with_google() -> None:
    email = _correo()
    _ = _usuario(email)
    assert _estado(email) == "google"


def test_waiting_invitado_is_espera() -> None:
    email = _correo()
    _ = _usuario(email, role="Invitado")
    assert _estado(email) == "espera"


def test_invitado_with_password_goes_to_password() -> None:
    email = _correo()
    _ = _usuario(email, role="Invitado", password="secreta-123")
    assert _estado(email) == "password"


def test_deactivated_account_has_no_access() -> None:
    email = _correo()
    _ = _usuario(email, activo=False, password="secreta-123")
    assert _estado(email) == "sin_acceso"


def test_imported_auxiliar_perfil_signs_in_with_google() -> None:
    email = _correo()
    _perfil_importado(email, "auxiliar")
    assert _estado(email) == "google"


def test_imported_perfil_that_cannot_become_an_account_has_no_access() -> None:
    email = _correo()
    _perfil_importado(email, "auxiliar", activo=False)
    assert _estado(email) == "sin_acceso"


def test_invalid_email_is_rejected() -> None:
    respuesta = _verificar("no-es-un-correo")
    assert respuesta.status_code == 400
    assert respuesta.json()["detail"] == "Ingresa un correo válido."


# --- POST /api/auth/solicitud ------------------------------------------------------------


def test_request_creates_a_waiting_invitado_with_aviso_and_audit() -> None:
    encargado = _correo()
    _ = _usuario(encargado, role="Encargado", perfil=True)
    email = _correo()
    nombre = f"{MARCA} {uuid4().hex[:6]}"

    respuesta = _solicitar(email.upper(), nombre=f"  {nombre}  ", motivo="Soy técnico nuevo")

    assert respuesta.status_code == 201, respuesta.text
    assert respuesta.json() == {"estado": "espera"}
    with SessionLocal() as db:
        u = db.query(Usuario).filter(Usuario.email == email).one()
        assert (u.role, u.activo, u.password_hash, u.google_sub) == (
            "Invitado",
            True,
            None,
            None,
        )
        assert u.display_name == nombre
        assert u.notas == "Solicitud de cuenta: Soy técnico nuevo"
        uid = u.id
    assert _estado(email) == "espera"
    assert _uno(
        """select count(*) from horarios.perfiles where usuario_id = :u""", u=uid
    ) == 1
    assert _uno(
        """select count(*) from horarios.avisos a
             join horarios.perfiles p on p.id = a.destinatario_id
            where a.tipo = 'cuenta_en_espera' and lower(p.correo) = :c
              and a.titulo = :t""",
        c=encargado,
        t=f"Nueva cuenta en espera: {nombre}",
    ) == 1
    assert _uno(
        """select "Detalle" from "AuditoriaCambios"
            where "Entidad" = 'usuario' and "EntidadId" = :u""",
        u=uid,
    ) == f"{email}: cuenta solicitada desde el inicio de sesión (en espera)"


def test_requested_account_cannot_sign_in_with_a_password() -> None:
    email = _correo()
    assert _solicitar(email).status_code == 201
    respuesta = client.post("/api/auth/login", json={"email": email, "password": "x" * 8})
    assert respuesta.status_code == 401


def test_request_without_motivo_leaves_no_notes() -> None:
    email = _correo()
    assert _solicitar(email, motivo="   ").status_code == 201
    assert _uno('select "Notas" from "Usuarios" where "Email" = :e', e=email) is None


@pytest.mark.parametrize("existente", ["password", "espera", "importado"])
def test_known_email_cannot_request_again(existente: str) -> None:
    email = _correo()
    if existente == "password":
        _ = _usuario(email, password="secreta-123")
    elif existente == "espera":
        assert _solicitar(email).status_code == 201
    else:
        _perfil_importado(email, "encargado")
    respuesta = _solicitar(email)
    assert respuesta.status_code == 409
    assert "ya tiene una cuenta" in respuesta.json()["detail"]
    assert _uno('select count(*) from "Usuarios" where "Email" = :e', e=email) == (
        0 if existente == "importado" else 1
    )


def test_request_needs_a_valid_email_and_name() -> None:
    assert _solicitar("no-es-un-correo").status_code == 400
    assert _solicitar(_correo(), nombre="ab").status_code == 422
    assert _solicitar(_correo(), nombre="  ab  ").status_code == 400


def test_request_past_the_hourly_limit_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(acceso_cuenta, "SOLICITUDES_POR_HORA", 0)
    email = _correo()
    respuesta = _solicitar(email)
    assert respuesta.status_code == 429
    assert _uno('select count(*) from "Usuarios" where "Email" = :e', e=email) == 0

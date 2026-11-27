"""Demo mode locks the shared demo accounts against account writes.

With DEMO_MODE on, every admin write that changes a demo account (activo, role,
name, password reset, Google unlink, especialidad, permisos) answers 403
"No disponible en la demo." and changes nothing; other accounts stay editable.
With DEMO_MODE off the same writes work as always.
"""

from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select, text

from app.core.config import settings
from app.db.base import SessionLocal
from app.main import app
from app.models.auditoria import AuditoriaCambio
from app.models.usuario import Usuario
from app.services.demo import CUENTAS_DEMO, NO_EN_DEMO
from app.services.tokens import crear_token

client = TestClient(app)
# A Tecnico of tests/ci_seed.py: a seeded account that is not a demo account.
NO_DEMO_ID = 2


@dataclass(frozen=True)
class Cuenta:
    id: int
    perfil_id: str
    email: str


def _token(usuario: Usuario) -> str:
    return crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        settings.JWT_SECRET,
        token_version=usuario.token_version,
    )


def _foto(uid: int) -> dict[str, Any]:
    """Everything an account write could change on `uid`."""
    with SessionLocal() as db:
        u = db.get(Usuario, uid)
        assert u is not None
        perfil = db.execute(
            text(
                "select nombre_completo, rol, activo, turno_habitual "
                "from horarios.perfiles where usuario_id = :u"
            ),
            {"u": uid},
        ).one()
        permisos = db.execute(
            text(
                "select count(*) from horarios.permisos_usuario where usuario_id = :u"
            ),
            {"u": uid},
        ).scalar_one()
        return {
            "activo": u.activo,
            "role": u.role,
            "nombre": u.display_name,
            "hash": u.password_hash,
            "especialidad": u.especialidad,
            "google": u.google_sub,
            "token_version": u.token_version,
            "perfil": tuple(perfil),
            "permisos": permisos,
        }


@pytest.fixture
def demo(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "DEMO_MODE", True)


@pytest.fixture
def cuentas() -> Iterator[dict[str, Cuenta]]:
    """The demo accounts (created when missing, with their perfiles), removed after."""
    creadas: list[int] = []
    ahora = datetime.now(UTC)
    with SessionLocal() as db:
        for cuenta in CUENTAS_DEMO.values():
            existe = db.scalars(
                select(Usuario).where(func.lower(Usuario.email) == cuenta.email)
            ).first()
            if existe is None:
                nuevo = Usuario(
                    email=cuenta.email,
                    display_name=cuenta.nombre,
                    role=cuenta.role,
                    estado_actual="Ausente",
                    can_view_dashboard=cuenta.dashboard,
                    activo=True,
                    token_version=0,
                    created_at=ahora,
                    updated_at=ahora,
                )
                db.add(nuevo)
                db.flush()
                creadas.append(nuevo.id)
        db.commit()
        jefe = db.scalars(
            select(Usuario).where(Usuario.email == CUENTAS_DEMO["jefe"].email)
        ).one()
    # Listing the users syncs every account's perfil.
    r = client.get("/api/asignacion/usuarios", headers=_auth(jefe))
    assert r.status_code == 200
    with SessionLocal() as db:
        filas = {
            rol: db.execute(
                text(
                    'select u."Id", p.id from "Usuarios" u join horarios.perfiles p '
                    'on p.usuario_id = u."Id" where u."Email" = :e'
                ),
                {"e": c.email},
            ).one()
            for rol, c in CUENTAS_DEMO.items()
        }
    try:
        yield {
            rol: Cuenta(int(uid), str(pid), CUENTAS_DEMO[rol].email)  # type: ignore[index]
            for rol, (uid, pid) in filas.items()
        }
    finally:
        with SessionLocal() as db:
            if creadas:
                db.execute(
                    delete(AuditoriaCambio).where(
                        AuditoriaCambio.usuario_id.in_(creadas)
                    )
                )
                db.execute(
                    text("delete from horarios.perfiles where usuario_id = any(:ids)"),
                    {"ids": creadas},
                )
                db.execute(delete(Usuario).where(Usuario.id.in_(creadas)))
            db.commit()


def _auth(usuario: Usuario) -> dict[str, str]:
    return {"Authorization": f"Bearer {_token(usuario)}"}


def _jefe_demo() -> dict[str, str]:
    with SessionLocal() as db:
        jefe = db.scalars(
            select(Usuario).where(Usuario.email == CUENTAS_DEMO["jefe"].email)
        ).one()
        return _auth(jefe)


Escritura = Callable[[Cuenta], tuple[str, str, dict[str, Any] | None]]

ESCRITURAS: dict[str, Escritura] = {
    "soporte_activo": lambda c: (
        "PATCH",
        f"/api/usuarios/{c.id}/activo",
        {"activo": False},
    ),
    "soporte_rol": lambda c: (
        "PATCH",
        f"/api/usuarios/{c.id}/rol",
        {"role": "Auxiliar"},
    ),
    "soporte_reset_password": lambda c: (
        "POST",
        f"/api/usuarios/{c.id}/reset-password",
        {"password": "otra-clave-larga-1"},
    ),
    "soporte_especialidad": lambda c: (
        "PATCH",
        f"/api/usuarios/{c.id}/especialidad",
        {"especialidad": "Redes"},
    ),
    "asignacion_nombre": lambda c: (
        "PATCH",
        f"/api/asignacion/usuarios/{c.perfil_id}",
        {"nombre_completo": "Otro Nombre"},
    ),
    "asignacion_activo": lambda c: (
        "PATCH",
        f"/api/asignacion/usuarios/{c.perfil_id}",
        {"activo": False},
    ),
    "asignacion_rol": lambda c: (
        "PATCH",
        f"/api/asignacion/usuarios/{c.perfil_id}",
        {"rol": "auxiliar"},
    ),
    "asignacion_turno": lambda c: (
        "PATCH",
        f"/api/asignacion/usuarios/{c.perfil_id}",
        {"turno_habitual": "N"},
    ),
    "asignacion_password": lambda c: (
        "POST",
        f"/api/asignacion/usuarios/{c.perfil_id}/password",
        {"password": "otra-clave-larga-1"},
    ),
    "asignacion_google": lambda c: (
        "DELETE",
        f"/api/asignacion/usuarios/{c.perfil_id}/google",
        None,
    ),
    "permisos": lambda c: (
        "PUT",
        f"/api/asignacion/permisos/usuarios/{c.id}",
        {"permisos": {"inventario": "ver"}},
    ),
}


def _enviar(escritura: Escritura, cuenta: Cuenta, headers: dict[str, str]):
    metodo, url, cuerpo = escritura(cuenta)
    return client.request(metodo, url, json=cuerpo, headers=headers)


def _mensaje(r) -> str:  # type: ignore[no-untyped-def]
    detalle = r.json()["detail"]
    return detalle["message"] if isinstance(detalle, dict) else detalle


@pytest.mark.parametrize("nombre", list(ESCRITURAS))
def test_demo_jefe_cannot_change_a_demo_account(
    nombre: str, cuentas: dict[str, Cuenta], demo: None
) -> None:
    objetivo = cuentas["tecnico"]
    antes = _foto(objetivo.id)
    r = _enviar(ESCRITURAS[nombre], objetivo, _jefe_demo())
    assert r.status_code == 403
    assert _mensaje(r) == NO_EN_DEMO
    assert _foto(objetivo.id) == antes


def test_demo_jefe_cannot_change_its_own_demo_account(
    cuentas: dict[str, Cuenta], demo: None
) -> None:
    propia = cuentas["jefe"]
    antes = _foto(propia.id)
    r = _enviar(ESCRITURAS["asignacion_nombre"], propia, _jefe_demo())
    assert r.status_code == 403
    assert _mensaje(r) == NO_EN_DEMO
    assert _foto(propia.id) == antes


def test_demo_jefe_can_still_edit_a_seeded_account_that_is_not_demo(
    cuentas: dict[str, Cuenta], demo: None
) -> None:
    antes = _foto(NO_DEMO_ID)
    try:
        r = client.patch(
            f"/api/usuarios/{NO_DEMO_ID}/especialidad",
            json={"especialidad": "Redes demo"},
            headers=_jefe_demo(),
        )
        assert r.status_code == 204
        assert _foto(NO_DEMO_ID)["especialidad"] == "Redes demo"
    finally:
        with SessionLocal() as db:
            usuario = db.get(Usuario, NO_DEMO_ID)
            assert usuario is not None
            usuario.especialidad = antes["especialidad"]
            db.commit()


def test_demo_jefe_can_still_create_users(
    cuentas: dict[str, Cuenta], demo: None
) -> None:
    email = "nuevo.demo.visitante@ci.invalid"
    try:
        r = client.post(
            "/api/usuarios",
            json={
                "email": email,
                "display_name": "Visitante Nuevo",
                "role": "Tecnico",
                "password": "clave-larga-123",
                "activo": True,
            },
            headers=_jefe_demo(),
        )
        assert r.status_code == 201
    finally:
        with SessionLocal() as db:
            nuevo = db.scalars(select(Usuario).where(Usuario.email == email)).first()
            if nuevo is not None:
                db.execute(
                    text("delete from horarios.perfiles where usuario_id = :u"),
                    {"u": nuevo.id},
                )
                db.delete(nuevo)
            db.commit()


@pytest.mark.parametrize("nombre", list(ESCRITURAS))
def test_with_demo_mode_off_the_same_writes_still_work(
    nombre: str, cuentas: dict[str, Cuenta]
) -> None:
    assert settings.DEMO_MODE is False
    objetivo = cuentas["tecnico"]
    antes = _foto(objetivo.id)
    r = _enviar(ESCRITURAS[nombre], objetivo, _jefe_demo())
    assert r.status_code in (200, 204), r.text
    if nombre != "asignacion_google":  # the account has no Google link to drop
        assert _foto(objetivo.id) != antes

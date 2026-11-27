"""Access control of the Soporte routers (security audit A1).

An Invitado is an account still waiting for access: any Google account that signs
in for the first time gets one, with a valid session. Until an Encargado or the
Jefe enables it, it only sees the waiting screen (`/espera`, which reads
`/api/asignacion/me`), so the Soporte routers refuse it: no team data and no
presence changes. The legitimate roles keep their access.

Self-contained: every account the tests need is created here and deleted at
teardown.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from starlette.websockets import WebSocketDisconnect

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token

client = TestClient(app)
DOMAIN = "test-seguridad-soporte.local"
MakeUsuario = Callable[..., Usuario]

# Read endpoints of the Soporte routers that only asked for a session.
LECTURAS = [
    "/api/usuarios",
    "/api/usuarios?incluir_inactivos=true",
    "/api/usuarios/me",
    "/api/usuarios/notas",
    "/api/horarios",
    "/api/horarios/periodos",
    "/api/horarios/cobertura",
    "/api/jerarquia/grupos-padres",
    "/api/jerarquia/grupos",
    "/api/jerarquia/areas",
    "/api/jerarquia/arbol",
    "/api/areas",
]


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    created: list[int] = []

    def _make(role: str, activo: bool = True, nombre: str | None = None) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=nombre or f"Prueba {role} {uuid4().hex[:6]}",
                role=role,
                activo=activo,
                estado_actual="Ausente",
                notas="nota original",
                created_at=now,
                updated_at=now,
            )
            db.add(usuario)
            db.commit()
            db.refresh(usuario)
            db.expunge(usuario)
        created.append(usuario.id)
        return usuario

    yield _make
    with SessionLocal() as db:
        params = {"ids": created}
        db.execute(
            text("delete from horarios.perfiles where usuario_id = any(:ids)"), params
        )
        db.execute(text('delete from "Usuarios" where "Id" = any(:ids)'), params)
        db.commit()


def _token(u: Usuario) -> str:
    return crear_token(
        u.id,
        u.display_name,
        u.role,
        u.email,
        os.environ["JWT_SECRET"],
        token_version=u.token_version,
    )


def _auth(u: Usuario) -> dict[str, str]:
    return {"Authorization": f"Bearer {_token(u)}"}


def _fila(uid: int) -> Usuario:
    with SessionLocal() as db:
        u = db.get(Usuario, uid)
        assert u is not None
        db.expunge(u)
        return u


# --- Invitado: nothing beyond the waiting screen ---------------------------------


@pytest.mark.parametrize("ruta", LECTURAS)
def test_invitado_no_lee_datos_de_soporte(make_usuario: MakeUsuario, ruta: str) -> None:
    make_usuario("Tecnico", nombre="Tecnico Visible SEG")
    invitado = make_usuario("Invitado")
    r = client.get(ruta, headers=_auth(invitado))
    assert r.status_code == 403, r.text
    assert "Tecnico Visible SEG" not in r.text


@pytest.mark.parametrize("ruta", LECTURAS)
def test_tecnico_sigue_leyendo_soporte(make_usuario: MakeUsuario, ruta: str) -> None:
    tecnico = make_usuario("Tecnico")
    assert client.get(ruta, headers=_auth(tecnico)).status_code == 200


def test_auxiliar_sigue_viendo_la_presencia_del_equipo(
    make_usuario: MakeUsuario,
) -> None:
    # The lab ficha (ficha.service.ts) reads GET /api/usuarios for every role.
    auxiliar = make_usuario("Auxiliar")
    r = client.get("/api/usuarios", headers=_auth(auxiliar))
    assert r.status_code == 200, r.text


def test_invitado_no_se_marca_presente(make_usuario: MakeUsuario) -> None:
    invitado = make_usuario("Invitado")
    r = client.post(
        "/api/usuarios/sesion", json={"conectado": True}, headers=_auth(invitado)
    )
    assert r.status_code == 403, r.text
    assert _fila(invitado.id).estado_actual == "Ausente"


def test_invitado_no_escribe_notas(make_usuario: MakeUsuario) -> None:
    invitado = make_usuario("Invitado")
    r = client.put(
        "/api/usuarios/notas", json={"contenido": "pisada"}, headers=_auth(invitado)
    )
    assert r.status_code == 403, r.text
    assert _fila(invitado.id).notas == "nota original"


def test_invitado_sigue_viendo_su_espera(make_usuario: MakeUsuario) -> None:
    # The waiting screen re-reads the perfil: that must keep working.
    invitado = make_usuario("Invitado")
    r = client.get("/api/asignacion/me", headers=_auth(invitado))
    assert r.status_code == 200, r.text


def test_invitado_no_entra_al_chat_del_equipo(make_usuario: MakeUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    invitado = make_usuario("Invitado")
    with client.websocket_connect(
        "/ws", params={"access_token": _token(tecnico)}
    ) as equipo:
        equipo.receive_json()  # the tecnico's own connect
        with (
            pytest.raises(WebSocketDisconnect) as cierre,
            client.websocket_connect(
                "/ws", params={"access_token": _token(invitado)}
            ) as intruso,
        ):
            intruso.receive_json()
        assert cierre.value.code == 4403
        # The team hears nothing from the refused socket: its next message is
        # the tecnico's own chat line.
        equipo.send_json({"type": "send_message", "message": "solo equipo SEG"})
        siguiente = equipo.receive_json()
        assert siguiente["type"] == "receive_message"
        assert siguiente["message"] == "solo equipo SEG"
    assert _fila(invitado.id).estado_actual == "Ausente"


def test_tecnico_entra_al_chat_del_equipo(make_usuario: MakeUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    with client.websocket_connect(
        "/ws", params={"access_token": _token(tecnico)}
    ) as ws:
        propio = ws.receive_json()
        assert propio["type"] == "status_changed"
        assert propio["usuario_id"] == tecnico.id


# --- GET /api/usuarios?incluir_inactivos=true ------------------------------------


def test_inactivos_solo_lista_tecnicos_y_jefes(make_usuario: MakeUsuario) -> None:
    """The Soporte filter wants Técnicos and Jefes on leave, not every account."""
    tecnico = make_usuario("Tecnico")
    de_baja = make_usuario("Tecnico", activo=False)
    rechazado = make_usuario("Invitado", activo=False)
    encargado = make_usuario("Encargado")
    r = client.get(
        "/api/usuarios", params={"incluir_inactivos": True}, headers=_auth(tecnico)
    )
    assert r.status_code == 200, r.text
    filas = r.json()
    ids = {f["id"] for f in filas}
    assert de_baja.id in ids
    assert rechazado.id not in ids
    assert encargado.id not in ids
    assert {f["role"] for f in filas} <= {"Tecnico", "Jefe"}


def test_quien_gestiona_usuarios_lista_todas_las_cuentas(
    make_usuario: MakeUsuario,
) -> None:
    jefe = make_usuario("Jefe")
    rechazado = make_usuario("Invitado", activo=False)
    encargado = make_usuario("Encargado")
    r = client.get(
        "/api/usuarios", params={"incluir_inactivos": True}, headers=_auth(jefe)
    )
    assert r.status_code == 200, r.text
    ids = {f["id"] for f in r.json()}
    assert {rechazado.id, encargado.id} <= ids

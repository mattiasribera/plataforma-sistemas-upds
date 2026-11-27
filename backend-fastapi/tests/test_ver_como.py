"""QA "Ver como" mode (migration 0066, header X-Ver-Como).

A developer sends `X-Ver-Como: <Role>` and the API answers exactly as that role:
no developer flag, no per-user exceptions, no CanViewDashboard layer, in the
Python guards and in the SQL predicates alike. While viewing-as every write is
rejected (API and a read-only transaction) and the real role is never persisted.
Nobody but an active developer can use it.

`/me` also gives a developer the default levels of every role (`permisos_roles`),
which the frontend's UI-only "Ver como" builds its sidebar from.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token

client = TestClient(app)
API = "/api/asignacion"
DOMAIN = "test-ver-como.local"
SOLO_LECTURA = "Modo QA: solo lectura."

MakeUsuario = Callable[..., Usuario]


def _h(u: Usuario, ver_como: str | None = None) -> dict[str, str]:
    token = crear_token(u.id, u.display_name, u.role, u.email, os.environ["JWT_SECRET"])
    h = {"Authorization": f"Bearer {token}"}
    if ver_como is not None:
        h["X-Ver-Como"] = ver_como
    return h


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    creados: list[int] = []

    def _make(
        role: str = "Tecnico",
        developer: bool = False,
        activo: bool = True,
        dashboard: bool = False,
    ) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            u = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prueba {role}",
                role=role,
                can_view_dashboard=dashboard,
                es_developer=developer,
                activo=activo,
                created_at=now,
                updated_at=now,
            )
            db.add(u)
            db.commit()
            db.refresh(u)
            db.expunge(u)
        creados.append(u.id)
        return u

    yield _make

    with SessionLocal() as db:
        for uid in creados:
            p = {"uid": uid}
            db.execute(text('delete from "Sugerencias" where "UsuarioId" = :uid'), p)
            db.execute(
                text('delete from "AuditoriaCambios" where "UsuarioId" = :uid'), p
            )
            db.execute(
                text("delete from horarios.permisos_usuario where usuario_id = :uid"), p
            )
            db.execute(text("delete from horarios.perfiles where usuario_id = :uid"), p)
            db.execute(text('delete from "Usuarios" where "Id" = :uid'), p)
        db.commit()


def _me(u: Usuario, ver_como: str | None = None) -> dict:
    r = client.get(f"{API}/me", headers=_h(u, ver_como))
    assert r.status_code == 200, r.text
    return r.json()


def _developer(make_usuario: MakeUsuario) -> Usuario:
    """A developer with an exception and the dashboard layer, perfil created."""
    dev = make_usuario(developer=True, dashboard=True)
    with SessionLocal() as db:
        db.execute(
            text(
                "insert into horarios.permisos_usuario (usuario_id, modulo, nivel)"
                " values (:u, 'usuarios', 'editar')"
            ),
            {"u": dev.id},
        )
        db.commit()
    _me(dev)
    return dev


def _rol_guardado(u: Usuario) -> str:
    with SessionLocal() as db:
        return db.execute(
            text("select rol from horarios.perfiles where usuario_id = :u"), {"u": u.id}
        ).scalar_one()


def test_viewing_as_decano_answers_exactly_as_a_plain_decano(make_usuario):
    dev = _developer(make_usuario)
    decano = _me(make_usuario(role="Decano"))
    me = _me(dev, "Decano")
    assert me["permisos"] == decano["permisos"]
    assert me["excepciones"] == []
    assert me["role"] == "Decano"
    assert me["rol"] == "decano"
    assert me["can_view_dashboard"] is False
    assert me["es_developer"] is True
    assert me["ver_como"] == "Decano"
    assert client.get("/api/auditoria", headers=_h(dev, "Decano")).status_code == 403
    # Without the header the developer is back to full access.
    assert client.get("/api/auditoria", headers=_h(dev)).status_code == 200
    assert _me(dev)["ver_como"] is None


def test_viewing_as_jefe_reads_what_a_jefe_reads(make_usuario):
    dev = _developer(make_usuario)
    jefe = make_usuario(role="Jefe")
    assert _me(dev, "Jefe")["permisos"] == _me(jefe)["permisos"]
    assert client.get("/api/auditoria", headers=_h(dev, "Jefe")).status_code == 200


def _predicados(dev: Usuario, rol: str | None) -> tuple[bool, bool, str]:
    with SessionLocal() as db:
        db.execute(
            text("select set_config('app.usuario_id', :u, true)"), {"u": str(dev.id)}
        )
        if rol is not None:
            db.execute(
                text("select set_config('app.rol_override', :r, true)"), {"r": rol}
            )
        fila = db.execute(
            text(
                "select horarios.fn_es_admin(), horarios.fn_puede_gestionar_auxiliares(),"
                " horarios.fn_rol_actual()"
            )
        ).one()
        return bool(fila[0]), bool(fila[1]), str(fila[2])


def test_sql_predicates_follow_the_simulated_role(make_usuario):
    dev = _developer(make_usuario)
    assert _predicados(dev, "admin") == (True, True, "admin")
    assert _predicados(dev, "auxiliar") == (False, False, "auxiliar")
    # A plain developer still gets everything; the override needs the flag.
    assert _predicados(dev, None) == (True, True, "tecnico")
    tecnico = make_usuario()
    _me(tecnico)
    assert _predicados(tecnico, "admin") == (False, False, "tecnico")
    # An unknown value is ignored by SQL.
    assert _predicados(dev, "superusuario")[2] == "tecnico"


def _sugerencias() -> int:
    with SessionLocal() as db:
        return db.execute(text('select count(*) from "Sugerencias"')).scalar_one()


@pytest.mark.parametrize("metodo", ["POST", "PATCH", "DELETE", "PUT"])
def test_every_write_is_rejected_while_viewing_as(make_usuario, metodo):
    dev = _developer(make_usuario)
    antes = _sugerencias()
    r = client.request(
        metodo,
        "/api/sugerencias",
        headers=_h(dev, "Jefe"),
        json={"titulo": "QA", "descripcion": "No debe guardarse"},
    )
    assert r.status_code == 403
    assert r.json()["detail"] == SOLO_LECTURA
    assert _sugerencias() == antes


def test_the_simulated_role_is_never_persisted(make_usuario):
    dev = _developer(make_usuario)
    for rol in ("Jefe", "Decano", "Auxiliar"):
        _me(dev, rol)
        client.get(f"{API}/permisos/modulos", headers=_h(dev, rol))
        assert _rol_guardado(dev) == "tecnico"
    with SessionLocal() as db:
        role = db.get(Usuario, dev.id)
        assert role is not None and role.role == "Tecnico"


def test_qa_requests_run_in_a_read_only_transaction(make_usuario):
    from app.core import ver_como

    dev = _developer(make_usuario)
    with ver_como.solo_lectura(), SessionLocal() as db:
        ro = db.execute(text("show transaction_read_only")).scalar_one()
    assert ro == "on"
    with SessionLocal() as db:
        assert db.execute(text("show transaction_read_only")).scalar_one() == "off"
    assert _me(dev, "Encargado")["rol"] == "encargado"


def test_a_non_developer_sending_the_header_gets_403(make_usuario):
    for u in (make_usuario(), make_usuario(role="Jefe", dashboard=True)):
        r = client.get(f"{API}/me", headers=_h(u, "Jefe"))
        assert r.status_code == 403
        assert "developer" in r.json()["detail"]
        assert client.get("/api/auditoria", headers=_h(u, "Jefe")).status_code == 403


def test_an_inactive_developer_is_rejected(make_usuario):
    dev = make_usuario(developer=True, activo=False)
    assert client.get(f"{API}/me", headers=_h(dev, "Jefe")).status_code in (401, 403)


def test_an_invitado_with_the_developer_flag_gets_nothing(make_usuario):
    """Demoting to Invitado revokes access (migration 0049); a flag left behind
    must not reopen it through QA mode, in Python or in SQL."""
    dev = make_usuario(role="Invitado", developer=True)
    for ruta in (f"{API}/me", "/api/auditoria", "/api/usuarios"):
        r = client.get(ruta, headers=_h(dev, "Jefe"))
        assert r.status_code == 403, (ruta, r.status_code)
    with SessionLocal() as db:
        db.execute(
            text(
                "insert into horarios.perfiles (usuario_id, nombre_completo, correo, rol)"
                " values (:u, 'Prueba', :c, 'invitado') on conflict do nothing"
            ),
            {"u": dev.id, "c": dev.email},
        )
        db.execute(
            text("select set_config('app.usuario_id', :u, true)"), {"u": str(dev.id)}
        )
        db.execute(text("select set_config('app.rol_override', 'admin', true)"))
        assert db.execute(text("select horarios.fn_ver_como()")).scalar() is None
        assert db.execute(text("select horarios.fn_es_admin()")).scalar() is False
        db.rollback()


def test_an_invitado_with_the_developer_flag_is_not_a_developer_in_me(make_usuario):
    """A revoked account (Invitado) with the flag left behind must not get the
    developer switch nor the "Ver como" role matrix in its own /me."""
    dev = make_usuario(role="Invitado", developer=True)
    r = client.get(f"{API}/me", headers=_h(dev))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["es_developer"] is False
    assert body["permisos_roles"] == {}
    assert body["permisos_base"] == {}
    assert body["ver_como"] is None


def test_an_unknown_role_is_a_422(make_usuario):
    dev = _developer(make_usuario)
    for valor in ("Invitado", "admin", "Root", ""):
        r = client.get(f"{API}/me", headers=_h(dev, valor))
        assert r.status_code == 422, valor


def test_developers_get_every_role_default_for_the_ui_view(make_usuario):
    dev = _developer(make_usuario)
    roles = _me(dev)["permisos_roles"]
    assert set(roles) == {"admin", "encargado", "tecnico", "auxiliar", "decano"}
    assert roles["decano"] == _me(make_usuario(role="Decano"))["permisos"]
    assert roles["tecnico"]["usuarios"] == "sin_acceso"
    assert _me(make_usuario())["permisos_roles"] == {}


def test_a_qa_request_reaches_the_endpoint_in_a_read_only_transaction(
    make_usuario, monkeypatch
):
    import app.routers.asignacion as rutas

    vistos: list[str] = []
    original = rutas.permisos_roles_de

    def _espia(db, user):
        vistos.append(db.execute(text("show transaction_read_only")).scalar_one())
        return original(db, user)

    monkeypatch.setattr(rutas, "permisos_roles_de", _espia)
    dev = _developer(make_usuario)
    vistos.clear()
    _me(dev, "Jefe")
    _me(dev)
    assert vistos == ["on", "off"]

"""Developer flag (migration 0064, Usuarios.EsDeveloper).

- a developer reaches every module at its `nivel_maximo`, through the same SQL
  resolver every guard uses, while their role stays what it is (shown as Técnico);
- `/asignacion/me` tells the frontend it is a developer and sends the levels their
  role alone would give (`permisos_base`), so the sidebar can show the plain view;
- the flag never opens anything to an Invitado or an inactive account;
- the per-user permissions panel shows the flag, so the access is never invisible.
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
DOMAIN = "test-modo-developer.local"
UID_JEFE = 8

MakeUsuario = Callable[..., Usuario]


def _auth(usuario_id: int, nombre: str, role: str, email: str) -> dict[str, str]:
    token = crear_token(usuario_id, nombre, role, email, os.environ["JWT_SECRET"])
    return {"Authorization": f"Bearer {token}"}


def _h(u: Usuario) -> dict[str, str]:
    return _auth(u.id, u.display_name, u.role, u.email)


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
            db.execute(
                text('delete from "AuditoriaCambios" where "UsuarioId" = :uid'), p
            )
            db.execute(
                text("delete from horarios.permisos_usuario where usuario_id = :uid"), p
            )
            db.execute(text("delete from horarios.perfiles where usuario_id = :uid"), p)
            db.execute(text('delete from "Usuarios" where "Id" = :uid'), p)
        db.commit()


def _maximos() -> dict[str, str]:
    with SessionLocal() as db:
        return dict(
            db.execute(text("select codigo, nivel_maximo from horarios.modulos"))
            .all()
        )


def _me(u: Usuario) -> dict:
    r = client.get(f"{API}/me", headers=_h(u))
    assert r.status_code == 200, r.text
    return r.json()


def test_developer_reaches_every_module_and_keeps_the_tecnico_role(make_usuario):
    dev = make_usuario(developer=True)
    me = _me(dev)
    assert me["role"] == "Tecnico"
    assert me["rol"] == "tecnico"
    assert me["es_developer"] is True
    assert me["permisos"] == _maximos()


def test_permisos_base_are_what_the_role_alone_gives(make_usuario):
    dev = make_usuario(developer=True)
    tecnico = make_usuario()
    with SessionLocal() as db:
        db.execute(
            text(
                "insert into horarios.permisos_usuario (usuario_id, modulo, nivel)"
                " values (:u, 'usuarios', 'editar')"
            ),
            {"u": dev.id},
        )
        db.commit()
    base = _me(dev)["permisos_base"]
    assert base == _me(tecnico)["permisos"]
    assert base["usuarios"] == "sin_acceso"


def test_permisos_base_leave_out_the_dashboard_layer(make_usuario):
    """Off, a developer's sidebar is a plain colleague's: no Dashboard even when
    their own account has CanViewDashboard."""
    dev = make_usuario(developer=True, dashboard=True)
    base = _me(dev)["permisos_base"]
    assert base == _me(make_usuario())["permisos"]
    assert base["soporte_gestion"] == "sin_acceso"


def test_a_plain_user_gets_no_developer_data(make_usuario):
    me = _me(make_usuario())
    assert me["es_developer"] is False
    assert me["permisos_base"] == {}
    assert me["permisos"]["usuarios"] == "sin_acceso"


def test_soporte_guards_honour_the_flag(make_usuario):
    assert client.get("/api/auditoria", headers=_h(make_usuario())).status_code == 403
    assert (
        client.get(
            "/api/auditoria", headers=_h(make_usuario(developer=True))
        ).status_code
        == 200
    )


def test_asignacion_sql_guards_honour_the_flag(make_usuario):
    dev = make_usuario(developer=True)
    _me(dev)  # creates the perfil
    with SessionLocal() as db:
        # Same session context get_asignacion_db sets: the Usuarios id
        db.execute(
            text("select set_config('app.usuario_id', :u, true)"), {"u": str(dev.id)}
        )
        assert (
            db.execute(text("select horarios.fn_puede_gestionar_auxiliares()")).scalar()
            is True
        )
        assert db.execute(text("select horarios.fn_es_admin()")).scalar() is True


def test_the_flag_opens_nothing_to_an_invitado_or_an_inactive_account(make_usuario):
    for u in (
        make_usuario(role="Invitado", developer=True),
        make_usuario(developer=True, activo=False),
    ):
        with SessionLocal() as db:
            rol = "invitado" if u.role == "Invitado" else None
            niveles = (
                db.execute(
                    text(
                        "select distinct horarios.fn_nivel_de(:r, :u, codigo) from horarios.modulos"
                    ),
                    {"r": rol, "u": u.id},
                )
                .scalars()
                .all()
            )
        assert niveles == ["sin_acceso"]
        assert client.get("/api/auditoria", headers=_h(u)).status_code in (401, 403)


def test_the_permissions_panel_shows_the_flag(make_usuario):
    dev = make_usuario(developer=True)
    with SessionLocal() as db:
        jefe = db.get(Usuario, UID_JEFE)
        assert jefe is not None
        h = _auth(jefe.id, jefe.display_name, jefe.role, jefe.email)
    r = client.get(f"{API}/permisos/usuarios/{dev.id}", headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["es_developer"] is True
    assert r.json()["role"] == "Tecnico"
    otro = client.get(f"{API}/permisos/usuarios/{make_usuario().id}", headers=h).json()
    assert otro["es_developer"] is False


# --- Audit trail: developer actions are marked and always visible --------------


def _auditar(u: Usuario, detalle: str) -> None:
    from app.services import auditoria

    with SessionLocal() as db:
        auditoria.registrar(db, u, "editar", "PruebaDeveloper", None, detalle)
        db.commit()


def _jefe() -> dict[str, str]:
    with SessionLocal() as db:
        jefe = db.get(Usuario, UID_JEFE)
        assert jefe is not None
        return _auth(jefe.id, jefe.display_name, jefe.role, jefe.email)


def _detalles(headers: dict[str, str], **params: object) -> dict[str, bool]:
    r = client.get(
        "/api/auditoria",
        headers=headers,
        params={"entidad": "PruebaDeveloper", "limite": 1000, **params},
    )
    assert r.status_code == 200, r.text
    return {f["detalle"]: f["es_developer"] for f in r.json()}


def test_developer_actions_are_marked_and_always_visible(make_usuario):
    dev = make_usuario(developer=True)
    tecnico = make_usuario()
    _auditar(dev, f"dev-{dev.id}")
    _auditar(tecnico, f"tec-{tecnico.id}")
    with SessionLocal() as db:
        marcas = dict(
            db.execute(
                text(
                    'select "UsuarioId", "EsDeveloper" from "AuditoriaCambios"'
                    ' where "UsuarioId" in (:a, :b)'
                ),
                {"a": dev.id, "b": tecnico.id},
            )
            .all()
        )
    assert marcas == {dev.id: True, tecnico.id: False}
    vistas = _detalles(_jefe())
    assert vistas[f"tec-{tecnico.id}"] is False
    assert vistas[f"dev-{dev.id}"] is True
    assert _detalles(_h(dev)) == vistas


def test_incluir_developer_is_no_longer_a_parameter(make_usuario):
    dev = make_usuario(developer=True)
    _auditar(dev, f"dev-{dev.id}")
    # Ignored like any unknown query parameter: no 403, nothing filtered.
    assert _detalles(_jefe(), incluir_developer=True)[f"dev-{dev.id}"] is True
    assert _detalles(_jefe(), incluir_developer=False)[f"dev-{dev.id}"] is True


# --- A developer passes every Jefe-only role check (S7) --------------------------

QA = {"X-Ver-Como": "Tecnico"}


def _excepciones(uid: int) -> dict[str, str]:
    with SessionLocal() as db:
        return dict(
            db.execute(
                text(
                    "select modulo, nivel from horarios.permisos_usuario"
                    " where usuario_id = :u"
                ),
                {"u": uid},
            )
            .all()
        )


def _put_permisos(actor: Usuario, target: Usuario, **extra: str) -> int:
    r = client.put(
        f"{API}/permisos/usuarios/{target.id}",
        json={"permisos": {"guias": "editar"}},
        headers={**_h(actor), **extra},
    )
    return r.status_code


def test_actua_como_jefe_rule():
    from app.core import ver_como
    from app.core.security import actua_como_jefe

    def u(role: str, developer: bool = False, activo: bool = True) -> Usuario:
        return Usuario(role=role, es_developer=developer, activo=activo)

    assert actua_como_jefe(u("Jefe"))
    assert actua_como_jefe(u("Tecnico", developer=True))
    assert actua_como_jefe(u("Decano", developer=True))
    assert not actua_como_jefe(u("Tecnico"))
    assert not actua_como_jefe(u("Encargado"))
    assert not actua_como_jefe(u("Invitado", developer=True))
    assert not actua_como_jefe(u("Tecnico", developer=True, activo=False))
    # QA mode simulates the chosen role exactly, with no developer bypass
    qa = u("Tecnico", developer=True)
    ver_como.aplicar(qa, "Tecnico", "GET")
    assert not actua_como_jefe(qa)
    qa_jefe = u("Tecnico", developer=True)
    ver_como.aplicar(qa_jefe, "Jefe", "GET")
    assert actua_como_jefe(qa_jefe)


def test_a_developer_saves_per_user_permissions(make_usuario):
    dev = make_usuario(developer=True)
    target = make_usuario("Auxiliar")
    assert _put_permisos(make_usuario(), target) == 403
    assert _excepciones(target.id) == {}
    assert _put_permisos(dev, target) == 200
    assert _excepciones(target.id) == {"guias": "editar"}


def test_permissions_still_jefe_only_for_qa_and_invitado(make_usuario):
    dev = make_usuario(developer=True)
    invitado = make_usuario("Invitado", developer=True)
    target = make_usuario("Auxiliar")
    assert _put_permisos(dev, target, **QA) == 403
    assert _put_permisos(invitado, target) == 403
    assert _excepciones(target.id) == {}


def test_a_developer_keeps_the_jefe_self_protection(make_usuario):
    dev = make_usuario(developer=True)
    r = client.put(
        f"{API}/permisos/usuarios/{dev.id}",
        json={"permisos": {"usuarios": "ver"}},
        headers=_h(dev),
    )
    assert r.status_code == 422, r.text
    assert _excepciones(dev.id) == {}


def _put(actor: Usuario, target: Usuario, permisos: dict[str, str | None]) -> int:
    r = client.put(
        f"{API}/permisos/usuarios/{target.id}",
        json={"permisos": permisos},
        headers=_h(actor),
    )
    return r.status_code


def test_a_developer_cannot_lower_a_jefe_usuarios_access(make_usuario):
    """Overrides do not reach a developer (0064), so a Jefe could never undo it:
    only a real Jefe may lower another Jefe's usuarios level."""
    dev = make_usuario(developer=True)
    jefe = make_usuario("Jefe")
    for nivel in ("ver", "sin_acceso"):
        assert _put(dev, jefe, {"usuarios": nivel}) == 403
    assert _excepciones(jefe.id) == {}
    # Everything else on a Jefe stays open to a developer
    assert _put(dev, jefe, {"guias": "ver"}) == 200
    assert _put(dev, jefe, {"usuarios": "editar"}) == 200
    assert _put(dev, jefe, {"usuarios": None}) == 200
    assert _excepciones(jefe.id) == {"guias": "ver"}


def test_a_jefe_can_still_lower_another_jefe_usuarios_access(make_usuario):
    jefe, otro = make_usuario("Jefe"), make_usuario("Jefe")
    assert _put(jefe, otro, {"usuarios": "ver"}) == 200
    assert _excepciones(otro.id) == {"usuarios": "ver"}


def test_a_developer_gets_the_jefe_scope_on_the_users_screen(make_usuario):
    dev = make_usuario(developer=True)
    assert client.get(f"{API}/usuarios", headers=_h(make_usuario())).status_code == 403
    r = client.get(f"{API}/usuarios", headers=_h(dev))
    assert r.status_code == 200, r.text
    jefe = client.get(f"{API}/usuarios", headers=_jefe())
    assert {f["usuario_id"] for f in r.json()} == {f["usuario_id"] for f in jefe.json()}
    assert client.get(f"{API}/usuarios", headers={**_h(dev), **QA}).status_code == 403
    invitado = make_usuario("Invitado", developer=True)
    assert client.get(f"{API}/usuarios", headers=_h(invitado)).status_code == 403


def test_a_developer_reads_the_weekly_report(make_usuario):
    url = f"{API}/reportes/semanal"
    assert client.get(url, headers=_h(make_usuario())).status_code == 403
    assert client.get(url, headers=_h(make_usuario(developer=True))).status_code == 200
    assert client.get(url, headers=_jefe()).status_code == 200
    dev = make_usuario(developer=True)
    assert client.get(url, headers={**_h(dev), **QA}).status_code == 403
    invitado = make_usuario("Invitado", developer=True)
    assert client.get(url, headers=_h(invitado)).status_code == 403


@pytest.fixture
def entorno_actas():
    from tests.actas_util import EntornoActas

    e = EntornoActas()
    yield e
    e.limpiar()


def _como_developer(u: Usuario) -> Usuario:
    with SessionLocal() as db:
        db.execute(
            text('update "Usuarios" set "EsDeveloper" = true where "Id" = :u'),
            {"u": u.id},
        )
        db.commit()
    u.es_developer = True
    return u


def test_a_developer_annuls_an_acta(entorno_actas):
    from tests.actas_util import URL, activo
    from tests.activos_util import valor

    jefe = entorno_actas.usuario("Jefe")
    tecnico = entorno_actas.usuario("Tecnico")
    dev = _como_developer(entorno_actas.usuario("Tecnico"))
    invitado = _como_developer(entorno_actas.usuario("Invitado"))
    origen = entorno_actas.area("Deposito")
    destino = entorno_actas.area("Contabilidad")
    pc = activo(origen, "DEV1")
    r = client.post(
        URL,
        json={
            "area_id": destino,
            "receptor_nombre": "Ana",
            "items": [{"activo_id": pc}],
        },
        headers=_h(jefe),
    )
    assert r.status_code == 201, r.text
    acta_id = r.json()["id"]
    assert client.post(f"{URL}/{acta_id}/emitir", headers=_h(jefe)).status_code == 200

    def anular(u: Usuario, **extra: str) -> int:
        return client.post(
            f"{URL}/{acta_id}/anular",
            json={"motivo": "Prueba developer"},
            headers={**_h(u), **extra},
        ).status_code

    assert anular(tecnico) == 403
    assert anular(dev, **QA) == 403
    assert anular(invitado) == 403
    estado = "select estado from horarios.actas where id = :a"
    assert valor(estado, {"a": acta_id}) == "emitida"
    assert anular(dev) == 200
    assert valor(estado, {"a": acta_id}) == "anulada"
    assert (
        valor("select area_id from horarios.activos where id = :i", {"i": pc}) == origen
    )


def _usuario_db(uid: int) -> tuple[str, bool]:
    with SessionLocal() as db:
        row = db.execute(
            text('select "Role", "Activo" from "Usuarios" where "Id" = :u'), {"u": uid}
        ).one()
    return row[0], row[1]


_PERFILES: dict[int, str] = {}


def _patch_perfil(actor: Usuario, target: Usuario, body: dict) -> int:
    # The target's own token stops working once its role changes: read its perfil once
    perfil = _PERFILES.get(target.id) or _PERFILES.setdefault(target.id, _me(target)["perfil_id"])
    return client.patch(f"{API}/usuarios/{perfil}", headers=_h(actor), json=body).status_code


def test_a_developer_cannot_demote_or_deactivate_a_jefe(make_usuario):
    """Only a real Jefe may take a Jefe's role away or deactivate them, through
    either users endpoint; the Jefe row offers neither action to a developer."""
    dev = make_usuario(developer=True)
    jefe = make_usuario("Jefe")
    assert _patch_perfil(dev, jefe, {"rol": "invitado"}) == 403
    assert _patch_perfil(dev, jefe, {"rol": "tecnico"}) == 403
    assert _patch_perfil(dev, jefe, {"activo": False}) == 403
    r = client.patch(f"/api/usuarios/{jefe.id}/rol", headers=_h(dev), json={"role": "Tecnico"})
    assert r.status_code == 403, r.text
    assert "Solo un Jefe puede degradar, desactivar o cambiar la contraseña de otro Jefe." in r.text
    assert client.patch(
        f"/api/usuarios/{jefe.id}/activo", headers=_h(dev), json={"activo": False}
    ).status_code == 403
    assert _usuario_db(jefe.id) == ("Jefe", True)
    filas = client.get(f"{API}/usuarios", headers=_h(dev)).json()
    fila = next(f for f in filas if f["usuario_id"] == jefe.id)
    assert fila["puede_desactivar"] is False
    assert "tecnico" not in fila["roles_permitidos"]
    assert "invitado" not in fila["roles_permitidos"]
    # A developer still manages every other role
    tecnico = make_usuario()
    assert _patch_perfil(dev, tecnico, {"rol": "auxiliar"}) == 200
    assert _patch_perfil(dev, tecnico, {"activo": False}) == 200


def test_a_jefe_can_still_demote_and_deactivate_another_jefe(make_usuario):
    jefe, otro, tercero = make_usuario("Jefe"), make_usuario("Jefe"), make_usuario("Jefe")
    assert _patch_perfil(jefe, otro, {"rol": "tecnico"}) == 200
    assert _usuario_db(otro.id)[0] == "Tecnico"
    assert client.patch(
        f"/api/usuarios/{tercero.id}/activo", headers=_h(jefe), json={"activo": False}
    ).status_code == 200
    assert _usuario_db(tercero.id) == ("Jefe", False)


def test_a_developer_cannot_reset_a_jefe_password(make_usuario):
    """Resetting a Jefe's password would hand over their account: a Jefe's call."""
    dev = make_usuario(developer=True)
    jefe = make_usuario("Jefe")
    perfil = _PERFILES.get(jefe.id) or _PERFILES.setdefault(jefe.id, _me(jefe)["perfil_id"])
    with SessionLocal() as db:
        hash_antes = db.execute(
            text('select "PasswordHash" from "Usuarios" where "Id" = :u'), {"u": jefe.id}
        ).scalar()
    nueva = {"password": "otra-clave-123"}
    assert client.post(f"{API}/usuarios/{perfil}/password", headers=_h(dev), json=nueva).status_code == 403
    assert client.post(
        f"/api/usuarios/{jefe.id}/reset-password", headers=_h(dev), json=nueva
    ).status_code == 403
    with SessionLocal() as db:
        assert db.execute(
            text('select "PasswordHash" from "Usuarios" where "Id" = :u'), {"u": jefe.id}
        ).scalar() == hash_antes
    fila = next(f for f in client.get(f"{API}/usuarios", headers=_h(dev)).json() if f["usuario_id"] == jefe.id)
    assert fila["puede_cambiar_password"] is False
    # Other roles' passwords stay open to a developer; a Jefe still resets another Jefe's
    tecnico = make_usuario()
    fila = next(f for f in client.get(f"{API}/usuarios", headers=_h(dev)).json() if f["usuario_id"] == tecnico.id)
    assert fila["puede_cambiar_password"] is True
    assert client.post(
        f"/api/usuarios/{tecnico.id}/reset-password", headers=_h(dev), json=nueva
    ).status_code == 204
    otro = make_usuario("Jefe")
    assert client.post(
        f"/api/usuarios/{jefe.id}/reset-password", headers=_h(otro), json=nueva
    ).status_code == 204


def test_only_a_jefe_gives_the_jefe_role(make_usuario):
    """Creating a Jefe or promoting someone to Jefe is a Jefe's call: otherwise a
    developer could make a Jefe of their own and act on any Jefe through it."""
    dev = make_usuario(developer=True)
    tecnico = make_usuario()
    nueva = {"display_name": "Jefe Nuevo", "password": "clave-segura-123", "activo": True}
    r = client.post(
        "/api/usuarios", headers=_h(dev),
        json={**nueva, "email": f"nuevo-jefe@{DOMAIN}", "role": "Jefe"},
    )
    assert r.status_code == 403, r.text
    assert "Solo un Jefe puede dar el rol Jefe." in r.text
    r = client.post(
        f"{API}/usuarios", headers=_h(dev),
        json={"nombre_completo": "Jefe Nuevo", "correo": f"nuevo-jefe2@{DOMAIN}",
              "password": "clave-segura-123", "rol": "admin"},
    )
    assert r.status_code == 403, r.text
    with SessionLocal() as db:
        assert db.execute(
            text('select count(*) from "Usuarios" where "Email" like :e'),
            {"e": f"nuevo-jefe%@{DOMAIN}"},
        ).scalar() == 0
    assert client.patch(
        f"/api/usuarios/{tecnico.id}/rol", headers=_h(dev), json={"role": "Jefe"}
    ).status_code == 403
    assert _patch_perfil(dev, tecnico, {"rol": "admin"}) == 403
    assert _usuario_db(tecnico.id)[0] == "Tecnico"
    alcance = client.get(f"{API}/usuarios/alcance", headers=_h(dev)).json()
    assert "admin" not in alcance["roles_creables"]
    fila = next(f for f in client.get(f"{API}/usuarios", headers=_h(dev)).json() if f["usuario_id"] == tecnico.id)
    assert "admin" not in fila["roles_permitidos"]
    # Every other role stays open to a developer
    assert "encargado" in fila["roles_permitidos"]
    assert "tecnico" in alcance["roles_creables"]
    assert _patch_perfil(dev, tecnico, {"rol": "encargado"}) == 200


def test_a_jefe_still_gives_the_jefe_role(make_usuario):
    jefe, tecnico = make_usuario("Jefe"), make_usuario()
    assert client.patch(
        f"/api/usuarios/{tecnico.id}/rol", headers=_h(jefe), json={"role": "Jefe"}
    ).status_code == 200
    assert _usuario_db(tecnico.id)[0] == "Jefe"
    alcance = client.get(f"{API}/usuarios/alcance", headers=_h(jefe)).json()
    assert "admin" in alcance["roles_creables"]

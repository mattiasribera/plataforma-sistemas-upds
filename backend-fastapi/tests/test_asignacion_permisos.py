"""Per-screen permissions (migration 0042, app/services/permisos.py).

- role defaults reproduce today's access (fn_puede_* predicates and the
  Angular guards), CanViewDashboard adds soporte_gestion/auditoria/sugerencias;
- `/asignacion/me` returns the effective map;
- a per-user override replaces the default: `ver` keeps reads and blocks
  writes, `sin_acceso` blocks reads too;
- only `usuarios` editar (the Jefe) edits overrides, and every change lands in
  the Soporte audit trail.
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
DOMAIN = "test-asignacion-permisos.local"

MakeUsuario = Callable[..., Usuario]


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    created: list[int] = []

    def _make(role: str, dashboard: bool = False) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Prueba {role}",
                role=role,
                can_view_dashboard=dashboard,
                activo=True,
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
        for uid in created:
            params = {"uid": uid}
            db.execute(
                text('delete from "AuditoriaCambios" where "UsuarioId" = :uid'), params
            )
            db.execute(
                text(
                    "delete from horarios.guias where autor_id in"
                    " (select id from horarios.perfiles where usuario_id = :uid)"
                ),
                params,
            )
            db.execute(
                text("delete from horarios.perfiles where usuario_id = :uid"), params
            )
            db.execute(text('delete from "Usuarios" where "Id" = :uid'), params)
        db.commit()


def _override(usuario: Usuario, modulo: str, nivel: str) -> None:
    with SessionLocal() as db:
        db.execute(
            text(
                "insert into horarios.permisos_usuario (usuario_id, modulo, nivel)"
                " values (:u, :m, :n)"
                " on conflict (usuario_id, modulo) do update set nivel = excluded.nivel"
            ),
            {"u": usuario.id, "m": modulo, "n": nivel},
        )
        db.commit()


def _me(usuario: Usuario) -> dict[str, str]:
    r = client.get(f"{API}/me", headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return r.json()["permisos"]


# --- P1: model, resolver and /me ------------------------------------------------

# Role -> modules with the expected level; everything else must be sin_acceso.
ESPERADO: dict[str, dict[str, str]] = {
    "Jefe": {
        "horario_academico": "editar",
        "mi_turno": "editar",
        "cierre_turno": "editar",
        "atenciones_labs": "editar",
        "objetos_perdidos": "editar",
        "guias": "editar",
        "tablero": "ver",
        "laboratorios": "editar",
        "software": "editar",
        "equipo": "editar",
        "desempeno": "ver",
        "catalogos": "editar",
        "soporte_atenciones": "editar",
        "soporte_gestion": "editar",
        "auditoria": "ver",
        "sugerencias": "editar",
        "usuarios": "editar",
        "vencimientos": "editar",
        "inventario": "editar",
        "actas": "editar",
    },
    "Encargado": {
        "horario_academico": "editar",
        "mi_turno": "editar",
        "cierre_turno": "editar",
        "atenciones_labs": "editar",
        "objetos_perdidos": "editar",
        "guias": "editar",
        "tablero": "ver",
        "laboratorios": "editar",
        "software": "editar",
        "equipo": "editar",
        "desempeno": "ver",
        "catalogos": "ver",
        "sugerencias": "ver",
    },
    "Auxiliar": {
        "horario_academico": "ver",
        "mi_turno": "editar",
        "cierre_turno": "editar",
        "atenciones_labs": "editar",
        "objetos_perdidos": "editar",
        "guias": "ver",
        "tablero": "ver",
        "laboratorios": "ver",
        "software": "ver",
        "sugerencias": "ver",
    },
    "Tecnico": {
        "horario_academico": "ver",
        "mi_turno": "editar",
        "cierre_turno": "editar",
        "atenciones_labs": "editar",
        "objetos_perdidos": "editar",
        "guias": "ver",
        "tablero": "ver",
        "laboratorios": "ver",
        "software": "ver",
        "soporte_atenciones": "editar",
        "sugerencias": "ver",
        "inventario": "editar",
        "actas": "editar",
    },
    "Decano": {
        "horario_academico": "editar",
        "mi_turno": "ver",
        "guias": "ver",
        "tablero": "ver",
        "laboratorios": "ver",
        "software": "ver",
        "catalogos": "ver",
        "soporte_atenciones": "editar",
        "sugerencias": "ver",
    },
}


@pytest.mark.parametrize("role", sorted(ESPERADO))
def test_me_returns_role_defaults(role: str, make_usuario: MakeUsuario) -> None:
    permisos = _me(make_usuario(role))
    assert len(permisos) == 20
    assert "novedades" not in permisos  # module removed by 0060_quitar_novedades
    esperado = {m: ESPERADO[role].get(m, "sin_acceso") for m in permisos}
    assert permisos == esperado


def test_dashboard_flag_adds_gestion_auditoria_sugerencias(
    make_usuario: MakeUsuario,
) -> None:
    permisos = _me(make_usuario("Tecnico", dashboard=True))
    assert permisos["soporte_gestion"] == "editar"
    assert permisos["auditoria"] == "ver"
    assert permisos["sugerencias"] == "editar"
    assert permisos["usuarios"] == "sin_acceso"


def test_override_replaces_default_and_respects_cap(make_usuario: MakeUsuario) -> None:
    auxiliar = make_usuario("Auxiliar")
    _override(auxiliar, "guias", "editar")
    _override(auxiliar, "objetos_perdidos", "sin_acceso")
    _override(auxiliar, "tablero", "editar")  # read-only module: capped at ver
    permisos = _me(auxiliar)
    assert permisos["guias"] == "editar"
    assert permisos["objetos_perdidos"] == "sin_acceso"
    assert permisos["tablero"] == "ver"


@pytest.mark.parametrize(
    ("role", "helper", "expected"),
    [
        ("Jefe", "fn_es_admin()", True),
        ("Encargado", "fn_es_admin()", False),
        ("Decano", "fn_puede_editar()", True),
        ("Auxiliar", "fn_puede_editar()", False),
        ("Encargado", "fn_puede_gestionar_auxiliares()", True),
        ("Tecnico", "fn_puede_gestionar_auxiliares()", False),
        ("Tecnico", "fn_puede_operar()", True),
        ("Decano", "fn_puede_operar()", False),
    ],
)
def test_sql_predicates_keep_role_behaviour(
    role: str, helper: str, expected: bool, make_usuario: MakeUsuario
) -> None:
    usuario = make_usuario(role)
    _me(usuario)  # creates the perfil
    with SessionLocal() as db:
        db.execute(
            text("select set_config('app.usuario_id', :u, true)"),
            {"u": str(usuario.id)},
        )
        assert db.execute(text(f"select horarios.{helper}")).scalar() is expected


def test_sql_predicate_follows_override(make_usuario: MakeUsuario) -> None:
    encargado = make_usuario("Encargado")
    _me(encargado)
    _override(encargado, "equipo", "ver")
    with SessionLocal() as db:
        db.execute(
            text("select set_config('app.usuario_id', :u, true)"),
            {"u": str(encargado.id)},
        )
        sql = text("select horarios.fn_puede_gestionar_auxiliares()")
        assert db.execute(sql).scalar() is False


# --- P1: matrix endpoints for the Usuarios screen -------------------------------


def test_matrix_lists_modules_and_role_defaults(make_usuario: MakeUsuario) -> None:
    r = client.get(f"{API}/permisos/modulos", headers=_auth(make_usuario("Jefe")))
    assert r.status_code == 200, r.text
    body = r.json()
    caps = {m["codigo"]: m["nivel_maximo"] for m in body["modulos"]}
    assert caps["tablero"] == caps["desempeno"] == caps["auditoria"] == "ver"
    assert body["roles"]["decano"]["catalogos"] == "ver"
    assert body["roles"]["dashboard"]["soporte_gestion"] == "editar"


def test_put_override_requires_usuarios_editar(make_usuario: MakeUsuario) -> None:
    target = make_usuario("Auxiliar")
    body = {"permisos": {"guias": "editar"}}
    for role in ("Encargado", "Tecnico"):
        r = client.put(
            f"{API}/permisos/usuarios/{target.id}",
            json=body,
            headers=_auth(make_usuario(role)),
        )
        assert r.status_code == 403, (role, r.text)
    dashboard = make_usuario("Tecnico", dashboard=True)
    r = client.put(
        f"{API}/permisos/usuarios/{target.id}", json=body, headers=_auth(dashboard)
    )
    assert r.status_code == 403


def test_put_override_is_applied_and_audited(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Auxiliar")
    url = f"{API}/permisos/usuarios/{target.id}"
    r = client.put(
        url,
        json={"permisos": {"guias": "editar", "objetos_perdidos": "ver"}},
        headers=_auth(jefe),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["defecto"]["guias"] == "ver"
    assert body["excepciones"]["guias"]["nivel"] == "editar"
    assert body["excepciones"]["guias"]["updated_by"] == jefe.id
    assert body["efectivo"]["guias"] == "editar"
    assert body["efectivo"]["objetos_perdidos"] == "ver"
    assert _me(target)["guias"] == "editar"

    r = client.put(url, json={"permisos": {"guias": None}}, headers=_auth(jefe))
    assert r.status_code == 200, r.text
    assert "guias" not in r.json()["excepciones"]
    assert r.json()["efectivo"]["guias"] == "ver"

    with SessionLocal() as db:
        detalles = (
            db.execute(
                text(
                    'select "Detalle" from "AuditoriaCambios"'
                    ' where "UsuarioId" = :j and "Entidad" = \'permisos\''
                    ' and "EntidadId" = :t order by "Id"'
                ),
                {"j": jefe.id, "t": target.id},
            )
            .scalars()
            .all()
        )
    assert len(detalles) == 2
    assert "guias: por rol -> editar" in detalles[0]
    assert "guias: editar -> por rol" in detalles[1]


def test_put_override_validates_input(make_usuario: MakeUsuario) -> None:
    jefe = make_usuario("Jefe")
    target = make_usuario("Auxiliar")
    url = f"{API}/permisos/usuarios/{target.id}"
    h = _auth(jefe)
    assert (
        client.put(url, json={"permisos": {"nope": "ver"}}, headers=h).status_code
        == 422
    )
    r = client.put(url, json={"permisos": {"tablero": "editar"}}, headers=h)
    assert r.status_code == 422
    r = client.put(url, json={"permisos": {"guias": "admin"}}, headers=h)
    assert r.status_code == 422
    r = client.put(
        f"{API}/permisos/usuarios/{jefe.id}",
        json={"permisos": {"usuarios": "ver"}},
        headers=h,
    )
    assert r.status_code == 422
    r = client.put(
        f"{API}/permisos/usuarios/999999999", json={"permisos": {}}, headers=h
    )
    assert r.status_code == 404


# --- P2: enforcement on the API ---------------------------------------------------


_GUIA = {
    "titulo": "Guía de prueba permisos",
    "problema": "Prueba",
    "pasos": ["Paso 1"],
    "categoria": "docente",
}


def _guia(headers: dict[str, str]) -> int:
    r = client.post(
        f"{API}/guias",
        json={**_GUIA, "titulo": f"Guía permisos {uuid4().hex[:6]}"},
        headers=headers,
    )
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_role_defaults_keep_current_access(make_usuario: MakeUsuario) -> None:
    jefe, encargado = make_usuario("Jefe"), make_usuario("Encargado")
    auxiliar, tecnico = make_usuario("Auxiliar"), make_usuario("Tecnico")
    dashboard = make_usuario("Tecnico", dashboard=True)
    # guides: Jefe/Encargado write, everybody reads
    _guia(_auth(jefe))
    _guia(_auth(encargado))
    for u in (auxiliar, tecnico):
        r = client.post(f"{API}/guias", json=_GUIA, headers=_auth(u))
        assert r.status_code == 403, u.role
        assert client.get(f"{API}/guias", headers=_auth(u)).status_code == 200
    # Soporte audit: Jefe or dashboard users only
    assert client.get("/api/auditoria", headers=_auth(jefe)).status_code == 200
    assert client.get("/api/auditoria", headers=_auth(dashboard)).status_code == 200
    for u in (encargado, auxiliar, tecnico):
        assert client.get("/api/auditoria", headers=_auth(u)).status_code == 403
    # Soporte report: Jefe or dashboard users only
    r = client.get("/api/atenciones/reporte", headers=_auth(dashboard))
    assert r.status_code == 200, r.text
    assert (
        client.get("/api/atenciones/reporte", headers=_auth(tecnico)).status_code == 403
    )
    # tablero and mi turno: every role reads
    for u in (jefe, encargado, auxiliar, tecnico):
        assert client.get(f"{API}/timeline", headers=_auth(u)).status_code == 200
    # Soporte users: only the Jefe manages them (not the dashboard flag)
    body = {"especialidad": "Redes"}
    url = f"/api/usuarios/{tecnico.id}/especialidad"
    assert client.patch(url, json=body, headers=_auth(jefe)).status_code == 204
    assert client.patch(url, json=body, headers=_auth(dashboard)).status_code == 403


def test_override_ver_blocks_writes_but_allows_reads(make_usuario: MakeUsuario) -> None:
    encargado = make_usuario("Encargado")
    _override(encargado, "guias", "ver")
    h = _auth(encargado)
    r = client.post(f"{API}/guias", json=_GUIA, headers=h)
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "42501"
    assert client.get(f"{API}/guias", headers=h).status_code == 200

    dashboard = make_usuario("Tecnico", dashboard=True)
    _override(dashboard, "sugerencias", "ver")
    r = client.patch(
        "/api/sugerencias/999999999",
        json={"estado": "revisada"},
        headers=_auth(dashboard),
    )
    assert r.status_code == 403
    assert client.get("/api/sugerencias", headers=_auth(dashboard)).status_code == 200


def test_override_editar_grants_write(make_usuario: MakeUsuario) -> None:
    auxiliar = make_usuario("Auxiliar")
    _override(auxiliar, "guias", "editar")
    _guia(_auth(auxiliar))


def test_override_sin_acceso_blocks_reads(make_usuario: MakeUsuario) -> None:
    auxiliar = make_usuario("Auxiliar")
    _override(auxiliar, "guias", "sin_acceso")
    _override(auxiliar, "tablero", "sin_acceso")
    h = _auth(auxiliar)
    assert client.get(f"{API}/guias", headers=h).status_code == 403
    assert client.get(f"{API}/timeline", headers=h).status_code == 403

    jefe = make_usuario("Jefe")
    _override(jefe, "auditoria", "sin_acceso")
    assert client.get("/api/auditoria", headers=_auth(jefe)).status_code == 403
    r = client.get("/api/atenciones", headers=_auth(make_usuario("Encargado")))
    assert r.status_code == 403  # Soporte atenciones are not an Encargado screen


def test_me_lists_modules_granted_by_an_exception(make_usuario: MakeUsuario) -> None:
    tecnico = make_usuario("Tecnico")
    _override(tecnico, "equipo", "editar")
    _override(tecnico, "guias", "sin_acceso")  # removes access: not an entry to show
    r = client.get(f"{API}/me", headers=_auth(tecnico))
    assert r.status_code == 200, r.text
    assert r.json()["excepciones"] == ["equipo"]


def test_novedades_endpoints_are_gone(make_usuario: MakeUsuario) -> None:
    h = _auth(make_usuario("Jefe"))
    assert client.get(f"{API}/novedades", headers=h).status_code == 404
    assert client.get(f"{API}/novedades/1/foto", headers=h).status_code == 404

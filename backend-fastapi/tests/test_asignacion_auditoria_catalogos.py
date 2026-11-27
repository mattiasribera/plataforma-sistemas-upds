"""T4 (mejoras-operacion): audit trail of catalog edits in schema `horarios`.

A generic trigger (migration 0041) writes one `horarios.auditoria_catalogos` row
per insert/update/delete on the catalog tables, with the acting perfil taken
from `fn_usuario_actual()` (null = sistema, e.g. a SQL script). Updates keep only
the changed keys; bookkeeping columns (actualizado_en...) and the PC state
columns (already in pc_estado_historial) are ignored.
Read API: GET /api/asignacion/auditoria-catalogos, Jefe or dashboard only.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token

client = TestClient(app)
API = "/api/asignacion"
AUDIT = f"{API}/auditoria-catalogos"
DOMAIN = "test-asignacion-audit.local"
PREFIX = "ZZAUDIT-"


@pytest.fixture
def make_usuario() -> Iterator[Callable[..., Usuario]]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Auditor {role}",
                role=role,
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
        db.execute(
            text(
                "delete from horarios.ambiente_pcs where ambiente_id in "
                "(select id from horarios.ambientes where codigo like :p)"
            ),
            {"p": f"{PREFIX}%"},
        )
        db.execute(
            text("delete from horarios.ambientes where codigo like :p"),
            {"p": f"{PREFIX}%"},
        )
        db.execute(
            text("delete from horarios.materias where nombre like :p"),
            {"p": f"{PREFIX}%"},
        )
        # The trail of the rows this module created (cleanup included)
        db.execute(
            text(
                "delete from horarios.auditoria_catalogos "
                "where coalesce(antes::text, '') || coalesce(despues::text, '') like :p"
            ),
            {"p": f"%{PREFIX}%"},
        )
        for uid in created:
            db.execute(
                text("delete from horarios.perfiles where usuario_id = :uid"),
                {"uid": uid},
            )
            db.execute(text('delete from "Usuarios" where "Id" = :uid'), {"uid": uid})
        db.commit()


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


def _name() -> str:
    return f"{PREFIX}{uuid4().hex[:8]}"


def _perfil_id(usuario: Usuario) -> str:
    with SessionLocal() as db:
        return str(
            db.execute(
                text("select id from horarios.perfiles where usuario_id = :u"),
                {"u": usuario.id},
            ).scalar_one()
        )


def _trail(tabla: str, registro: object) -> list[dict]:
    with SessionLocal() as db:
        found = db.execute(
            text(
                "select accion, actor_id::text as actor_id, actor_nombre, antes, despues"
                "  from horarios.auditoria_catalogos"
                " where tabla = :t and registro = :r order by id"
            ),
            {"t": tabla, "r": str(registro)},
        ).mappings()
        return [dict(r) for r in found]


def _crear_materia(jefe: Usuario) -> tuple[int, str]:
    nombre = _name()
    res = client.post(
        f"{API}/materias", json={"nombre": nombre, "sigla": "AUD1"}, headers=_auth(jefe)
    )
    assert res.status_code == 201, res.text
    return res.json()["id"], nombre


def test_insert_records_actor_and_new_values(make_usuario) -> None:
    jefe = make_usuario("Jefe")
    materia_id, nombre = _crear_materia(jefe)

    trail = _trail("materias", materia_id)
    assert len(trail) == 1
    fila = trail[0]
    assert fila["accion"] == "insert"
    assert fila["actor_id"] == _perfil_id(jefe)
    assert fila["actor_nombre"] == jefe.display_name
    assert fila["antes"] is None
    assert fila["despues"]["nombre"] == nombre
    assert fila["despues"]["sigla"] == "AUD1"
    assert "creado_en" not in fila["despues"]


def test_update_records_only_changed_keys(make_usuario) -> None:
    jefe = make_usuario("Jefe")
    materia_id, _ = _crear_materia(jefe)

    res = client.patch(
        f"{API}/materias/{materia_id}", json={"sigla": "AUD2"}, headers=_auth(jefe)
    )
    assert res.status_code == 200, res.text

    update = [f for f in _trail("materias", materia_id) if f["accion"] == "update"]
    assert len(update) == 1
    assert update[0]["actor_id"] == _perfil_id(jefe)
    # actualizado_en also changed (trigger) but is bookkeeping, not an edit
    assert update[0]["antes"] == {"sigla": "AUD1"}
    assert update[0]["despues"] == {"sigla": "AUD2"}


def test_update_without_real_change_is_not_recorded(make_usuario) -> None:
    jefe = make_usuario("Jefe")
    materia_id, _ = _crear_materia(jefe)

    res = client.patch(
        f"{API}/materias/{materia_id}", json={"sigla": "AUD1"}, headers=_auth(jefe)
    )
    assert res.status_code == 200, res.text

    assert [f["accion"] for f in _trail("materias", materia_id)] == ["insert"]


def test_delete_is_recorded_with_old_values(make_usuario) -> None:
    jefe = make_usuario("Jefe")
    materia_id, nombre = _crear_materia(jefe)

    res = client.delete(f"{API}/materias/{materia_id}", headers=_auth(jefe))
    assert res.status_code == 204, res.text

    borrado = _trail("materias", materia_id)[-1]
    assert borrado["accion"] == "delete"
    assert borrado["actor_id"] == _perfil_id(jefe)
    assert borrado["antes"]["nombre"] == nombre
    assert borrado["despues"] is None


def test_pc_inventory_edit_is_recorded_but_state_columns_are_not(make_usuario) -> None:
    jefe = make_usuario("Jefe")
    headers = _auth(jefe)
    lab = client.post(
        f"{API}/ambientes",
        json={"codigo": _name(), "tipo": "laboratorio"},
        headers=headers,
    )
    assert lab.status_code == 201, lab.text
    pc = client.post(
        f"{API}/ambiente-pcs",
        json={"ambiente_id": lab.json()["id"], "etiqueta": "PC-01"},
        headers=headers,
    )
    assert pc.status_code == 201, pc.text
    pc_id = pc.json()["id"]

    res = client.patch(
        f"{API}/ambiente-pcs/{pc_id}", json={"marca": "Dell"}, headers=headers
    )
    assert res.status_code == 200, res.text
    # A state change (normally rpc_cambiar_estado_pcs) lives in pc_estado_historial
    with SessionLocal() as db:
        db.execute(text("select set_config('app.cambio_estado_pc', '1', true)"))
        db.execute(
            text(
                "update horarios.ambiente_pcs set estado = 'mantenimiento' where id = :id"
            ),
            {"id": pc_id},
        )
        db.commit()

    updates = [f for f in _trail("ambiente_pcs", pc_id) if f["accion"] == "update"]
    assert len(updates) == 1
    assert updates[0]["antes"] == {"marca": None}
    assert updates[0]["despues"] == {"marca": "Dell"}


def test_sql_write_without_user_has_null_actor(make_usuario) -> None:
    make_usuario("Jefe")  # only for the cleanup
    nombre = _name()
    with SessionLocal() as db:
        materia_id = db.execute(
            text("insert into horarios.materias (nombre) values (:n) returning id"),
            {"n": nombre},
        ).scalar_one()
        db.commit()

    fila = _trail("materias", materia_id)[0]
    assert fila["accion"] == "insert"
    assert fila["actor_id"] is None
    assert fila["actor_nombre"] is None


def test_list_filters_and_paginates(make_usuario) -> None:
    jefe = make_usuario("Jefe")
    headers = _auth(jefe)
    materia_id, nombre = _crear_materia(jefe)
    client.patch(
        f"{API}/materias/{materia_id}", json={"sigla": "AUD2"}, headers=headers
    )

    # The API filters on the La Paz calendar day
    hoy = datetime.now(ZoneInfo("America/La_Paz")).date()
    res = client.get(
        AUDIT,
        params={
            "tabla": "materias",
            "registro": str(materia_id),
            "actor": _perfil_id(jefe),
            "desde": (hoy - timedelta(days=1)).isoformat(),
            "hasta": (hoy + timedelta(days=1)).isoformat(),
            "por_pagina": 1,
        },
        headers=headers,
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["total"] == 2
    assert len(body["filas"]) == 1
    fila = body["filas"][0]
    # Newest first
    assert fila["accion"] == "update"
    assert fila["tabla"] == "materias"
    assert fila["registro"] == str(materia_id)
    assert fila["etiqueta"] == nombre
    assert fila["actor_nombre"] == jefe.display_name
    assert fila["despues"] == {"sigla": "AUD2"}

    page2 = client.get(
        AUDIT,
        params={
            "tabla": "materias",
            "registro": str(materia_id),
            "por_pagina": 1,
            "pagina": 2,
        },
        headers=headers,
    ).json()
    assert [f["accion"] for f in page2["filas"]] == ["insert"]

    actores = client.get(f"{AUDIT}/actores", headers=headers)
    assert actores.status_code == 200, actores.text
    assert {"id": _perfil_id(jefe), "nombre": jefe.display_name} in actores.json()


def test_list_rejects_unknown_table(make_usuario) -> None:
    jefe = make_usuario("Jefe")
    res = client.get(AUDIT, params={"tabla": "perfiles"}, headers=_auth(jefe))
    assert res.status_code == 422


@pytest.mark.parametrize("role", ["Encargado", "Auxiliar"])
def test_list_forbidden_for_non_privileged(make_usuario, role: str) -> None:
    usuario = make_usuario(role)
    assert client.get(AUDIT, headers=_auth(usuario)).status_code == 403
    assert client.get(f"{AUDIT}/actores", headers=_auth(usuario)).status_code == 403


def test_list_requires_token() -> None:
    assert client.get(AUDIT).status_code == 401

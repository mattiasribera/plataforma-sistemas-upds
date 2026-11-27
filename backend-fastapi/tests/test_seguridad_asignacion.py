"""Access control of the asignacion module (security audit, 2026-11-13).

A plain auxiliar (rol auxiliar, no team management) only sees the lab tickets he
registered or collaborated on, and only deletes his own (commit 6197c94). The
same boundary now holds for every write on an existing ticket:
- PATCH /atenciones/{id}, PATCH /atenciones (bulk) and POST
  /atenciones/{id}/escalar answer 403 for a ticket he does not take part in, and
  change nothing (the PATCH response used to return the whole ticket too);
- he cannot attribute a ticket to someone else (`auxiliar_id`), neither when
  creating it nor by rewriting the author of an existing one.
Encargado, Jefe and Tecnico keep editing every ticket, and the author and the
collaborators keep editing theirs.
"""

import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from typing import Any, cast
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
DOMAIN = "test-seguridad-asignacion.local"
PREFIX = "ZZSEC-"

MakeUsuario = Callable[[str], Usuario]


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


def _perfil_id(usuario: Usuario) -> str:
    r = client.get(f"{API}/me", headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return cast(str, r.json()["perfil_id"])


@pytest.fixture
def make_usuario() -> Iterator[MakeUsuario]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Seguridad {role} {uuid4().hex[:4]}",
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
        params = {"uids": created or [-1], "p": f"{PREFIX}%"}
        labs = "select id from horarios.ambientes where codigo like :p"
        tickets = f"select id from horarios.atenciones where ambiente_id in ({labs})"
        steps = (
            f'delete from "Atenciones" where "AtencionLabId" in ({tickets})'
            + ' or "UsuarioId" = any(:uids)',
            f"delete from horarios.atenciones where ambiente_id in ({labs})",
            f"delete from horarios.ambiente_pcs where ambiente_id in ({labs})",
            "delete from horarios.ambientes where codigo like :p",
            'delete from "AuditoriaCambios" where "UsuarioId" = any(:uids)',
            "delete from horarios.perfiles where usuario_id = any(:uids)",
            'delete from "Usuarios" where "Id" = any(:uids)',
        )
        for sql in steps:
            _ = db.execute(text(sql), params)
        db.commit()


@pytest.fixture
def lab(make_usuario: MakeUsuario) -> dict[str, Any]:
    """A test lab, a ticket of `autor` with `colab` as collaborator, and the
    other actors: another plain auxiliar, an encargado and a técnico."""
    with SessionLocal() as db:
        lab_id = db.execute(
            text(
                "insert into horarios.ambientes (codigo, nombre)"
                " values (:c, 'Lab seguridad') returning id"
            ),
            {"c": f"{PREFIX}{uuid4().hex[:6]}"},
        ).scalar_one()
        db.commit()
    datos: dict[str, Any] = {
        "id": lab_id,
        "autor": make_usuario("Auxiliar"),
        "colab": make_usuario("Auxiliar"),
        "otro": make_usuario("Auxiliar"),
        "enc": make_usuario("Encargado"),
        "tec": make_usuario("Tecnico"),
    }
    for clave in ("autor", "colab", "otro", "enc", "tec"):
        datos[f"{clave}_perfil"] = _perfil_id(datos[clave])
    datos["ticket"] = _crear(
        datos, datos["autor"], colaboradores=[datos["colab_perfil"]]
    )
    return datos


def _crear(lab: dict[str, Any], quien: Usuario, **extra: object) -> int:
    fila = {
        "ambiente_id": lab["id"],
        "tipo": "docente",
        "descripcion": f"{PREFIX}no prende el proyector",
        "estado": "pendiente",
        **extra,
    }
    r = client.post(f"{API}/atenciones", json=[fila], headers=_auth(quien))
    assert r.status_code == 201, r.text
    return cast(int, r.json()[0]["id"])


def _fila(ticket: int) -> dict[str, Any]:
    with SessionLocal() as db:
        found = (
            db.execute(
                text(
                    "select descripcion, estado, auxiliar_id::text as auxiliar_id,"
                    " colaboradores::text[] as colaboradores"
                    " from horarios.atenciones where id = :id"
                ),
                {"id": ticket},
            )
            .mappings()
            .one()
        )
        return dict(found)


def _escalado(ticket: int) -> bool:
    with SessionLocal() as db:
        return (
            db.execute(
                text('select 1 from "Atenciones" where "AtencionLabId" = :t'),
                {"t": ticket},
            ).first()
            is not None
        )


# --- someone else's ticket ---------------------------------------------------------


def test_plain_auxiliar_cannot_edit_someone_elses_ticket(lab: dict[str, Any]) -> None:
    ticket, otro = lab["ticket"], lab["otro"]
    antes = _fila(ticket)
    cambios = {
        "descripcion": f"{PREFIX}reescrito",
        "estado": "resuelto",
        "auxiliar_id": lab["otro_perfil"],
        "colaboradores": [lab["otro_perfil"]],
    }

    r = client.patch(f"{API}/atenciones/{ticket}", json=cambios, headers=_auth(otro))
    assert r.status_code == 403, r.text
    # Nothing leaks from a ticket he cannot list, nothing changes
    assert "no prende" not in r.text
    assert _fila(ticket) == antes


def test_plain_auxiliar_cannot_bulk_edit_someone_elses_ticket(
    lab: dict[str, Any],
) -> None:
    ticket, otro = lab["ticket"], lab["otro"]
    propio = _crear(lab, otro)
    antes = {t: _fila(t) for t in (ticket, propio)}

    for ids in ([ticket], [propio, ticket]):
        r = client.patch(
            f"{API}/atenciones",
            json={"ids": ids, "cambios": {"descripcion": f"{PREFIX}reescrito"}},
            headers=_auth(otro),
        )
        assert r.status_code == 403, r.text
    assert {t: _fila(t) for t in (ticket, propio)} == antes


def test_plain_auxiliar_cannot_escalate_someone_elses_ticket(
    lab: dict[str, Any],
) -> None:
    ticket = lab["ticket"]
    antes = _fila(ticket)

    r = client.post(
        f"{API}/atenciones/{ticket}/escalar", json={}, headers=_auth(lab["otro"])
    )
    assert r.status_code == 403, r.text
    assert not _escalado(ticket)
    assert _fila(ticket) == antes


# --- authorship ---------------------------------------------------------------------


def test_plain_auxiliar_cannot_create_a_ticket_in_someone_elses_name(
    lab: dict[str, Any],
) -> None:
    otro = lab["otro"]
    fila = {
        "ambiente_id": lab["id"],
        "tipo": "docente",
        "descripcion": f"{PREFIX}a nombre de otro",
        "estado": "pendiente",
        "auxiliar_id": lab["autor_perfil"],
    }
    r = client.post(f"{API}/atenciones", json=[fila], headers=_auth(otro))
    assert r.status_code == 403, r.text
    with SessionLocal() as db:
        creados = db.execute(
            text("select count(*) from horarios.atenciones where descripcion = :d"),
            {"d": fila["descripcion"]},
        ).scalar_one()
    assert creados == 0

    # Naming himself (or nobody: the DB default) still works
    propio = _crear(lab, otro, auxiliar_id=lab["otro_perfil"])
    assert _fila(propio)["auxiliar_id"] == lab["otro_perfil"]


def test_collaborator_cannot_take_over_the_authorship(lab: dict[str, Any]) -> None:
    ticket, colab = lab["ticket"], lab["colab"]
    antes = _fila(ticket)

    r = client.patch(
        f"{API}/atenciones/{ticket}",
        json={"auxiliar_id": lab["colab_perfil"]},
        headers=_auth(colab),
    )
    assert r.status_code == 403, r.text
    assert _fila(ticket) == antes


# --- legitimate edits keep working -----------------------------------------------


def test_author_and_collaborator_edit_their_ticket(lab: dict[str, Any]) -> None:
    ticket = lab["ticket"]

    # The UI sends the whole ticket back, author included (unchanged)
    r = client.patch(
        f"{API}/atenciones/{ticket}",
        json={"descripcion": f"{PREFIX}del autor", "auxiliar_id": lab["autor_perfil"]},
        headers=_auth(lab["autor"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["descripcion"] == f"{PREFIX}del autor"

    r = client.patch(
        f"{API}/atenciones",
        json={"ids": [ticket], "cambios": {"estado": "en_proceso"}},
        headers=_auth(lab["colab"]),
    )
    assert r.status_code == 200, r.text
    assert r.json() == {"actualizadas": 1}
    assert _fila(ticket)["estado"] == "en_proceso"
    assert _fila(ticket)["auxiliar_id"] == lab["autor_perfil"]


@pytest.mark.parametrize("quien", ["enc", "tec"])
def test_encargado_and_tecnico_edit_any_ticket(lab: dict[str, Any], quien: str) -> None:
    ticket = lab["ticket"]
    propio = _crear(lab, lab["otro"])

    r = client.patch(
        f"{API}/atenciones/{ticket}",
        json={"descripcion": f"{PREFIX}por {quien}"},
        headers=_auth(lab[quien]),
    )
    assert r.status_code == 200, r.text
    r = client.patch(
        f"{API}/atenciones",
        json={"ids": [ticket, propio], "cambios": {"estado": "en_proceso"}},
        headers=_auth(lab[quien]),
    )
    assert r.status_code == 200, r.text
    assert r.json() == {"actualizadas": 2}
    assert _fila(ticket)["descripcion"] == f"{PREFIX}por {quien}"


def test_author_and_encargado_escalate(lab: dict[str, Any]) -> None:
    ticket = lab["ticket"]
    r = client.post(
        f"{API}/atenciones/{ticket}/escalar", json={}, headers=_auth(lab["autor"])
    )
    assert r.status_code == 201, r.text
    assert _escalado(ticket)

    otro = _crear(lab, lab["otro"])
    r = client.post(
        f"{API}/atenciones/{otro}/escalar", json={}, headers=_auth(lab["enc"])
    )
    assert r.status_code == 201, r.text
    assert _escalado(otro)

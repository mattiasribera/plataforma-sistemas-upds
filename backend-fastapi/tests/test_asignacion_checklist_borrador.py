"""Autosaved draft of the open/close lab checklist (feature checklist-autoguardado, 0053).

Every tap is stored as a draft answer for (lab, La Paz day, turno, tipo, author); the
draft is confirmed with the open/close ticket and only then each "problema" answer
becomes one `preventivo` ticket, exactly once. Self-contained: users, profiles, the
test lab and every ticket of it are deleted at teardown.
"""

import os
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token


def _cliente() -> httpx.Client:
    return TestClient(app)


client = _cliente()
API = "/api/asignacion"
BORRADOR = f"{API}/lab-checklists/borrador"
DOMAIN = "test-checklist-borrador.local"
PREFIX = "ZZCKB-"

Json = dict[str, object]


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


def _obj(r: httpx.Response) -> Json:
    return cast(Json, r.json())


def _lista(valor: object) -> list[Json]:
    assert isinstance(valor, list)
    return cast(list[Json], valor)


@dataclass
class Equipo:
    aux: Usuario
    aux2: Usuario
    inv: Usuario
    lab: int


def _usuario(role: str, creados: list[int]) -> Usuario:
    now = datetime.now(UTC)
    with SessionLocal() as db:
        usuario = Usuario(
            email=f"{uuid4().hex[:10]}@{DOMAIN}",
            display_name=f"Prueba {role}",
            role=role,
            activo=True,
            created_at=now,
            updated_at=now,
        )
        db.add(usuario)
        db.commit()
        db.refresh(usuario)
        db.expunge(usuario)
    creados.append(usuario.id)
    return usuario


def _perfil_en_turno_m(usuario: Usuario) -> None:
    r = client.get(f"{API}/me", headers=_auth(usuario))
    assert r.status_code == 200, r.text
    perfil = cast(str, _obj(r)["perfil_id"])
    ayer = (
        datetime.now(ZoneInfo("America/La_Paz")).date() - timedelta(days=1)
    ).isoformat()
    with SessionLocal() as db:
        _ = db.execute(
            text(
                "insert into horarios.turnos_programados (perfil_id, turno, desde)"
                + " values (cast(:p as uuid), 'M', cast(:d as date))"
            ),
            {"p": perfil, "d": ayer},
        )
        db.commit()


@pytest.fixture
def equipo() -> Iterator[Equipo]:
    """Two auxiliares on shift M (whole day), an invitado and one test lab."""
    creados: list[int] = []
    with SessionLocal() as db:
        antes = db.execute(
            text(
                "select hora_inicio, hora_fin from horarios.horarios_turno where turno = 'M'"
            )
        ).one()
        _ = db.execute(
            text(
                "update horarios.horarios_turno set hora_inicio = '00:00',"
                + " hora_fin = '23:59:59' where turno = 'M'"
            )
        )
        lab = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.ambientes (codigo, nombre)"
                    + " values (:c, 'Lab borrador') returning id"
                ),
                {"c": f"{PREFIX}{uuid4().hex[:6]}"},
            ).scalar_one(),
        )
        db.commit()
    try:
        aux, aux2 = _usuario("Auxiliar", creados), _usuario("Auxiliar", creados)
        inv = _usuario("Invitado", creados)
        for u in (aux, aux2):
            _perfil_en_turno_m(u)
        yield Equipo(aux=aux, aux2=aux2, inv=inv, lab=lab)
    finally:
        with SessionLocal() as db:
            params = {"lab": lab, "uids": creados or [-1]}
            _ = db.execute(
                text("delete from horarios.atenciones where ambiente_id = :lab"), params
            )
            _ = db.execute(
                text("delete from horarios.lab_checklists where ambiente_id = :lab"),
                params,
            )
            _ = db.execute(
                text("delete from horarios.ambientes where id = :lab"), params
            )
            _ = db.execute(
                text(
                    "update horarios.horarios_turno set hora_inicio = :i, hora_fin = :f"
                    + " where turno = 'M'"
                ),
                {"i": antes[0], "f": antes[1]},
            )
            _ = db.execute(
                text("delete from horarios.perfiles where usuario_id = any(:uids)"),
                params,
            )
            _ = db.execute(
                text('delete from "Usuarios" where "Id" = any(:uids)'), params
            )
            db.commit()


def _items(usuario: Usuario, tipo: str = "apertura") -> list[int]:
    r = client.get(
        f"{API}/checklist-items", params={"tipo": tipo}, headers=_auth(usuario)
    )
    assert r.status_code == 200, r.text
    return [cast(int, i["id"]) for i in cast(list[Json], r.json())]


def _clave(e: Equipo, tipo: str = "apertura") -> dict[str, str | int]:
    return {"ambiente_id": e.lab, "tipo": tipo, "turno": "M"}


def _marcar(
    e: Equipo, usuario: Usuario, item: int, ok: bool, nota: str | None = None
) -> httpx.Response:
    return client.put(
        f"{BORRADOR}/respuestas/{item}",
        json={**_clave(e), "ok": ok, "nota": nota},
        headers=_auth(usuario),
    )


def _borrador(e: Equipo, usuario: Usuario) -> Json | None:
    r = client.get(BORRADOR, params=_clave(e), headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return cast(Json | None, r.json())


def _respuestas(checklist: Json | None) -> dict[int, tuple[bool, str | None]]:
    assert checklist is not None
    return {
        cast(int, r["item_id"]): (cast(bool, r["ok"]), cast(str | None, r["nota"]))
        for r in _lista(checklist["respuestas"])
    }


def _ticket(e: Equipo, usuario: Usuario, tipo: str = "apertura_lab") -> int:
    fila = {
        "ambiente_id": e.lab,
        "pc_id": None,
        "tipo": tipo,
        "descripcion": f"{PREFIX}Apertura",
        "estado": "resuelto",
        "turno": "M",
    }
    r = client.post(f"{API}/atenciones", json=[fila], headers=_auth(usuario))
    assert r.status_code == 201, r.text
    return cast(int, cast(list[Json], r.json())[0]["id"])


def _confirmar(e: Equipo, usuario: Usuario, atencion: int) -> httpx.Response:
    return client.post(
        f"{BORRADOR}/confirmar",
        json={**_clave(e), "atencion_id": atencion},
        headers=_auth(usuario),
    )


def _preventivos(e: Equipo) -> list[str]:
    with SessionLocal() as db:
        return list(
            db.execute(
                text(
                    "select descripcion from horarios.atenciones where ambiente_id = :lab"
                    + " and tipo = 'preventivo' order by id"
                ),
                {"lab": e.lab},
            ).scalars()
        )


def test_cada_toque_se_guarda_y_se_restaura(equipo: Equipo) -> None:
    e = equipo
    items = _items(e.aux)
    assert _borrador(e, e.aux) is None

    r = _marcar(e, e.aux, items[0], True)
    assert r.status_code == 200, r.text
    assert _obj(r)["estado"] == "borrador" and _obj(r)["atencion_id"] is None
    assert (
        _marcar(e, e.aux, items[1], False, f"{PREFIX}foco quemado").status_code == 200
    )
    # Same item again: the answer is replaced, not duplicated
    assert _marcar(e, e.aux, items[0], False, "  ").status_code == 200
    assert _marcar(e, e.aux, items[0], True).status_code == 200

    restaurado = _borrador(e, e.aux)
    assert _respuestas(restaurado) == {
        items[0]: (True, None),
        items[1]: (False, f"{PREFIX}foco quemado"),
    }
    assert restaurado is not None and restaurado["fecha"] == (
        datetime.now(ZoneInfo("America/La_Paz")).date().isoformat()
    )

    # Un-answering an item removes it from the draft
    r = client.delete(
        f"{BORRADOR}/respuestas/{items[0]}", params=_clave(e), headers=_auth(e.aux)
    )
    assert r.status_code == 204
    assert set(_respuestas(_borrador(e, e.aux))) == {items[1]}


def test_item_de_otro_tipo_o_inexistente(equipo: Equipo) -> None:
    e = equipo
    cierre = _items(e.aux, "cierre")
    assert _marcar(e, e.aux, cierre[0], True).status_code == 422
    assert _marcar(e, e.aux, 999_999_999, True).status_code == 422


def test_permisos_y_borradores_ajenos(equipo: Equipo) -> None:
    e = equipo
    items = _items(e.aux)
    assert _marcar(e, e.inv, items[0], True).status_code == 403

    mio = _obj(_marcar(e, e.aux, items[0], False, f"{PREFIX}mio"))
    # The other auxiliar never sees nor changes my draft: they get their own
    assert _borrador(e, e.aux2) is None
    assert _marcar(e, e.aux2, items[0], True).status_code == 200
    assert _respuestas(_borrador(e, e.aux)) == {items[0]: (False, f"{PREFIX}mio")}
    r = client.get(f"{API}/lab-checklists/{mio['id']}", headers=_auth(e.aux2))
    assert r.status_code == 404
    r = client.get(f"{API}/lab-checklists/{mio['id']}", headers=_auth(e.aux))
    assert r.status_code == 200


def test_confirmar_crea_un_ticket_por_problema_una_sola_vez(equipo: Equipo) -> None:
    e = equipo
    items = _items(e.aux)
    for i in items:
        assert _marcar(e, e.aux, i, True).status_code == 200
    # Toggles before confirming: problema -> ok -> problema, and one back to ok
    assert _marcar(e, e.aux, items[0], False, f"{PREFIX}uno").status_code == 200
    assert _marcar(e, e.aux, items[0], True).status_code == 200
    assert _marcar(e, e.aux, items[0], False, f"{PREFIX}uno").status_code == 200
    assert _marcar(e, e.aux, items[1], False, f"{PREFIX}dos").status_code == 200
    assert _marcar(e, e.aux, items[2], False).status_code == 200
    assert _marcar(e, e.aux, items[2], True).status_code == 200

    # Summaries never show drafts
    resumen = client.get(
        f"{API}/lab-checklists", params={"turno": "M"}, headers=_auth(e.aux)
    )
    assert all(c["ambiente_id"] != e.lab for c in cast(list[Json], resumen.json()))
    assert _preventivos(e) == []

    atencion = _ticket(e, e.aux)
    r = _confirmar(e, e.aux, atencion)
    assert r.status_code == 200, r.text
    lista = _obj(r)
    assert lista["estado"] == "confirmado" and lista["atencion_id"] == atencion
    creados = _preventivos(e)
    assert len(creados) == 2
    assert any(f"{PREFIX}uno" in d for d in creados)
    assert any(f"{PREFIX}dos" in d for d in creados)
    problemas = [r for r in _lista(lista["respuestas"]) if not r["ok"]]
    assert all(p["atencion_id"] is not None for p in problemas)

    # Confirming again (a retry) returns the same checklist and creates nothing
    otra = _confirmar(e, e.aux, atencion)
    assert otra.status_code == 200, otra.text
    assert _obj(otra)["id"] == lista["id"]
    assert len(_preventivos(e)) == 2
    # No draft is left, and the summary shows the confirmed checklist
    assert _borrador(e, e.aux) is None
    resumen = client.get(
        f"{API}/lab-checklists", params={"turno": "M"}, headers=_auth(e.aux)
    )
    propio = [c for c in cast(list[Json], resumen.json()) if c["ambiente_id"] == e.lab]
    assert len(propio) == 1 and len(_lista(propio[0]["problemas"])) == 2
    # The one-tap endpoint sees the ticket already linked
    p = problemas[0]
    r = client.post(
        f"{API}/lab-checklists/{lista['id']}/respuestas/{p['id']}/atencion",
        headers=_auth(e.aux),
    )
    assert r.status_code == 409
    # A confirmed checklist cannot be changed through the draft endpoints
    assert _borrador(e, e.aux) is None


def test_confirmar_validaciones(equipo: Equipo) -> None:
    e = equipo
    items = _items(e.aux)
    atencion = _ticket(e, e.aux)
    # No draft yet
    assert _confirmar(e, e.aux, atencion).status_code == 404
    assert _marcar(e, e.aux, items[0], True).status_code == 200
    # Not every item answered
    assert _confirmar(e, e.aux, atencion).status_code == 422
    for i in items:
        assert _marcar(e, e.aux, i, True).status_code == 200
    # A ticket of the other tipo does not fit
    cierre = _ticket(e, e.aux, "cierre_lab")
    assert _confirmar(e, e.aux, cierre).status_code == 422
    # Read-only roles cannot confirm
    assert _confirmar(e, e.inv, atencion).status_code == 403
    # A ticket that already has its checklist (another author's) -> 409
    for i in items:
        assert _marcar(e, e.aux2, i, True).status_code == 200
    assert _confirmar(e, e.aux2, atencion).status_code == 200
    assert _confirmar(e, e.aux, atencion).status_code == 409
    assert _preventivos(e) == []


def test_restriccion_un_ticket_por_respuesta(equipo: Equipo) -> None:
    """The DB refuses a second checklist ticket for the same answer row."""
    e = equipo
    det = '{"origen": "checklist", "checklist_id": 1, "respuesta_id": -77}'
    with SessionLocal() as db:
        sql = text(
            "insert into horarios.atenciones (ambiente_id, tipo, descripcion, turno,"
            + " detalles) values (:a, 'preventivo', :d, 'M', cast(:det as jsonb))"
        )
        _ = db.execute(sql, {"a": e.lab, "d": f"{PREFIX}a", "det": det})
        db.commit()
        with pytest.raises(Exception, match="atenciones_checklist_respuesta_key"):
            _ = db.execute(sql, {"a": e.lab, "d": f"{PREFIX}b", "det": det})
        db.rollback()

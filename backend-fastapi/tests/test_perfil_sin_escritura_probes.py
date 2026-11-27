"""Regression probes from the independent review of the write-free perfil sync (S2): role
changes, hand-edited perfiles, name/email edge cases, QA mode, user context without a commit
and concurrent first requests."""
import threading

import pytest
from sqlalchemy import text

from app.db.asignacion import get_asignacion_db
from app.db.base import SessionLocal
from app.models.usuario import Usuario
from tests.test_asignacion_base import ME, _auth, _set_role, client, make_usuario
from tests.test_perfil_sin_escritura import (
    _WRITE_PERFILES,
    _capture,
    _perfil,
    _set_usuario,
)

__all__ = ["make_usuario"]


def _hand(uid, col, val):
    with SessionLocal() as db:
        db.execute(text(f"update horarios.perfiles set {col} = :v where usuario_id = :u"), {"v": val, "u": uid})
        db.commit()


def _steady(u):
    with _capture() as seen:
        r = client.get(ME, headers=_auth(u))
    assert r.status_code == 200, r.text
    return r, [s for s in seen["sql"] if _WRITE_PERFILES.search(s)], seen["commits"]


@pytest.mark.parametrize("col,val", [("rol", "admin"), ("activo", False), ("nombre_completo", "Hacker"), ("rol", "encargado")])
def test_hand_edited_perfil_is_restored(make_usuario, col, val):
    u = make_usuario("Invitado")
    assert client.get(ME, headers=_auth(u)).status_code == 200
    before = _perfil(u.id)
    _hand(u.id, col, val)
    r = client.get(ME, headers=_auth(u))
    assert r.status_code == 200, r.text
    assert r.json()["rol"] == "invitado"
    assert tuple(_perfil(u.id)) == tuple(before)
    _, w, c = _steady(u)
    assert w == [] and c == []


def test_hand_edited_correo_is_restored(make_usuario):
    u = make_usuario("Auxiliar")
    client.get(ME, headers=_auth(u))
    _hand(u.id, "correo", "X" + u.email)
    assert client.get(ME, headers=_auth(u)).json()["correo"] == u.email


def test_steady_then_demote_and_deactivate(make_usuario):
    j = make_usuario("Jefe")
    client.get(ME, headers=_auth(j))
    r, w, _c = _steady(j)
    assert r.json()["rol"] == "admin" and w == []
    _set_role(j.id, "Encargado")
    assert client.get(ME, headers=_auth(j)).json()["rol"] == "encargado"
    _set_role(j.id, "Invitado")
    assert client.get(ME, headers=_auth(j)).json()["rol"] == "invitado"
    _set_usuario(j.id, "Activo", False)
    assert client.get(ME, headers=_auth(j)).status_code in (401, 403)


def test_unknown_role_then_invitado_same_rol_no_write(make_usuario):
    u = make_usuario("Invitado")
    client.get(ME, headers=_auth(u))
    _set_role(u.id, "Cosa")  # maps to invitado too
    r, w, c = _steady(u)
    assert r.json()["rol"] == "invitado" and w == [] and c == []


@pytest.mark.parametrize("dn", ["", "   ", "  Ana  ", "x" * 200])
def test_display_name_variants_are_stable(make_usuario, dn):
    u = make_usuario("Auxiliar")
    _set_usuario(u.id, "DisplayName", dn)
    assert client.get(ME, headers=_auth(u)).status_code == 200
    r, w, c = _steady(u)
    assert w == [] and c == []
    exp = ((dn or "").strip()[:120]) or u.email
    assert r.json()["nombre_completo"] == exp


def test_correo_case_change_syncs_then_steady(make_usuario):
    u = make_usuario("Auxiliar")
    client.get(ME, headers=_auth(u))
    _set_usuario(u.id, "Email", u.email.upper())
    assert client.get(ME, headers=_auth(u)).json()["correo"] == u.email.upper()
    _, w, c = _steady(u)
    assert w == [] and c == []


def test_context_in_open_tx_and_after_commit_and_rollback(make_usuario):
    u = make_usuario("Encargado")
    client.get(ME, headers=_auth(u))
    pid = _perfil(u.id).id
    with SessionLocal() as db:
        user = db.get(Usuario, u.id)
        db.expunge(user)
        gen = get_asignacion_db(user, db)
        s = next(gen)
        assert s.execute(text("select horarios.fn_usuario_actual()")).scalar() == pid
        assert s.execute(text("select horarios.fn_rol_actual()")).scalar() == "encargado"
        s.commit()
        assert s.execute(text("select horarios.fn_usuario_actual()")).scalar() == pid
        s.rollback()
        assert s.execute(text("select horarios.fn_usuario_actual()")).scalar() == pid


def test_qa_mode_does_not_sync_or_raise(make_usuario):
    d = make_usuario("Jefe")
    _set_usuario(d.id, "EsDeveloper", True)
    client.get(ME, headers=_auth(d))
    h = {**_auth(d), "X-Ver-Como": "Auxiliar"}
    with _capture() as seen:
        r = client.get(ME, headers=h)
    assert r.status_code == 200, r.text
    assert [s for s in seen["sql"] if _WRITE_PERFILES.search(s)] == []
    assert _perfil(d.id).rol == "admin"


def test_concurrent_first_requests(make_usuario):
    u = make_usuario("Auxiliar")
    res = []
    ts = [threading.Thread(target=lambda: res.append(client.get(ME, headers=_auth(u)).status_code)) for _ in range(4)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    assert res == [200] * 4
    with SessionLocal() as db:
        assert db.execute(text("select count(*) from horarios.perfiles where usuario_id=:u"), {"u": u.id}).scalar() == 1

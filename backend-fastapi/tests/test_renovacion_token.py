"""Session tokens: 30-day lifetime, automatic renewal, and no unrevocable tokens.

An active user gets a fresh token in `X-Token-Renovado` once the one they send is
more than a day old, so they never have to log in again; an idle or stolen token
dies after 30 days.
"""

from datetime import UTC, datetime, timedelta

import jwt
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import (
    AUDIENCE,
    CLAIM_VERSION,
    DIAS_EXPIRACION,
    ISSUER,
    crear_token,
    validar_token,
)

client = TestClient(app)
UID = 1
HEADER = "X-Token-Renovado"


def _usuario() -> Usuario:
    with SessionLocal() as db:
        u = db.get(Usuario, UID)
        assert u is not None
        return u


def _token(edad: timedelta, con_version: bool = True) -> str:
    u = _usuario()
    payload = validar_token(
        crear_token(
            u.id, u.display_name, u.role, u.email, settings.JWT_SECRET, u.token_version
        ),
        settings.JWT_SECRET,
    )
    emitido = datetime.now(UTC) - edad
    payload["iat"] = emitido
    payload["exp"] = emitido + timedelta(days=DIAS_EXPIRACION)
    if not con_version:
        del payload[CLAIM_VERSION]
    return jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")


def _get(token: str, path: str = "/api/auth/google/vinculo"):
    return client.get(path, headers={"Authorization": f"Bearer {token}"})


def test_el_token_dura_30_dias():
    u = _usuario()
    p = validar_token(
        crear_token(u.id, u.display_name, u.role, u.email, settings.JWT_SECRET),
        settings.JWT_SECRET,
    )
    assert int(str(p["exp"])) - int(str(p["iat"])) == 30 * 24 * 3600


def test_token_reciente_no_se_renueva():
    r = _get(_token(timedelta(hours=2)))
    assert r.status_code == 200
    assert HEADER not in r.headers


def test_token_de_mas_de_un_dia_se_renueva():
    viejo = _token(timedelta(days=10))
    r = _get(viejo)
    assert r.status_code == 200
    nuevo = r.headers[HEADER]
    p = jwt.decode(
        nuevo,
        settings.JWT_SECRET,
        algorithms=["HS256"],
        audience=AUDIENCE,
        issuer=ISSUER,
    )
    q = jwt.decode(
        viejo,
        settings.JWT_SECRET,
        algorithms=["HS256"],
        audience=AUDIENCE,
        issuer=ISSUER,
    )
    assert int(str(p["exp"])) > int(str(q["exp"]))
    assert {k: v for k, v in p.items() if k not in ("iat", "exp")} == {
        k: v for k, v in q.items() if k not in ("iat", "exp")
    }
    assert _get(nuevo).status_code == 200


def test_respuesta_con_error_no_renueva():
    r = client.get(
        "/api/usuarios/999999999",
        headers={"Authorization": f"Bearer {_token(timedelta(days=10))}"},
    )
    assert r.status_code >= 400
    assert HEADER not in r.headers


def test_token_vencido_no_se_renueva():
    r = _get(_token(timedelta(days=31)))
    assert r.status_code == 401
    assert HEADER not in r.headers


def test_token_sin_version_se_rechaza():
    r = _get(_token(timedelta(days=2), con_version=False))
    assert r.status_code == 401
    assert HEADER not in r.headers


def test_token_revocado_no_se_renueva_en_endpoint_publico():
    viejo = _token(timedelta(days=10))
    with SessionLocal() as db:
        u = db.get(Usuario, UID)
        assert u is not None
        u.token_version += 1
        db.commit()
    try:
        r = _get(viejo, "/api/auth/config")
        assert r.status_code == 200
        assert HEADER not in r.headers
    finally:
        with SessionLocal() as db:
            u = db.get(Usuario, UID)
            assert u is not None
            u.token_version -= 1
            db.commit()


def test_error_de_base_al_renovar_no_rompe_la_respuesta(monkeypatch):
    from sqlalchemy.exc import OperationalError

    from app.core import renovacion

    class Rota:
        def __enter__(self):
            raise OperationalError("select 1", {}, Exception("db down"))

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(renovacion, "SessionLocal", Rota)
    r = _get(_token(timedelta(days=10)), "/api/auth/config")
    assert r.status_code == 200
    assert HEADER not in r.headers


def _token_con_login(edad: timedelta, login_hace: timedelta) -> str:
    payload = validar_token(_token(edad), settings.JWT_SECRET)
    payload["login"] = int((datetime.now(UTC) - login_hace).timestamp())
    return jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")


def _claims(token: str) -> dict[str, object]:
    return validar_token(token, settings.JWT_SECRET)


def test_el_login_queda_registrado_en_el_token():
    u = _usuario()
    p = _claims(crear_token(u.id, u.display_name, u.role, u.email, settings.JWT_SECRET))
    assert p["login"] == p["iat"]


def test_renovar_no_pasa_de_90_dias_desde_el_login():
    viejo = _token_con_login(timedelta(days=25), login_hace=timedelta(days=80))
    r = _get(viejo)
    nuevo = _claims(r.headers[HEADER])
    login = int(str(_claims(viejo)["login"]))
    assert nuevo["login"] == login
    assert int(str(nuevo["exp"])) == login + 90 * 24 * 3600


def test_al_llegar_al_tope_ya_no_se_renueva():
    viejo = _token_con_login(
        timedelta(days=29), login_hace=timedelta(days=89, hours=23)
    )
    payload = _claims(viejo)
    payload["exp"] = int(str(payload["login"])) + 90 * 24 * 3600
    tope = jwt.encode(payload, settings.JWT_SECRET, algorithm="HS256")
    r = _get(tope)
    assert r.status_code == 200
    assert HEADER not in r.headers

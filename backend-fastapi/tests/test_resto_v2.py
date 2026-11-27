"""Tests S6 contra postgres-dev real. Limpieza total al final."""

import os
import re
from datetime import UTC, date

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db.base import SessionLocal
from app.main import app
from app.models.horario import Horario
from app.models.periodo_modulo import PeriodoModulo
from app.models.usuario import Usuario
from app.services.estados import estado_efectivo
from app.services.tokens import crear_token

UID_ADMIN = 1
UID_DIEGO = 2
UID_JEFE = 8

EMAILS = {
    1: "rodrigo.saavedra@demo.upds.test",
    2: "diego.rocha@demo.upds.test",
    8: "julio.mamani@demo.upds.test",
}
UID_AUXILIAR = 10
_tokens: dict[int, str] = {}

client = TestClient(app)


def h(uid: int) -> dict[str, str]:
    if uid not in _tokens:
        r = client.post(
            "/api/auth/login",
            json={"email": EMAILS[uid], "password": os.environ["SEED_PASSWORD"]},
        )
        assert r.status_code == 200, r.text
        _tokens[uid] = r.json()["token"]
    return {"Authorization": f"Bearer {_tokens[uid]}"}


def h_cuenta(uid: int) -> dict[str, str]:
    """Session of an account whose password the suite does not know (only the
    seeded users share SEED_PASSWORD): the token is minted like a login would."""
    with SessionLocal() as db:
        u = db.get(Usuario, uid)
        assert u is not None, f"usuario {uid} no existe en la base de pruebas"
        token = crear_token(
            u.id, u.display_name, u.role, u.email, os.environ["JWT_SECRET"],
            token_version=u.token_version,
        )
    return {"Authorization": f"Bearer {token}"}


def set_estado(uid: int, estado: str) -> None:
    with SessionLocal() as db:
        u = db.get(Usuario, uid)
        assert u is not None
        u.estado_actual = estado
        db.commit()


def test_estado_efectivo_puro():
    from datetime import datetime

    ahora = datetime.now(UTC)
    assert estado_efectivo("Ausente", None, ahora) == "ausente"
    assert estado_efectivo("Extraturno", None, ahora) == "extraturno"
    # sin horario ese dia = fuera de turno: asi funciona el domingo
    assert estado_efectivo("Disponible", None, ahora) == "extraturno"


PERIODO_2099 = "Módulo de prueba S6 2099"


def _crear_periodo_2099() -> int:
    """Throwaway module (reused if an aborted run left it); dates apart from test_horarios."""
    with SessionLocal() as db:
        periodo = db.scalars(
            select(PeriodoModulo).where(PeriodoModulo.nombre == PERIODO_2099)
        ).first()
        if periodo is None:
            periodo = PeriodoModulo(
                nombre=PERIODO_2099,
                fecha_inicio=date(2099, 4, 6),
                fecha_fin=date(2099, 5, 3),
            )
            db.add(periodo)
            db.commit()
        return periodo.id


def _limpiar_horarios_2099(periodo_id: int) -> None:
    filas = client.get(
        "/api/horarios", params={"periodo_id": periodo_id}, headers=h(UID_JEFE)
    ).json()
    for fila in filas:
        client.delete(f"/api/horarios/{fila['id']}", headers=h(UID_JEFE))


def test_horarios_crud_2099():
    periodo_id = _crear_periodo_2099()
    _limpiar_horarios_2099(periodo_id)
    dto = {
        "usuario_id": UID_DIEGO,
        "dia_semana": 1,
        "hora_inicio1": "08:00",
        "hora_fin1": "16:00",
        "hora_inicio2": None,
        "hora_fin2": None,
        "periodo_id": periodo_id,
    }
    try:
        assert (
            client.post("/api/horarios", json=dto, headers=h(UID_DIEGO)).status_code
            == 403
        )
        assert (
            client.post("/api/horarios", json=dto, headers=h(UID_JEFE)).status_code
            == 204
        )
        rows = client.get(
            "/api/horarios", params={"periodo_id": periodo_id}, headers=h(UID_JEFE)
        ).json()
        assert len(rows) == 1
        assert rows[0]["label"] == "08:00-16:00"
        assert rows[0]["dia_semana"] == 1
        with SessionLocal() as db:
            diego = db.get(Usuario, UID_DIEGO)
        assert diego is not None
        assert rows[0]["nombre"] == diego.display_name
        hid = rows[0]["id"]

        propios = client.get(
            "/api/horarios", params={"periodo_id": periodo_id}, headers=h(UID_DIEGO)
        ).json()
        assert len(propios) == 1

        assert (
            client.post(
                "/api/horarios", json={**dto, "hora_fin1": "17:00"}, headers=h(UID_JEFE)
            ).status_code
            == 204
        )
        rows = client.get(
            "/api/horarios", params={"periodo_id": periodo_id}, headers=h(UID_JEFE)
        ).json()
        assert len(rows) == 1 and rows[0]["label"] == "08:00-17:00"

        assert (
            client.post(
                "/api/horarios",
                json={**dto, "dia_semana": 6, "hora_fin1": "12:00"},
                headers=h(UID_JEFE),
            ).status_code
            == 204
        )
        assert (
            len(
                client.get(
                    "/api/horarios",
                    params={"periodo_id": periodo_id},
                    headers=h(UID_JEFE),
                ).json()
            )
            == 2
        )

        # los jefes ahora SI pueden tener horario (su turno fijo); antes daba 400
        assert (
            client.post(
                "/api/horarios",
                json={**dto, "usuario_id": UID_JEFE},
                headers=h(UID_JEFE),
            ).status_code
            == 204
        )
        assert (
            len(
                client.get(
                    "/api/horarios",
                    params={"periodo_id": periodo_id},
                    headers=h(UID_JEFE),
                ).json()
            )
            == 3
        )

        assert (
            client.delete(f"/api/horarios/{hid}", headers=h(UID_DIEGO)).status_code
            == 403
        )
        assert (
            client.delete(f"/api/horarios/{hid}", headers=h(UID_JEFE)).status_code
            == 204
        )
        assert (
            client.delete(f"/api/horarios/{hid}", headers=h(UID_JEFE)).status_code
            == 404
        )
    finally:
        with SessionLocal() as db:
            for x in db.query(Horario).filter(Horario.periodo_id == periodo_id).all():
                db.delete(x)
            db.flush()
            periodo = db.get(PeriodoModulo, periodo_id)
            if periodo is not None:
                db.delete(periodo)
            db.commit()


def test_cobertura_forma():
    r = client.get("/api/horarios/cobertura", headers=h(UID_DIEGO))
    assert r.status_code == 200
    data = r.json()
    # la cobertura se separa en dos: el sabado tiene otro horario
    assert set(data) == {"periodo_id", "laborable", "sabado"}
    for bloque in (data["laborable"], data["sabado"]):
        assert [f["franja"] for f in bloque] == [
            "Mañana",
            "Medio día",
            "Tarde",
            "Noche",
        ]
        assert all("hora" in f and "tecnicos" in f for f in bloque)


def test_usuarios_lista_y_me():
    rows = client.get("/api/usuarios", headers=h(UID_DIEGO)).json()
    assert len(rows) > 0
    assert all(u["role"] in ("Tecnico", "Jefe") for u in rows)
    assert all(
        u["estado_actual"] in ("disponible", "ocupado", "ausente", "extraturno")
        for u in rows
    )
    me = client.get("/api/usuarios/me", headers=h(UID_DIEGO)).json()
    assert me["id"] == UID_DIEGO


def test_especialidad_permiso_y_restore():
    with SessionLocal() as db:
        diego = db.get(Usuario, UID_DIEGO)
        assert diego is not None
        original = diego.especialidad
    try:
        assert (
            client.patch(
                f"/api/usuarios/{UID_DIEGO}/especialidad",
                json={"especialidad": "TEST-S6"},
                headers=h(UID_DIEGO),
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"/api/usuarios/{UID_DIEGO}/especialidad",
                json={"especialidad": "TEST-S6"},
                headers=h(UID_JEFE),
            ).status_code
            == 204
        )
        rows = client.get("/api/usuarios", headers=h(UID_JEFE)).json()
        assert (
            next(u for u in rows if u["id"] == UID_DIEGO)["especialidad"] == "TEST-S6"
        )
    finally:
        with SessionLocal() as db:
            u = db.get(Usuario, UID_DIEGO)
            assert u is not None
            u.especialidad = original
            db.commit()


def test_notas_propias_y_restore():
    with SessionLocal() as db:
        diego = db.get(Usuario, UID_DIEGO)
        assert diego is not None
        original = diego.notas
    try:
        assert (
            client.put(
                "/api/usuarios/notas",
                json={"contenido": "TEST-S6-nota"},
                headers=h(UID_DIEGO),
            ).status_code
            == 204
        )
        assert client.get("/api/usuarios/notas", headers=h(UID_DIEGO)).json() == {
            "contenido": "TEST-S6-nota"
        }
    finally:
        with SessionLocal() as db:
            u = db.get(Usuario, UID_DIEGO)
            assert u is not None
            u.notas = original
            db.commit()


def test_estado_transiciones_y_restore(turno_ahora):
    assert (
        client.patch(
            "/api/usuarios/estado",
            json={"estado_actual": "ausente"},
            headers=h(UID_DIEGO),
        ).status_code
        == 400
    )
    assert (
        client.patch(
            "/api/usuarios/estado",
            json={"estado_actual": "invalido"},
            headers=h(UID_DIEGO),
        ).status_code
        == 400
    )
    with turno_ahora(UID_DIEGO):
        try:
            assert (
                client.patch(
                    "/api/usuarios/estado",
                    json={"estado_actual": "DISPONIBLE"},
                    headers=h(UID_DIEGO),
                ).status_code
                == 204
            )
            me = client.get("/api/usuarios/me", headers=h(UID_DIEGO)).json()
            assert me["estado_actual"] == "disponible"
        finally:
            with SessionLocal() as db:
                u = db.get(Usuario, UID_DIEGO)
                assert u is not None
                u.estado_actual = "Ausente"
                db.commit()


def test_announcements_flujo_y_restore():
    assert client.get("/api/announcements").status_code == 200
    inicial = client.get("/api/announcements").json()
    try:
        assert (
            client.post(
                "/api/announcements",
                json={"message": "x"},
                headers=h(UID_DIEGO),
            ).status_code
            == 403
        )
        r = client.post(
            "/api/announcements",
            json={"message": "  TEST-S6  "},
            headers=h(UID_JEFE),
        )
        assert r.status_code == 200
        anuncio = r.json()
        assert anuncio["message"] == "TEST-S6"
        assert anuncio["author"]
        assert re.fullmatch(r"\d{2}:\d{2}", anuncio["at"])
        r = client.post(
            "/api/announcements", json={"message": "   "}, headers=h(UID_JEFE)
        )
        assert r.json() == {"message": None, "author": None, "at": None}
    finally:
        client.post(
            "/api/announcements",
            json={"message": inicial["message"]},
            headers=h(UID_JEFE),
        )
        assert client.get("/api/announcements").json()["message"] == inicial["message"]


def test_sesion_conecta_y_desconecta():
    set_estado(UID_DIEGO, "Ausente")
    try:
        assert (
            client.post(
                "/api/usuarios/sesion", json={"conectado": True}, headers=h(UID_DIEGO)
            ).status_code
            == 204
        )
        me = client.get("/api/usuarios/me", headers=h(UID_DIEGO)).json()
        assert me["estado_actual"] in ("disponible", "extraturno")
        assert (
            client.post(
                "/api/usuarios/sesion", json={"conectado": False}, headers=h(UID_DIEGO)
            ).status_code
            == 204
        )
        me = client.get("/api/usuarios/me", headers=h(UID_DIEGO)).json()
        assert me["estado_actual"] == "ausente"
    finally:
        set_estado(UID_DIEGO, "Ausente")


def test_sesion_no_desconecta_si_ocupado():
    set_estado(UID_DIEGO, "Ocupado")
    try:
        client.post(
            "/api/usuarios/sesion", json={"conectado": False}, headers=h(UID_DIEGO)
        )
        me = client.get("/api/usuarios/me", headers=h(UID_DIEGO)).json()
        assert me["estado_actual"] in ("ocupado", "extraturno")
    finally:
        set_estado(UID_DIEGO, "Ausente")


def test_sesion_auxiliar_no_cambia():
    set_estado(UID_AUXILIAR, "Ausente")
    try:
        assert (
            client.post(
                "/api/usuarios/sesion", json={"conectado": True}, headers=h_cuenta(UID_AUXILIAR)
            ).status_code
            == 204
        )
        with SessionLocal() as db:
            assert db.get(Usuario, UID_AUXILIAR).estado_actual == "Ausente"
    finally:
        set_estado(UID_AUXILIAR, "Ausente")

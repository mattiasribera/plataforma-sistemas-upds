"""S2 (migration 0046, upstream scripts 45-47): competencia and Desempeño.

- `fn_dashboard_operacion` is OUR 0045 body plus upstream's deltas: opening /
  closing a lab counts as 1 ticket per lote, the shift shown is the one in
  force today (turnos_programados), `tickets` per auxiliar. The 0045 rules
  (escaladas apart, devuelto counts again) are covered by
  tests/test_puente_lab_soporte.py against this same merged function.
- Competencia: live ranking by tickets since the last meeting, close a
  period (stores its ranking, the next one starts at 0) and undo the last
  close. Seeing it needs `desempeno` ver; closing / undoing needs `equipo`
  editar (Jefe and Encargado by default).
"""

import os
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Protocol, cast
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
DOMAIN = "test-asignacion-competencia.local"
PREFIX = "ZZCOMP-"
LA_PAZ = ZoneInfo("America/La_Paz")

Json = dict[str, object]


class HacerUsuario(Protocol):
    def __call__(self, role: str) -> Usuario: ...


def _auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


def _valor(sql: str, **params: object) -> object:
    with SessionLocal() as db:
        return cast(object, db.execute(text(sql), params).scalar_one())


def _perfil(usuario: Usuario) -> str:
    assert client.get(f"{API}/me", headers=_auth(usuario)).status_code == 200
    return str(
        _valor("select id from horarios.perfiles where usuario_id = :u", u=usuario.id)
    )


_LIMPIEZA = (
    """delete from horarios.atenciones where ambiente_id in
         (select id from horarios.ambientes where codigo like :p)""",
    """delete from horarios.ambiente_pcs where ambiente_id in
         (select id from horarios.ambientes where codigo like :p)""",
    "delete from horarios.ambientes where codigo like :p",
    """delete from horarios.turnos_programados where perfil_id in
         (select id from horarios.perfiles where usuario_id = any(:uids))""",
    "delete from horarios.periodos_competencia where id = any(:periodos)",
    "delete from horarios.perfiles where usuario_id = any(:uids)",
    'delete from "Usuarios" where "Id" = any(:uids)',
)


@pytest.fixture
def periodos() -> list[int]:
    """Periods closed by a test (removed at teardown if still there)."""
    return []


@pytest.fixture
def make_usuario(periodos: list[int]) -> Iterator[HacerUsuario]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Comp {role} {uuid4().hex[:4]}",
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
        params = {
            "uids": created or [-1],
            "p": f"{PREFIX}%",
            "periodos": periodos or [-1],
        }
        for sql in _LIMPIEZA:
            _ = db.execute(text(sql), params)
        db.commit()


@pytest.fixture
def escenario(make_usuario: HacerUsuario) -> dict[str, object]:
    """A lab with 3 PCs. `aux` opens the lab (one ticket per PC, same lote) and
    registers a docente ticket on one PC with `aux2` as collaborator."""
    aux, aux2, enc = (
        make_usuario("Auxiliar"),
        make_usuario("Auxiliar"),
        make_usuario("Encargado"),
    )
    with SessionLocal() as db:
        lab = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.ambientes (codigo, nombre) values (:c, 'Lab comp') returning id"
                ),
                {"c": f"{PREFIX}{uuid4().hex[:6]}"},
            ).scalar_one(),
        )
        pcs = [
            cast(
                int,
                db.execute(
                    text(
                        "insert into horarios.ambiente_pcs (ambiente_id, etiqueta, orden)"
                        + " values (:a, :e, :o) returning id"
                    ),
                    {"a": lab, "e": f"PC-0{i}", "o": i},
                ).scalar_one(),
            )
            for i in range(1, 4)
        ]
        db.commit()
    p_aux, p_aux2 = _perfil(aux), _perfil(aux2)
    _ = _perfil(enc)
    lote = str(uuid4())
    r = client.post(
        f"{API}/atenciones",
        json=[
            {
                "ambiente_id": lab,
                "pc_id": pc,
                "tipo": "apertura_lab",
                "lote": lote,
                "descripcion": f"{PREFIX}apertura",
                "estado": "resuelto",
            }
            for pc in pcs
        ],
        headers=_auth(aux),
    )
    assert r.status_code == 201, r.text
    r = client.post(
        f"{API}/atenciones",
        json=[
            {
                "ambiente_id": lab,
                "pc_id": pcs[0],
                "tipo": "docente",
                "descripcion": f"{PREFIX}proyector",
                "estado": "pendiente",
                "colaboradores": [p_aux2],
            }
        ],
        headers=_auth(aux),
    )
    assert r.status_code == 201, r.text
    return {"aux": aux, "aux2": aux2, "enc": enc, "p_aux": p_aux, "p_aux2": p_aux2}


def _fila(filas: list[Json], perfil: object) -> Json:
    return next(f for f in filas if f["id"] == perfil)


# --- Desempeño: merged fn_dashboard_operacion ------------------------------------------


def test_open_lab_with_three_pcs_counts_one_ticket(
    escenario: dict[str, object],
) -> None:
    hoy = datetime.now(LA_PAZ).date().isoformat()
    enc = cast(Usuario, escenario["enc"])
    r = client.get(
        f"{API}/dashboard/operacion",
        params={"desde": hoy, "hasta": hoy},
        headers=_auth(enc),
    )
    assert r.status_code == 200, r.text
    auxiliares = cast(list[Json], cast(Json, r.json())["auxiliares"])
    aux = _fila(auxiliares, escenario["p_aux"])
    assert (aux["registrados"], aux["tickets"], aux["colaboraciones"]) == (2, 2, 0)
    assert aux["pcs_atendidas"] == 1  # the open-lab rows are not attentions to a PC
    assert aux["escaladas"] == 0
    aux2 = _fila(auxiliares, escenario["p_aux2"])
    assert (aux2["registrados"], aux2["tickets"], aux2["colaboraciones"]) == (0, 1, 1)


def test_dashboard_shows_the_shift_in_force_today(escenario: dict[str, object]) -> None:
    hoy = datetime.now(LA_PAZ).date().isoformat()
    enc = cast(Usuario, escenario["enc"])
    r = client.put(
        f"{API}/turnos-programados",
        json={"desde": hoy, "filas": [{"perfil_id": escenario["p_aux"], "turno": "T"}]},
        headers=_auth(enc),
    )
    assert r.status_code == 200, r.text
    r = client.get(
        f"{API}/dashboard/operacion",
        params={"desde": hoy, "hasta": hoy},
        headers=_auth(enc),
    )
    auxiliares = cast(list[Json], cast(Json, r.json())["auxiliares"])
    assert _fila(auxiliares, escenario["p_aux"])["turno"] == "T"
    assert _fila(auxiliares, escenario["p_aux2"])["turno"] is None


# --- Competencia ----------------------------------------------------------------------


def _competencia(usuario: Usuario) -> Json:
    r = client.get(f"{API}/competencia", headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return cast(Json, r.json())


def test_live_ranking_counts_tickets(escenario: dict[str, object]) -> None:
    datos = _competencia(cast(Usuario, escenario["enc"]))
    ranking = cast(list[Json], datos["ranking"])
    aux = _fila(ranking, escenario["p_aux"])
    assert (aux["tickets"], aux["registrados"], aux["colaboraciones"]) == (2, 2, 0)
    assert aux["por_tipo"] == {"apertura_lab": 1, "docente": 1}
    assert _fila(ranking, escenario["p_aux2"])["tickets"] == 1
    assert isinstance(datos["periodos"], list)


def test_close_period_then_undo(
    escenario: dict[str, object], periodos: list[int]
) -> None:
    enc = cast(Usuario, escenario["enc"])
    r = client.post(
        f"{API}/competencia/periodos",
        json={"nota": "  Reunión de prueba "},
        headers=_auth(enc),
    )
    assert r.status_code == 201, r.text
    periodo = cast(int, cast(Json, r.json())["id"])
    periodos.append(periodo)

    datos = _competencia(enc)
    historial = cast(list[Json], datos["periodos"])
    cerrado = historial[0]
    assert cerrado["id"] == periodo and cerrado["nota"] == "Reunión de prueba"
    assert cerrado["autor"] == enc.display_name
    assert (
        _fila(cast(list[Json], cerrado["ranking"]), escenario["p_aux"])["tickets"] == 2
    )
    # The running period starts at 0 for everyone
    assert _fila(cast(list[Json], datos["ranking"]), escenario["p_aux"])["tickets"] == 0
    assert datetime.fromisoformat(str(datos["desde"])) == datetime.fromisoformat(
        str(cerrado["hasta"])
    )

    r = client.delete(f"{API}/competencia/periodos/ultimo", headers=_auth(enc))
    assert r.status_code == 204, r.text
    datos = _competencia(enc)
    assert periodo not in [p["id"] for p in cast(list[Json], datos["periodos"])]
    assert _fila(cast(list[Json], datos["ranking"]), escenario["p_aux"])["tickets"] == 2


@pytest.mark.usefixtures("escenario")
def test_competencia_permissions(make_usuario: HacerUsuario) -> None:
    for role in ("Auxiliar", "Tecnico", "Decano", "Invitado"):
        h = _auth(make_usuario(role))
        assert client.get(f"{API}/competencia", headers=h).status_code == 403, role
        assert (
            client.post(f"{API}/competencia/periodos", json={}, headers=h).status_code
            == 403
        ), role
        assert (
            client.delete(f"{API}/competencia/periodos/ultimo", headers=h).status_code
            == 403
        ), role
    assert client.get(f"{API}/competencia").status_code == 401
    jefe = make_usuario("Jefe")
    assert client.get(f"{API}/competencia", headers=_auth(jefe)).status_code == 200

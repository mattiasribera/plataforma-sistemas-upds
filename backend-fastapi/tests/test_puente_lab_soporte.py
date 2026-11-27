"""Lab -> Soporte escalation bridge (feature soporte-pendientes, T5).

A lab ticket (horarios.atenciones) escalated to Soporte becomes a pending
public."Atenciones" row linked by AtencionLabId. While that row is pending the lab
ticket can only be closed from Soporte; resolving it in Soporte closes the lab
ticket too. Self-contained: every user, lab and ticket is created here and
removed at teardown.
"""

import os
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Protocol, TypedDict, cast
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
DOMAIN = "test-puente-lab.local"
PREFIX = "ZZPUENTE-"
LA_PAZ = ZoneInfo("America/La_Paz")

Json = dict[str, object]


class HacerUsuario(Protocol):
    def __call__(self, role: str, activo: bool = True) -> Usuario: ...


class Lab(TypedDict):
    id: int
    codigo: str
    pc: int
    aux: Usuario
    enc: Usuario
    tec: Usuario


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


def _uno(sql: str, **params: object) -> dict[str, object]:
    with SessionLocal() as db:
        fila = db.execute(text(sql), params).mappings().one()
    return dict[str, object](fila)


def _perfil(usuario: Usuario) -> str:
    return str(
        _uno("select id from horarios.perfiles where usuario_id = :u", u=usuario.id)[
            "id"
        ]
    )


@pytest.fixture
def make_usuario() -> Iterator[HacerUsuario]:
    created: list[int] = []

    def _make(role: str, activo: bool = True) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Puente {role} {uuid4().hex[:4]}",
                role=role,
                activo=activo,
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
        _ = db.execute(
            text(
                f'delete from "Atenciones" where "AtencionLabId" in ({tickets}) '
                + 'or "UsuarioId" = any(:uids) or "AsignadoAId" = any(:uids)'
            ),
            params,
        )
        _ = db.execute(
            text(f"delete from horarios.atenciones where ambiente_id in ({labs})"),
            params,
        )
        _ = db.execute(
            text(f"delete from horarios.ambiente_pcs where ambiente_id in ({labs})"),
            params,
        )
        _ = db.execute(
            text("delete from horarios.ambientes where codigo like :p"), params
        )
        _ = db.execute(
            text('delete from "AuditoriaCambios" where "UsuarioId" = any(:uids)'),
            params,
        )
        # devolution avisos also reach the real encargados of the database
        _ = db.execute(
            text(
                "delete from horarios.avisos where tipo = 'devuelto_lab'"
                + " and titulo like :t"
            ),
            {"t": f"%{PREFIX}%"},
        )
        # avisos cascade with their perfil
        _ = db.execute(
            text("delete from horarios.perfiles where usuario_id = any(:uids)"), params
        )
        _ = db.execute(text('delete from "Usuarios" where "Id" = any(:uids)'), params)
        db.commit()


@pytest.fixture
def lab(make_usuario: HacerUsuario) -> Lab:
    codigo = f"{PREFIX}{uuid4().hex[:6]}"
    with SessionLocal() as db:
        lab_id = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.ambientes (codigo, nombre)"
                    + " values (:c, 'Lab puente') returning id"
                ),
                {"c": codigo},
            ).scalar_one(),
        )
        pc = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.ambiente_pcs (ambiente_id, etiqueta, orden)"
                    + " values (:a, 'PC-07', 1) returning id"
                ),
                {"a": lab_id},
            ).scalar_one(),
        )
        db.commit()
    lab: Lab = {
        "id": lab_id,
        "codigo": codigo,
        "pc": pc,
        "aux": make_usuario("Auxiliar"),
        "enc": make_usuario("Encargado"),
        "tec": make_usuario("Tecnico"),
    }
    # perfiles exist once each user touched the asignacion API
    for u in (lab["aux"], lab["enc"], lab["tec"]):
        assert client.get(f"{API}/me", headers=_auth(u)).status_code == 200
    return lab


def _ticket(
    lab: Lab,
    descripcion: str = "no prende",
    prioridad: int = 1,
    con_pc: bool = True,
    **extra: object,
) -> int:
    r = client.post(
        f"{API}/atenciones",
        json=[
            {
                "ambiente_id": lab["id"],
                "pc_id": lab["pc"] if con_pc else None,
                "tipo": "docente",
                "descripcion": f"{PREFIX}{descripcion}",
                "prioridad": prioridad,
                "estado": "pendiente",
                **extra,
            }
        ],
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 201, r.text
    return cast(int, cast(list[Json], r.json())[0]["id"])


def _escalar(ticket: int, quien: Usuario, **body: object) -> httpx.Response:
    return client.post(
        f"{API}/atenciones/{ticket}/escalar", json=body, headers=_auth(quien)
    )


def _soporte_de(ticket: int) -> dict[str, object]:
    return _uno('select * from "Atenciones" where "AtencionLabId" = :t', t=ticket)


def _lab_ticket(ticket: int) -> dict[str, object]:
    return _uno("select * from horarios.atenciones where id = :t", t=ticket)


# --- T5.1 escalate ----------------------------------------------------------------


def test_escalar_crea_pendiente_en_soporte(lab: Lab) -> None:
    ticket = _ticket(lab, "pantalla azul", prioridad=1)
    r = _escalar(ticket, lab["aux"], tecnico_id=lab["tec"].id, nota="urgente")
    assert r.status_code == 201, r.text
    body = _obj(r)
    soporte = _soporte_de(ticket)
    assert body["soporte_id"] == soporte["Id"]
    atencion = cast(Json, body["atencion"])
    assert atencion["estado"] == "en_proceso"
    assert atencion["soporte_id"] == soporte["Id"]
    assert atencion["soporte_estado"] == "pendiente"

    assert soporte["Estado"] == "pendiente"
    assert soporte["Solucion"] is None
    assert soporte["Prioridad"] == 1
    assert soporte["UsuarioId"] == lab["aux"].id
    assert soporte["AsignadoAId"] == lab["tec"].id
    assert soporte["FueraDeTurno"] is False
    assert soporte["FechaRegistro"] == datetime.now(LA_PAZ).date()
    descripcion = cast(str, soporte["Descripcion"])
    for parte in ("pantalla azul", lab["codigo"], "PC-07", "urgente"):
        assert parte in descripcion
    assert _lab_ticket(ticket)["estado"] == "en_proceso"

    aviso = _uno(
        "select tipo, titulo, enlace from horarios.avisos"
        + " where destinatario_id = cast(:p as uuid)",
        p=_perfil(lab["tec"]),
    )
    assert aviso["tipo"] == "escalado_soporte"
    assert aviso["enlace"] == f"/soporte/pendientes?id={soporte['Id']}"

    # It shows up in the técnico's Soporte inbox
    r = client.get("/api/atenciones/pendientes", headers=_auth(lab["tec"]))
    assert r.status_code == 200, r.text
    ids = [a["id"] for a in cast(list[Json], r.json())]
    assert soporte["Id"] in ids


def test_escalar_sin_tecnico_queda_sin_asignar(lab: Lab) -> None:
    ticket = _ticket(lab, prioridad=3)
    r = _escalar(ticket, lab["enc"])
    assert r.status_code == 201, r.text
    soporte = _soporte_de(ticket)
    assert (soporte["AsignadoAId"], soporte["Prioridad"]) == (None, 3)
    assert soporte["UsuarioId"] == lab["enc"].id


def test_escalar_rechazos(lab: Lab, make_usuario: HacerUsuario) -> None:
    ticket = _ticket(lab)
    # técnico must be an active user that works Soporte tickets
    inactivo = make_usuario("Tecnico", activo=False)
    for tecnico in (inactivo.id, lab["aux"].id, 999_999_999):
        r = _escalar(ticket, lab["aux"], tecnico_id=tecnico)
        assert r.status_code == 400, r.text
    # an Invitado cannot escalate
    invitado = make_usuario("Invitado")
    assert client.get(f"{API}/me", headers=_auth(invitado)).status_code == 200
    assert _escalar(ticket, invitado).status_code == 403

    assert _escalar(ticket, lab["aux"]).status_code == 201
    r = _escalar(ticket, lab["aux"])
    assert r.status_code == 409, r.text

    resuelto = _ticket(lab, "ya resuelto")
    r = client.patch(
        f"{API}/atenciones/{resuelto}",
        json={"estado": "resuelto", "solucion": "listo"},
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 200, r.text
    assert _escalar(resuelto, lab["aux"]).status_code == 409
    assert _escalar(999_999_999, lab["aux"]).status_code == 404


# --- T5.2 block lab closure ----------------------------------------------------------


def test_no_se_cierra_desde_el_laboratorio(lab: Lab) -> None:
    ticket = _ticket(lab)
    assert _escalar(ticket, lab["aux"], tecnico_id=lab["tec"].id).status_code == 201
    for cambios in ({"estado": "resuelto"}, {"solucion": "cambio de RAM"}):
        r = client.patch(
            f"{API}/atenciones/{ticket}", json=cambios, headers=_auth(lab["aux"])
        )
        assert r.status_code == 409, r.text
        assert "Pendientes de Soporte" in str(_obj(r)["detail"])
    r = client.patch(
        f"{API}/atenciones",
        json={"ids": [ticket], "cambios": {"estado": "resuelto"}},
        headers=_auth(lab["enc"]),
    )
    assert r.status_code == 409, r.text
    assert _lab_ticket(ticket)["estado"] == "en_proceso"
    # other fields still change
    r = client.patch(
        f"{API}/atenciones/{ticket}", json={"prioridad": 2}, headers=_auth(lab["aux"])
    )
    assert r.status_code == 200, r.text


# --- T5.3 cascade ---------------------------------------------------------------------


def test_resolver_en_soporte_cierra_el_ticket_del_lab(lab: Lab) -> None:
    ticket = _ticket(lab)
    assert _escalar(ticket, lab["aux"], tecnico_id=lab["tec"].id).status_code == 201
    soporte_id = _soporte_de(ticket)["Id"]
    r = client.post(
        f"/api/atenciones/{soporte_id}/resolver",
        json={"solucion": "Cambio de fuente"},
        headers=_auth(lab["tec"]),
    )
    assert r.status_code == 200, r.text
    lab_ticket = _lab_ticket(ticket)
    assert lab_ticket["estado"] == "resuelto"
    assert lab_ticket["solucion"] == "Cambio de fuente"
    assert str(lab_ticket["resuelto_por"]) == _perfil(lab["tec"])
    assert lab_ticket["resuelto_en"] is not None
    # Once Soporte closed it, the flag is gone and nothing else is blocked
    r = client.patch(
        f"{API}/atenciones/{ticket}",
        json={"solucion": "Cambio de fuente (detalle)"},
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 200, r.text


def test_no_se_elimina_en_soporte_mientras_esta_escalada(lab: Lab) -> None:
    ticket = _ticket(lab)
    assert _escalar(ticket, lab["aux"]).status_code == 201
    soporte_id = _soporte_de(ticket)["Id"]
    # The auxiliar owns the Soporte row but has no Soporte module (403); an owner
    # with it gets 409 (test_soporte_pendientes.py). Either way the link survives.
    r = client.delete(f"/api/atenciones/{soporte_id}", headers=_auth(lab["aux"]))
    assert r.status_code in (403, 409), r.text
    assert _soporte_de(ticket)["Id"] == soporte_id


# --- T5.4 desempeño ------------------------------------------------------------------


def test_desempeno_cuenta_escaladas_aparte(lab: Lab) -> None:
    propio = _ticket(lab, "lo resuelvo yo")
    r = client.patch(
        f"{API}/atenciones/{propio}",
        json={"estado": "resuelto", "solucion": "reinicio"},
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 200, r.text
    escalado = _ticket(lab, "lo resuelve soporte")
    assert _escalar(escalado, lab["aux"], tecnico_id=lab["tec"].id).status_code == 201
    soporte_id = _soporte_de(escalado)["Id"]
    r = client.post(
        f"/api/atenciones/{soporte_id}/resolver",
        json={"solucion": "garantía"},
        headers=_auth(lab["tec"]),
    )
    assert r.status_code == 200, r.text

    hoy = datetime.now(LA_PAZ).date().isoformat()
    r = client.get(
        f"{API}/dashboard/operacion",
        params={"desde": hoy, "hasta": hoy},
        headers=_auth(lab["enc"]),
    )
    assert r.status_code == 200, r.text
    body = _obj(r)
    auxiliares = cast(list[Json], body["auxiliares"])
    fila = next(a for a in auxiliares if a["id"] == _perfil(lab["aux"]))
    assert (fila["registrados"], fila["resueltos"], fila["escaladas"]) == (2, 1, 1)
    assert cast(int, cast(Json, body["kpis"])["escaladas"]) >= 1


# --- D3 tickets without a PC; multi-PC batches -----------------------------------------


def test_escalar_ticket_general_sin_pc(lab: Lab) -> None:
    ticket = _ticket(lab, "el proyector no enciende", con_pc=False)
    r = _escalar(ticket, lab["enc"], tecnico_id=lab["tec"].id)
    assert r.status_code == 201, r.text
    descripcion = cast(str, _soporte_de(ticket)["Descripcion"])
    assert "el proyector no enciende" in descripcion
    assert lab["codigo"] in descripcion
    assert "general" in descripcion
    assert "PC" not in descripcion.replace(PREFIX, "")


def test_escalar_rechaza_lote_de_varias_pcs(lab: Lab) -> None:
    lote = str(uuid4())
    uno = _ticket(lab, "lote uno", lote=lote, alcance="grupal")
    _ = _ticket(lab, "lote dos", con_pc=False, lote=lote, alcance="grupal")
    r = _escalar(uno, lab["enc"])
    assert r.status_code == 409, r.text
    assert "varias PCs" in str(_obj(r)["detail"])


# --- D1 devolver al laboratorio ------------------------------------------------------


def _devolver(soporte_id: object, quien: Usuario, motivo: object) -> httpx.Response:
    return client.post(
        f"/api/atenciones/{soporte_id}/devolver",
        json={"motivo": motivo},
        headers=_auth(quien),
    )


def _avisos_devuelto(usuario: Usuario) -> list[dict[str, object]]:
    with SessionLocal() as db:
        filas = db.execute(
            text(
                "select titulo, enlace from horarios.avisos"
                + " where tipo = 'devuelto_lab' and destinatario_id = cast(:p as uuid)"
            ),
            {"p": _perfil(usuario)},
        ).mappings()
        return [dict[str, object](f) for f in filas]


def test_devolver_al_laboratorio(lab: Lab) -> None:
    ticket = _ticket(lab, "teclado roto", detalles={"pieza_cambiada": "no"})
    assert _escalar(ticket, lab["enc"], tecnico_id=lab["tec"].id).status_code == 201
    soporte_id = _soporte_de(ticket)["Id"]

    r = _devolver(soporte_id, lab["tec"], "  Es un tema del lab: falta el repuesto  ")
    assert r.status_code == 200, r.text
    assert _obj(r) == {"lab_atencion_id": ticket, "estado": "pendiente"}

    # The Soporte row is gone (frees AtencionLabId) and the lab ticket is open again
    with SessionLocal() as db:
        assert (
            db.execute(
                text('select 1 from "Atenciones" where "Id" = :i'), {"i": soporte_id}
            ).first()
            is None
        )
    lab_ticket = _lab_ticket(ticket)
    assert lab_ticket["estado"] == "pendiente"
    detalles = cast(Json, lab_ticket["detalles"])
    assert detalles["pieza_cambiada"] == "no"
    devolucion = cast(list[Json], detalles["devoluciones"])[-1]
    assert devolucion["motivo"] == "Es un tema del lab: falta el repuesto"
    assert devolucion["por"] == lab["tec"].display_name
    assert devolucion["por_id"] == lab["tec"].id
    assert datetime.fromisoformat(cast(str, devolucion["en"])).tzinfo is not None

    # The lab list shows it again without the Soporte link
    r = client.get(f"{API}/atenciones", headers=_auth(lab["aux"]))
    fila = next(a for a in cast(list[Json], r.json()) if a["id"] == ticket)
    assert fila["soporte_id"] is None

    # Avisos for the auxiliar who registered it and the encargados, not the técnico
    for quien in (lab["aux"], lab["enc"]):
        avisos = _avisos_devuelto(quien)
        assert len(avisos) == 1, quien.role
        assert lab["codigo"] in cast(str, avisos[0]["titulo"])
        assert "falta el repuesto" in cast(str, avisos[0]["titulo"])
    assert _avisos_devuelto(lab["tec"]) == []

    auditoria = _uno(
        'select "Accion", "Entidad", "EntidadId", "Detalle" from "AuditoriaCambios"'
        + ' where "UsuarioId" = :u and "Accion" = \'devolver\'',
        u=lab["tec"].id,
    )
    assert (auditoria["Entidad"], auditoria["EntidadId"]) == ("atencion", soporte_id)
    assert f"#{ticket}" in cast(str, auditoria["Detalle"])
    assert "falta el repuesto" in cast(str, auditoria["Detalle"])


def test_devolver_rechazos(lab: Lab, make_usuario: HacerUsuario) -> None:
    ticket = _ticket(lab)
    assert _escalar(ticket, lab["enc"], tecnico_id=lab["tec"].id).status_code == 201
    soporte_id = _soporte_de(ticket)["Id"]

    for motivo in ("   ", "", "x" * 501, None):
        assert _devolver(soporte_id, lab["tec"], motivo).status_code == 422
    # someone else's ticket, without Soporte management
    otro = make_usuario("Tecnico")
    assert _devolver(soporte_id, otro, "no es mío").status_code == 403
    assert _devolver(999_999_999, lab["tec"], "no existe").status_code == 404

    # Not from a lab
    with SessionLocal() as db:
        _ = db.execute(
            text('update "Atenciones" set "AtencionLabId" = null where "Id" = :i'),
            {"i": soporte_id},
        )
        db.commit()
    r = _devolver(soporte_id, lab["tec"], "no viene de un lab")
    assert r.status_code == 409, r.text
    assert "laboratorio" in str(_obj(r)["detail"])

    # Already solved
    otro_ticket = _ticket(lab, "otro")
    assert _escalar(otro_ticket, lab["enc"], tecnico_id=lab["tec"].id).status_code == 201
    resuelto_id = _soporte_de(otro_ticket)["Id"]
    r = client.post(
        f"/api/atenciones/{resuelto_id}/resolver",
        json={"solucion": "listo"},
        headers=_auth(lab["tec"]),
    )
    assert r.status_code == 200, r.text
    assert _devolver(resuelto_id, lab["tec"], "tarde").status_code == 409


def test_devolver_y_volver_a_escalar(lab: Lab) -> None:
    ticket = _ticket(lab, "sin red", con_pc=False)
    assert _escalar(ticket, lab["enc"], tecnico_id=lab["tec"].id).status_code == 201
    primero = _soporte_de(ticket)["Id"]
    assert _devolver(primero, lab["tec"], "revisen el switch").status_code == 200

    r = _escalar(ticket, lab["enc"], tecnico_id=lab["tec"].id, nota="ya revisamos")
    assert r.status_code == 201, r.text
    segundo = _soporte_de(ticket)["Id"]
    assert segundo != primero
    r = client.post(
        f"/api/atenciones/{segundo}/resolver",
        json={"solucion": "cambio de switch"},
        headers=_auth(lab["tec"]),
    )
    assert r.status_code == 200, r.text
    lab_ticket = _lab_ticket(ticket)
    assert (lab_ticket["estado"], lab_ticket["solucion"]) == (
        "resuelto",
        "cambio de switch",
    )
    assert str(lab_ticket["resuelto_por"]) == _perfil(lab["tec"])
    # the history survives the second round
    detalles = cast(Json, lab_ticket["detalles"])
    assert len(cast(list[Json], detalles["devoluciones"])) == 1


def test_devuelto_se_resuelve_en_el_lab_y_cuenta_al_auxiliar(lab: Lab) -> None:
    ticket = _ticket(lab, "tomacorriente suelto", con_pc=False)
    assert _escalar(ticket, lab["aux"], tecnico_id=lab["tec"].id).status_code == 201
    soporte_id = _soporte_de(ticket)["Id"]
    assert _devolver(soporte_id, lab["tec"], "lo arregla mantenimiento").status_code == 200

    r = client.patch(
        f"{API}/atenciones/{ticket}",
        json={"estado": "resuelto", "solucion": "ajustado"},
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 200, r.text

    hoy = datetime.now(LA_PAZ).date().isoformat()
    r = client.get(
        f"{API}/dashboard/operacion",
        params={"desde": hoy, "hasta": hoy},
        headers=_auth(lab["enc"]),
    )
    assert r.status_code == 200, r.text
    auxiliares = cast(list[Json], _obj(r)["auxiliares"])
    fila = next(a for a in auxiliares if a["id"] == _perfil(lab["aux"]))
    assert (fila["registrados"], fila["resueltos"], fila["escaladas"]) == (1, 1, 0)


def test_el_lab_no_borra_ni_inventa_devoluciones(lab: Lab) -> None:
    ticket = _ticket(lab, "mouse", detalles={"devoluciones": [{"motivo": "falso"}]})
    # a new ticket cannot bring its own history
    assert "devoluciones" not in cast(Json, _lab_ticket(ticket)["detalles"])

    assert _escalar(ticket, lab["enc"], tecnico_id=lab["tec"].id).status_code == 201
    soporte_id = _soporte_de(ticket)["Id"]
    assert _devolver(soporte_id, lab["tec"], "motivo real").status_code == 200
    original = cast(Json, _lab_ticket(ticket)["detalles"])["devoluciones"]

    falsas = {"otra": 1, "devoluciones": [{"motivo": "inventado"}]}
    r = client.patch(
        f"{API}/atenciones/{ticket}",
        json={"detalles": falsas},
        headers=_auth(lab["aux"]),
    )
    assert r.status_code == 200, r.text
    r = client.patch(
        f"{API}/atenciones",
        json={"ids": [ticket], "cambios": {"detalles": {"otra": 2}}},
        headers=_auth(lab["enc"]),
    )
    assert r.status_code == 200, r.text
    detalles = cast(Json, _lab_ticket(ticket)["detalles"])
    assert detalles["otra"] == 2
    assert detalles["devoluciones"] == original

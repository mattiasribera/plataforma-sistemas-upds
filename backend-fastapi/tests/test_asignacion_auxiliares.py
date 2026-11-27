"""Auxiliares en turno (odd/tasks/auxiliares-turno.md).

A1 `GET /mi-turno`: the requester's turno of the day (fn_turno_del_dia, so the
Saturday plan counts) with that date's hours, and one block per laboratory:
class now and next (fn_ocupaciones), PCs not operativa, pending baja requests,
objects en custodia and whether today's open/close lab ticket of the turno exists. Read: fn_puede_ver.
"""

import io
import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import text

from app.core.config import settings
from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token

client = TestClient(app)
API = "/api/asignacion"
DOMAIN = "test-asignacion-aux.local"
PREFIX = "ZZAUX-"


def _hoy() -> datetime:
    return datetime.now(ZoneInfo("America/La_Paz"))


def _iso(days: int = 0) -> str:
    return (_hoy().date() + timedelta(days=days)).isoformat()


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
    return r.json()["perfil_id"]


_LABS = "select id from horarios.ambientes where codigo like :p"


def _limpiar() -> None:
    with SessionLocal() as db:
        params = {"p": f"{PREFIX}%"}
        db.execute(
            text(f"delete from horarios.atenciones where ambiente_id in ({_LABS})"),
            params,
        )
        db.execute(
            text("delete from horarios.atenciones where descripcion like :p"), params
        )
        # Delivered objects are protected by a trigger: only this delete runs with
        # triggers off (that also turns off the FK cascades, so nothing else does).
        db.execute(text("set local session_replication_role = replica"))
        db.execute(
            text(
                f"delete from horarios.objetos_perdidos where ambiente_id in ({_LABS})"
            ),
            params,
        )
        db.execute(text("set local session_replication_role = origin"))
        db.execute(
            text(
                "delete from horarios.solicitudes_baja where pc_id in (select id"
                f" from horarios.ambiente_pcs where ambiente_id in ({_LABS}))"
            ),
            params,
        )
        db.execute(
            text("delete from horarios.reportes_turno where novedades like :p"), params
        )
        db.execute(text("delete from horarios.reservas where titulo like :p"), params)
        db.execute(text("delete from horarios.guias where titulo like :p"), params)
        if db.execute(text("select to_regclass('horarios.avisos')")).scalar():
            db.execute(
                text(
                    "delete from horarios.avisos where titulo like '%' || :p"
                    " or titulo like '%Prueba %'"
                ),
                params,
            )
        db.execute(text("delete from horarios.ambientes where codigo like :p"), params)
        db.commit()


@pytest.fixture
def make_usuario() -> Iterator[Callable[[str], Usuario]]:
    created: list[int] = []

    def _make(role: str) -> Usuario:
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
        created.append(usuario.id)
        return usuario

    yield _make

    _limpiar()
    with SessionLocal() as db:
        for uid in created:
            db.execute(
                text("delete from horarios.perfiles where usuario_id = :uid"),
                {"uid": uid},
            )
            db.execute(text('delete from "Usuarios" where "Id" = :uid'), {"uid": uid})
        db.commit()


@pytest.fixture
def horario_m_todo_el_dia() -> Iterator[None]:
    """Shift M covers the whole day (restored afterwards), so "on turno now" holds."""
    with SessionLocal() as db:
        antes = db.execute(
            text(
                "select hora_inicio, hora_fin from horarios.horarios_turno where turno = 'M'"
            )
        ).one()
        db.execute(
            text(
                "update horarios.horarios_turno set hora_inicio = '00:00',"
                " hora_fin = '23:59:59' where turno = 'M'"
            )
        )
        db.commit()
    yield
    with SessionLocal() as db:
        db.execute(
            text(
                "update horarios.horarios_turno set hora_inicio = :i, hora_fin = :f"
                " where turno = 'M'"
            ),
            {"i": antes[0], "f": antes[1]},
        )
        db.commit()


def _en_turno_m(perfil_id: str) -> None:
    with SessionLocal() as db:
        db.execute(
            text(
                "insert into horarios.turnos_programados (perfil_id, turno, desde)"
                " values (cast(:p as uuid), 'M', cast(:d as date))"
            ),
            {"p": perfil_id, "d": _iso(-1)},
        )
        db.commit()


@pytest.fixture
def equipo(make_usuario, horario_m_todo_el_dia) -> dict:
    """An auxiliar on shift M (whole day), an encargado, a jefe, a tecnico, an
    invitado and one test lab with three PCs (operativa, mantenimiento, baja)."""
    aux, enc = make_usuario("Auxiliar"), make_usuario("Encargado")
    jefe, tec, inv = (
        make_usuario("Jefe"),
        make_usuario("Tecnico"),
        make_usuario("Invitado"),
    )
    ids = {"aux_perfil": _perfil_id(aux), "enc_perfil": _perfil_id(enc)}
    _perfil_id(jefe)
    _perfil_id(tec)
    _en_turno_m(ids["aux_perfil"])
    with SessionLocal() as db:
        # Triggers off: a PC "de baja" can only be written through the baja RPCs.
        db.execute(text("set local session_replication_role = replica"))
        lab = db.execute(
            text(
                "insert into horarios.ambientes (codigo, nombre)"
                " values (:c, 'Lab auxiliares') returning id"
            ),
            {"c": f"{PREFIX}{uuid4().hex[:6]}"},
        ).scalar_one()
        pcs = {
            estado: db.execute(
                text(
                    "insert into horarios.ambiente_pcs (ambiente_id, etiqueta, estado,"
                    " orden, motivo_baja) values (:a, :e, :s, :o, 'Prueba')"
                    " returning id"
                ),
                {"a": lab, "e": f"PC-{i + 1:02d}", "s": estado, "o": i},
            ).scalar_one()
            for i, estado in enumerate(("operativa", "mantenimiento", "baja"))
        }
        db.commit()
    return {
        "aux": aux,
        "enc": enc,
        "jefe": jefe,
        "tec": tec,
        "inv": inv,
        "lab": int(lab),
        "pcs": {k: int(v) for k, v in pcs.items()},
        **ids,
    }


def _lab_de(datos: dict, lab_id: int) -> dict:
    return next(b for b in datos["labs"] if b["id"] == lab_id)


# --- A1: mi turno -------------------------------------------------------------------


def test_mi_turno_turno_del_dia_con_horas(equipo) -> None:
    r = client.get(f"{API}/mi-turno", headers=_auth(equipo["aux"]))
    assert r.status_code == 200, r.text
    datos = r.json()
    assert datos["fecha"] == _iso()
    assert datos["turno"]["codigo"] == "M"
    assert datos["turno"]["hora_inicio"] == "00:00"
    assert datos["turno"]["hora_fin"] == "23:59"
    assert datos["turno"]["en_horario"] is True
    assert datos["cierre"] is None


def test_mi_turno_sin_turno_y_permisos(equipo) -> None:
    r = client.get(f"{API}/mi-turno", headers=_auth(equipo["tec"]))
    assert r.status_code == 200, r.text
    assert r.json()["turno"] is None
    assert (
        client.get(f"{API}/mi-turno", headers=_auth(equipo["inv"])).status_code == 403
    )
    assert client.get(f"{API}/mi-turno").status_code == 401


def test_mi_turno_bloques_del_laboratorio(equipo) -> None:
    lab, pcs = equipo["lab"], equipo["pcs"]
    ahora = _hoy()
    with SessionLocal() as db:
        db.execute(
            text(
                "insert into horarios.solicitudes_baja (pc_id, motivo)"
                " values (:pc, 'No enciende')"
            ),
            {"pc": pcs["operativa"]},
        )
        db.execute(
            text(
                "insert into horarios.objetos_perdidos (nombre, ambiente_id, foto_path)"
                " values ('Mochila', :a, 'x/obj.jpg')"
            ),
            {"a": lab},
        )
        reserva = db.execute(
            text(
                "insert into horarios.reservas (tipo_id, titulo)"
                " values (1, :t) returning id"
            ),
            {"t": f"{PREFIX}clase"},
        ).scalar_one()
        # Class now until +20 min, next class from +30 min (none late at night)
        proxima = ahora.hour < 23
        fin_actual = (ahora + timedelta(minutes=20)).strftime("%H:%M")
        horas = [("00:00", fin_actual if proxima else "23:59:58")]
        if proxima:
            horas.append(
                ((ahora + timedelta(minutes=30)).strftime("%H:%M"), "23:59:59")
            )
        for inicio, fin in horas:
            db.execute(
                text(
                    "insert into horarios.reserva_horarios (reserva_id, ambiente_id,"
                    " fecha, hora_inicio, hora_fin) values (:r, :a, cast(:f as date),"
                    " cast(:i as time), cast(:fin as time))"
                ),
                {"r": reserva, "a": lab, "f": _iso(), "i": inicio, "fin": fin},
            )
        db.commit()

    bloque = _lab_de(
        client.get(f"{API}/mi-turno", headers=_auth(equipo["aux"])).json(), lab
    )
    assert bloque["clase_actual"]["titulo"] == f"{PREFIX}clase"
    assert bloque["clase_actual"]["hora_inicio"] == "00:00"
    if proxima:
        assert bloque["proxima_clase"]["titulo"] == f"{PREFIX}clase"
    # PCs de baja are gone for good: only inactiva/mantenimiento are listed
    assert [p["etiqueta"] for p in bloque["pcs_no_operativas"]] == ["PC-02"]
    assert [b["pc_id"] for b in bloque["bajas_pendientes"]] == [pcs["operativa"]]
    assert [o["nombre"] for o in bloque["objetos_en_custodia"]] == ["Mochila"]
    assert "novedades" not in bloque  # removed by 0060_quitar_novedades
    assert bloque["apertura"] is None
    assert bloque["cierre_lab"] is None


def test_mi_turno_apertura_y_cierre_de_hoy(equipo) -> None:
    lab = equipo["lab"]
    h = _auth(equipo["aux"])
    filas = [
        {
            "ambiente_id": lab,
            "pc_id": equipo["pcs"]["operativa"],
            "tipo": "apertura_lab",
            "descripcion": "Apertura de laboratorio",
            "estado": "resuelto",
            "turno": "M",
        }
    ]
    r = client.post(f"{API}/atenciones", json=filas, headers=h)
    assert r.status_code == 201, r.text
    bloque = _lab_de(client.get(f"{API}/mi-turno", headers=h).json(), lab)
    assert bloque["apertura"]["atencion_id"] == r.json()[0]["id"]
    assert bloque["cierre_lab"] is None
    # Another turno's apertura does not count for this turno
    with SessionLocal() as db:
        db.execute(
            text("update horarios.atenciones set turno = 'T' where id = :id"),
            {"id": r.json()[0]["id"]},
        )
        db.commit()
    bloque = _lab_de(client.get(f"{API}/mi-turno", headers=h).json(), lab)
    assert bloque["apertura"] is None


def test_mi_turno_cierre_de_turno_propio(equipo) -> None:
    h = _auth(equipo["aux"])
    body = {"turno": "M", "novedades": f"{PREFIX}cierre", "tareas": []}
    r = client.post(f"{API}/reportes-turno", json=body, headers=h)
    assert r.status_code == 201, r.text
    cierre = client.get(f"{API}/mi-turno", headers=h).json()["cierre"]
    assert cierre == {"id": r.json()["id"], "estado": "pendiente"}


# --- A2: open/close checklist ---------------------------------------------------------
#
# `checklist_items` (tipo apertura/cierre, texto, orden, activo; seeded in Spanish)
# are read with VER and managed by fn_puede_gestionar_auxiliares. A checklist is
# stored once per open/close ticket (its lote): every active item of the tipo is
# answered ok / problema + nota, with the item text kept as a snapshot. A problem
# turns into a pending lab attention of the same lab in one call.


def _items(usuario: Usuario, tipo: str) -> list[dict]:
    r = client.get(
        f"{API}/checklist-items", params={"tipo": tipo}, headers=_auth(usuario)
    )
    assert r.status_code == 200, r.text
    return r.json()


def _ticket_lab(usuario: Usuario, lab: int, pcs: list[int], tipo="apertura_lab") -> int:
    lote = str(uuid4())
    filas = [
        {
            "ambiente_id": lab,
            "pc_id": pc,
            "tipo": tipo,
            "descripcion": "Apertura de laboratorio",
            "estado": "resuelto",
            "turno": "M",
            "lote": lote if len(pcs) > 1 else None,
        }
        for pc in pcs
    ]
    r = client.post(f"{API}/atenciones", json=filas, headers=_auth(usuario))
    assert r.status_code == 201, r.text
    return r.json()[0]["id"]


def _responder(usuario: Usuario, atencion_id: int, items: list[dict], problema=None):
    respuestas = [
        {
            "item_id": it["id"],
            "ok": it["id"] != problema,
            "nota": f"{PREFIX}no funciona" if it["id"] == problema else None,
        }
        for it in items
    ]
    return client.post(
        f"{API}/lab-checklists",
        json={"atencion_id": atencion_id, "respuestas": respuestas},
        headers=_auth(usuario),
    )


def test_checklist_items_sembrados_y_permisos(equipo) -> None:
    apertura = _items(equipo["aux"], "apertura")
    cierre = _items(equipo["tec"], "cierre")
    assert len(apertura) >= 4 and len(cierre) >= 4
    assert all(i["tipo"] == "apertura" and i["activo"] for i in apertura)
    assert any("Luces" in i["texto"] for i in apertura)
    assert any("olvidados" in i["texto"] for i in cierre)

    nuevo = {"tipo": "apertura", "texto": f"{PREFIX}Pizarra limpia", "orden": 999}
    r = client.post(f"{API}/checklist-items", json=nuevo, headers=_auth(equipo["aux"]))
    assert r.status_code == 403
    r = client.post(f"{API}/checklist-items", json=nuevo, headers=_auth(equipo["enc"]))
    assert r.status_code == 201, r.text
    item = r.json()
    try:
        r = client.patch(
            f"{API}/checklist-items/{item['id']}",
            json={"activo": False},
            headers=_auth(equipo["jefe"]),
        )
        assert r.status_code == 200 and r.json()["activo"] is False
        ids = [i["id"] for i in _items(equipo["aux"], "apertura")]
        assert item["id"] not in ids
        r = client.post(
            f"{API}/checklist-items", json=nuevo, headers=_auth(equipo["enc"])
        )
        assert r.status_code == 409
    finally:
        r = client.delete(
            f"{API}/checklist-items/{item['id']}", headers=_auth(equipo["enc"])
        )
        assert r.status_code == 204


def test_checklist_se_guarda_con_el_ticket(equipo) -> None:
    pcs = [equipo["pcs"]["operativa"]]
    atencion = _ticket_lab(equipo["aux"], equipo["lab"], pcs)
    items = _items(equipo["aux"], "apertura")
    r = _responder(equipo["aux"], atencion, items, problema=items[1]["id"])
    assert r.status_code == 201, r.text
    lista = r.json()
    assert lista["tipo"] == "apertura" and lista["ambiente_id"] == equipo["lab"]
    assert lista["turno"] == "M" and lista["fecha"] == _iso()
    assert len(lista["respuestas"]) == len(items)
    problema = next(x for x in lista["respuestas"] if not x["ok"])
    assert problema["texto"] == items[1]["texto"]
    assert problema["nota"] == f"{PREFIX}no funciona"

    # One checklist per ticket
    assert _responder(equipo["aux"], atencion, items).status_code == 409

    # Mi turno shows it on the lab's apertura
    bloque = _lab_de(
        client.get(f"{API}/mi-turno", headers=_auth(equipo["aux"])).json(),
        equipo["lab"],
    )
    assert bloque["apertura"]["checklist"] == {
        "id": lista["id"],
        "ok": len(items) - 1,
        "problemas": 1,
    }


def test_checklist_validaciones(equipo) -> None:
    items = _items(equipo["aux"], "apertura")
    cierre = _items(equipo["aux"], "cierre")
    atencion = _ticket_lab(equipo["aux"], equipo["lab"], [equipo["pcs"]["operativa"]])
    # Every active item must be answered
    assert _responder(equipo["aux"], atencion, items[:-1]).status_code == 422
    # Items of the other tipo do not fit an apertura
    assert _responder(equipo["aux"], atencion, cierre).status_code == 422
    # Only open/close lab tickets carry a checklist
    with SessionLocal() as db:
        otra = db.execute(
            text(
                "insert into horarios.atenciones (ambiente_id, tipo, descripcion, turno)"
                " values (:a, 'docente', 'Prueba checklist', 'M') returning id"
            ),
            {"a": equipo["lab"]},
        ).scalar_one()
        db.commit()
    assert _responder(equipo["aux"], otra, items).status_code == 422
    # Read-only roles cannot answer
    assert _responder(equipo["inv"], atencion, items).status_code == 403


def test_checklist_una_vez_por_lote(equipo) -> None:
    pcs = [equipo["pcs"]["operativa"]]
    with SessionLocal() as db:
        otra_pc = db.execute(
            text(
                "insert into horarios.ambiente_pcs (ambiente_id, etiqueta, orden)"
                " values (:a, 'PC-04', 4) returning id"
            ),
            {"a": equipo["lab"]},
        ).scalar_one()
        db.commit()
    primera = _ticket_lab(equipo["aux"], equipo["lab"], [*pcs, int(otra_pc)])
    items = _items(equipo["aux"], "apertura")
    assert _responder(equipo["aux"], primera, items).status_code == 201
    with SessionLocal() as db:
        segunda = db.execute(
            text(
                "select id from horarios.atenciones where lote ="
                " (select lote from horarios.atenciones where id = :id) and id <> :id"
            ),
            {"id": primera},
        ).scalar_one()
    assert _responder(equipo["aux"], segunda, items).status_code == 409


def test_problema_a_atencion_en_un_toque(equipo) -> None:
    atencion = _ticket_lab(equipo["aux"], equipo["lab"], [equipo["pcs"]["operativa"]])
    items = _items(equipo["aux"], "apertura")
    lista = _responder(equipo["aux"], atencion, items, problema=items[0]["id"]).json()
    problema = next(x for x in lista["respuestas"] if not x["ok"])
    bien = next(x for x in lista["respuestas"] if x["ok"])
    url = f"{API}/lab-checklists/{lista['id']}/respuestas"

    assert (
        client.post(
            f"{url}/{bien['id']}/atencion", headers=_auth(equipo["aux"])
        ).status_code
        == 422
    )
    r = client.post(f"{url}/{problema['id']}/atencion", headers=_auth(equipo["aux"]))
    assert r.status_code == 201, r.text
    creada = r.json()
    assert creada["ambiente_id"] == equipo["lab"]
    assert creada["estado"] == "pendiente" and creada["prioridad"] == 1
    assert creada["turno"] == "M"
    assert items[0]["texto"] in creada["descripcion"]
    assert f"{PREFIX}no funciona" in creada["descripcion"]
    # Twice is refused: the answer already points to its attention
    again = client.post(
        f"{url}/{problema['id']}/atencion", headers=_auth(equipo["aux"])
    )
    assert again.status_code == 409
    leida = client.get(
        f"{API}/lab-checklists/{lista['id']}", headers=_auth(equipo["tec"])
    ).json()
    assert (
        next(x for x in leida["respuestas"] if not x["ok"])["atencion_id"]
        == creada["id"]
    )


def test_cierre_de_turno_resume_el_checklist(equipo) -> None:
    atencion = _ticket_lab(equipo["aux"], equipo["lab"], [equipo["pcs"]["operativa"]])
    items = _items(equipo["aux"], "apertura")
    _responder(equipo["aux"], atencion, items, problema=items[0]["id"])
    body = {"turno": "M", "novedades": f"{PREFIX}cierre", "tareas": []}
    r = client.post(f"{API}/reportes-turno", json=body, headers=_auth(equipo["aux"]))
    assert r.status_code == 201, r.text
    lista = client.get(
        f"{API}/reportes-turno",
        params={"estado": "pendiente"},
        headers=_auth(equipo["enc"]),
    ).json()
    reporte = next(x for x in lista if x["id"] == r.json()["id"])
    resumen = [c for c in reporte["checklists"] if c["ambiente_id"] == equipo["lab"]]
    assert len(resumen) == 1
    assert resumen[0]["tipo"] == "apertura"
    assert resumen[0]["ok"] == len(items) - 1
    assert [p["texto"] for p in resumen[0]["problemas"]] == [items[0]["texto"]]


def test_resumen_de_checklists_del_turno(equipo) -> None:
    atencion = _ticket_lab(equipo["aux"], equipo["lab"], [equipo["pcs"]["operativa"]])
    items = _items(equipo["aux"], "apertura")
    _responder(equipo["aux"], atencion, items)
    h = _auth(equipo["tec"])
    resumen = client.get(
        f"{API}/lab-checklists", params={"turno": "M"}, headers=h
    ).json()
    propio = [c for c in resumen if c["ambiente_id"] == equipo["lab"]]
    assert (
        len(propio) == 1
        and propio[0]["ok"] == len(items)
        and propio[0]["problemas"] == []
    )
    otro = client.get(f"{API}/lab-checklists", params={"turno": "T"}, headers=h).json()
    assert all(c["ambiente_id"] != equipo["lab"] for c in otro)


# --- A3: quick guides -------------------------------------------------------------------
#
# `horarios.guias`: titulo, problema, ordered pasos, categoria = an attention
# tipo, tags, activo, autor and dates; photos with the horarios photo storage
# (folder `guias`). Read: fn_puede_ver; write: fn_puede_gestionar_auxiliares.
# The migration seeds a few starter guides clearly titled "[Ejemplo] ...".


def _png(size: int = 4) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (size, size), (30, 120, 200)).save(buf, "PNG")
    return buf.getvalue()


@pytest.fixture
def fotos_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(settings, "ASIGNACION_DATA_DIR", str(tmp_path))
    return tmp_path / "guias"


def _guia(**cambios) -> dict:
    return {
        "titulo": f"{PREFIX}La impresora no imprime",
        "problema": "La cola de impresión se queda trabada",
        "pasos": ["Revisar que tenga papel", "Reiniciar el servicio de cola"],
        "categoria": "correctivo",
        "tags": ["impresora", "cola"],
        **cambios,
    }


def test_guias_de_ejemplo_sembradas(equipo) -> None:
    r = client.get(f"{API}/guias", headers=_auth(equipo["aux"]))
    assert r.status_code == 200, r.text
    ejemplos = [g for g in r.json() if g["titulo"].startswith("[Ejemplo]")]
    assert 4 <= len(ejemplos) <= 6
    assert all(g["pasos"] and g["activo"] for g in ejemplos)
    assert client.get(f"{API}/guias", headers=_auth(equipo["inv"])).status_code == 403


def test_guias_crud_y_permisos(equipo) -> None:
    r = client.post(f"{API}/guias", json=_guia(), headers=_auth(equipo["aux"]))
    assert r.status_code == 403
    r = client.post(f"{API}/guias", json=_guia(), headers=_auth(equipo["enc"]))
    assert r.status_code == 201, r.text
    guia = r.json()
    assert guia["pasos"] == ["Revisar que tenga papel", "Reiniciar el servicio de cola"]
    assert guia["autor"] == "Prueba Encargado"
    assert guia["fotos"] == []

    cambio = _guia(pasos=["Uno", "Dos", "Tres"], activo=False)
    r = client.put(
        f"{API}/guias/{guia['id']}", json=cambio, headers=_auth(equipo["jefe"])
    )
    assert r.status_code == 200, r.text
    assert r.json()["pasos"] == ["Uno", "Dos", "Tres"] and r.json()["activo"] is False
    # Inactive guides are hidden unless asked for
    ids = [
        g["id"] for g in client.get(f"{API}/guias", headers=_auth(equipo["aux"])).json()
    ]
    assert guia["id"] not in ids
    todas = client.get(
        f"{API}/guias", params={"activas": False}, headers=_auth(equipo["enc"])
    ).json()
    assert guia["id"] in [g["id"] for g in todas]

    assert (
        client.delete(
            f"{API}/guias/{guia['id']}", headers=_auth(equipo["aux"])
        ).status_code
        == 403
    )
    assert (
        client.delete(
            f"{API}/guias/{guia['id']}", headers=_auth(equipo["enc"])
        ).status_code
        == 204
    )
    assert (
        client.get(
            f"{API}/guias/{guia['id']}", headers=_auth(equipo["aux"])
        ).status_code
        == 404
    )


@pytest.mark.parametrize(
    "cambios",
    [
        {"pasos": []},
        {"pasos": ["  "]},
        {"categoria": "cualquiera"},
        {"titulo": "x"},
    ],
)
def test_guias_validacion(equipo, cambios) -> None:
    r = client.post(f"{API}/guias", json=_guia(**cambios), headers=_auth(equipo["enc"]))
    assert r.status_code == 422, r.text


def test_guias_busqueda_y_categoria(equipo) -> None:
    h = _auth(equipo["enc"])
    client.post(f"{API}/guias", json=_guia(), headers=h)
    client.post(
        f"{API}/guias",
        json=_guia(
            titulo=f"{PREFIX}Proyector sin señal",
            problema="No se ve la imagen",
            pasos=["Elegir la entrada HDMI"],
            categoria="docente",
            tags=["proyector"],
        ),
        headers=h,
    )

    def titulos(**params) -> list[str]:
        r = client.get(f"{API}/guias", params=params, headers=_auth(equipo["aux"]))
        assert r.status_code == 200, r.text
        return [g["titulo"] for g in r.json() if g["titulo"].startswith(PREFIX)]

    # Text in a step, accents ignored, and tags are searched
    assert titulos(q="REINICIAR el servicio") == [f"{PREFIX}La impresora no imprime"]
    assert titulos(q="senal") == [f"{PREFIX}Proyector sin señal"]
    assert titulos(q="proyector") == [f"{PREFIX}Proyector sin señal"]
    assert titulos(categoria="correctivo") == [f"{PREFIX}La impresora no imprime"]


def test_guias_fotos(equipo, fotos_dir) -> None:
    h = _auth(equipo["enc"])
    guia = client.post(f"{API}/guias", json=_guia(), headers=h).json()
    url = f"{API}/guias/{guia['id']}/fotos"
    archivo = {"foto": ("paso.png", _png(), "image/png")}
    assert (
        client.post(url, files=archivo, headers=_auth(equipo["aux"])).status_code == 403
    )
    r = client.post(url, files=archivo, headers=h)
    assert r.status_code == 201, r.text
    foto = r.json()["fotos"][0]
    assert len(list(fotos_dir.rglob("*.webp"))) == 1

    r = client.get(f"{url}/{foto['id']}", headers=_auth(equipo["tec"]))
    assert r.status_code == 200 and r.headers["content-type"] == "image/webp"

    assert client.delete(f"{url}/{foto['id']}", headers=h).status_code == 204
    assert list(fotos_dir.rglob("*.webp")) == []
    # Deleting the guide removes its photos too
    client.post(url, files=archivo, headers=h)
    assert client.delete(f"{API}/guias/{guia['id']}", headers=h).status_code == 204
    assert list(fotos_dir.rglob("*.webp")) == []


# --- A4: in-app alerts ------------------------------------------------------------------
#
# `horarios.avisos` (destinatario perfil, tipo, titulo, enlace, leido, creado_en)
# written by DB triggers, so every path (API, RPCs) alerts:
# - an attention flagged `urgente` -> auxiliares/encargados on turno now + Jefe;
# - a new solicitud de baja -> Jefe and Encargado;
# - a cierre de turno waiting for validation -> Jefe and Encargado;
# The author of the event is never alerted. Each user reads and marks only
# their own avisos (fn_puede_ver).


def _avisos(usuario: Usuario, **params) -> list[dict]:
    r = client.get(f"{API}/avisos", params=params, headers=_auth(usuario))
    assert r.status_code == 200, r.text
    return r.json()


def _tipos(usuario: Usuario) -> list[str]:
    return [a["tipo"] for a in _avisos(usuario)]


def _atencion_urgente(usuario: Usuario, lab: int, pcs: list[int | None], urgente=True):
    lote = str(uuid4()) if len(pcs) > 1 else None
    filas = [
        {
            "ambiente_id": lab,
            "pc_id": pc,
            "tipo": "docente",
            "descripcion": f"{PREFIX}el proyector no enciende",
            "estado": "pendiente",
            "urgente": urgente,
            "lote": lote,
        }
        for pc in pcs
    ]
    r = client.post(f"{API}/atenciones", json=filas, headers=_auth(usuario))
    assert r.status_code == 201, r.text
    return r.json()


def test_aviso_atencion_urgente_a_quien_esta_en_turno_y_jefe(equipo) -> None:
    _atencion_urgente(equipo["tec"], equipo["lab"], [None], urgente=False)
    assert _tipos(equipo["aux"]) == []

    _atencion_urgente(equipo["tec"], equipo["lab"], [equipo["pcs"]["operativa"], None])
    aux = _avisos(equipo["aux"])
    assert [a["tipo"] for a in aux] == ["atencion_urgente"]
    assert aux[0]["enlace"] == f"/atenciones?lab={equipo['lab']}"
    assert "proyector" in aux[0]["titulo"] and aux[0]["leido"] is False
    assert _tipos(equipo["jefe"]) == ["atencion_urgente"]
    # Not on turno, and the author: nothing
    assert _tipos(equipo["enc"]) == []
    assert _tipos(equipo["tec"]) == []


def test_aviso_urgente_al_marcarla_despues(equipo) -> None:
    creada = _atencion_urgente(equipo["tec"], equipo["lab"], [None], urgente=False)
    r = client.patch(
        f"{API}/atenciones/{creada[0]['id']}",
        json={"urgente": True},
        headers=_auth(equipo["tec"]),
    )
    assert r.status_code == 200, r.text
    assert _tipos(equipo["aux"]) == ["atencion_urgente"]


def test_aviso_solicitud_de_baja_a_jefe_y_encargado(equipo) -> None:
    body = [{"pc_id": equipo["pcs"]["operativa"], "motivo": f"{PREFIX}no enciende"}]
    r = client.post(f"{API}/solicitudes-baja", json=body, headers=_auth(equipo["aux"]))
    assert r.status_code == 201, r.text
    assert _tipos(equipo["enc"]) == ["solicitud_baja"]
    assert _tipos(equipo["jefe"]) == ["solicitud_baja"]
    assert _tipos(equipo["aux"]) == []
    assert _avisos(equipo["enc"])[0]["enlace"] == f"/atenciones?lab={equipo['lab']}"


def test_aviso_cierre_por_validar(equipo) -> None:
    body = {"turno": "M", "novedades": f"{PREFIX}cierre", "tareas": []}
    r = client.post(f"{API}/reportes-turno", json=body, headers=_auth(equipo["aux"]))
    assert r.status_code == 201, r.text
    enc = _avisos(equipo["enc"])
    assert [a["tipo"] for a in enc] == ["cierre_pendiente"]
    assert enc[0]["enlace"] == "/cierres"
    assert _tipos(equipo["jefe"]) == ["cierre_pendiente"]
    assert _tipos(equipo["aux"]) == []


def test_avisos_conteo_y_marcar_leidos(equipo) -> None:
    _atencion_urgente(equipo["tec"], equipo["lab"], [None])
    _atencion_urgente(equipo["tec"], equipo["lab"], [None])
    h = _auth(equipo["aux"])
    assert client.get(f"{API}/avisos/conteo", headers=h).json() == {"no_leidos": 2}
    primero = _avisos(equipo["aux"])[0]
    # Someone else's aviso cannot be marked
    otro = client.post(
        f"{API}/avisos/{primero['id']}/leido", headers=_auth(equipo["jefe"])
    )
    assert otro.status_code == 404
    r = client.post(f"{API}/avisos/{primero['id']}/leido", headers=h)
    assert r.status_code == 200 and r.json()["leido"] is True
    assert client.get(f"{API}/avisos/conteo", headers=h).json() == {"no_leidos": 1}
    assert len(_avisos(equipo["aux"], solo_no_leidos=True)) == 1
    r = client.post(f"{API}/avisos/leer-todos", headers=h)
    assert r.status_code == 200 and r.json() == {"marcados": 1}
    assert client.get(f"{API}/avisos/conteo", headers=h).json() == {"no_leidos": 0}
    assert (
        client.get(f"{API}/avisos/conteo", headers=_auth(equipo["inv"])).status_code
        == 403
    )

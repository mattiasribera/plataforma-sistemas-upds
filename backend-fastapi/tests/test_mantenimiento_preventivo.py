"""B5: preventive maintenance plans (migration 0057).

- plans for a laboratorio (module `laboratorios`) or an office activo (`inventario`);
- semáforo by days left (La Paz): verde > 7, amarillo 0..7, rojo < 0;
- trg_atenciones_mantenimiento: a resolved lab `preventivo` ticket records one registro
  per active plan of its lab (idempotent per ticket and per lote);
- manual registros (asset ficha) shown in the asset timeline;
- fn_avisar_mantenimiento_vencido: one aviso per plan and due date, re-armed by a registro.
"""

from collections.abc import Iterator
from typing import cast
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import text

from app.db.base import SessionLocal
from tests.activos_util import Entorno, client
from tests.ocupacion_util import Escenario, ejecutar

API = "/api/asignacion/mantenimiento"


def _uno(sql: str, **params: object) -> object:
    with SessionLocal() as db:
        dato = cast(object, db.execute(text(sql), params).scalar())
        db.commit()
    return dato


def _filas(sql: str, **params: object) -> list[dict[str, object]]:
    with SessionLocal() as db:
        return [dict(f) for f in db.execute(text(sql), params).mappings()]


def _json(r: httpx.Response) -> dict[str, object]:
    return cast(dict[str, object], r.json())


class Caso:
    """Labs, users and assets of one test; removes plans' avisos at the end."""

    def __init__(self) -> None:
        self.esc: Escenario = Escenario("ZZMP-")
        self.entorno: Entorno = Entorno()
        self._area: int | None = None
        self.usuarios: dict[str, dict[str, str]] = {}
        self.ids: dict[str, int] = {}

    def auth(self, role: str) -> dict[str, str]:
        if role not in self.usuarios:
            u = self.esc.usuario(role)
            self.ids[role] = u.id
            self.usuarios[role] = self.esc.auth(u)
            # The perfil is created on the first asignacion request
            assert client.get("/api/asignacion/me", headers=self.usuarios[role]).status_code == 200
        return self.usuarios[role]

    def activo(self) -> int:
        if self._area is None:
            self._area = self.entorno.area("Mantenimiento")
        return cast(
            int,
            _uno(
                "insert into horarios.activos (codigo_activo, tipo, area_id)"
                + " values (:c, 'impresora', :a) returning id",
                c=f"ZZACT-MP-{uuid4().hex[:6]}",
                a=self._area,
            ),
        )

    def limpiar(self) -> None:
        ejecutar(
            """
            delete from horarios.avisos where tipo = 'mantenimiento_vencido'
               and enlace in (select '/mantenimiento?plan=' || p.id
                                from horarios.mantenimiento_planes p
                                left join horarios.ambientes am on am.id = p.ambiente_id
                                left join horarios.activos ac on ac.id = p.activo_id
                               where am.codigo like :p or ac.codigo_activo like 'ZZACT-MP-%')
            """,
            p=f"{self.esc.prefijo}%",
        )
        self.esc.limpiar()
        self.entorno.limpiar()


@pytest.fixture
def c() -> Iterator[Caso]:
    caso = Caso()
    yield caso
    caso.limpiar()


def _plan_lab(c: Caso, lab: int, frecuencia: int = 30, **extra: object) -> dict[str, object]:
    r = client.post(
        f"{API}/planes",
        json={
            "objetivo": "laboratorio",
            "ambiente_id": lab,
            "titulo": "Limpieza de equipos",
            "frecuencia_dias": frecuencia,
            **extra,
        },
        headers=c.auth("Encargado"),
    )
    assert r.status_code == 201, r.text
    return _json(r)


def _ticket(lab: int, estado: str, tipo: str = "preventivo", lote: str | None = None) -> int:
    return cast(
        int,
        _uno(
            """
            insert into horarios.atenciones (ambiente_id, tipo, estado, descripcion, turno, lote)
            values (:lab, :tipo, :estado, 'Mantenimiento de prueba', 'M', cast(:lote as uuid))
            returning id
            """,
            lab=lab,
            tipo=tipo,
            estado=estado,
            lote=lote,
        ),
    )


def _registros(plan_id: object) -> list[dict[str, object]]:
    return _filas(
        "select atencion_id, usuario_id, notas from horarios.mantenimiento_registros"
        + " where plan_id = :p order by id",
        p=plan_id,
    )


def _registrar_hace(plan_id: object, dias: int) -> None:
    ejecutar(
        "insert into horarios.mantenimiento_registros (plan_id, realizado_en)"
        + " values (:p, now() - make_interval(days => :d))",
        p=plan_id,
        d=dias,
    )


def _avisar() -> int:
    return cast(int, _uno("select horarios.fn_avisar_mantenimiento_vencido()"))


def _avisos(plan_id: object, solo_no_leidos: bool = False) -> list[str]:
    filas = _filas(
        "select cast(destinatario_id as text) as d from horarios.avisos"
        + " where tipo = 'mantenimiento_vencido' and enlace = :e"
        + " and (not :solo or not leido) order by 1",
        e=f"/mantenimiento?plan={plan_id}",
        solo=solo_no_leidos,
    )
    return [cast(str, f["d"]) for f in filas]


# --- semáforo -------------------------------------------------------------------------


def test_semaforo_edges() -> None:
    fila = _filas(
        """
        select horarios.fn_mantenimiento_semaforo(8) as ocho,
               horarios.fn_mantenimiento_semaforo(7) as siete,
               horarios.fn_mantenimiento_semaforo(0) as cero,
               horarios.fn_mantenimiento_semaforo(-1) as menos_uno,
               horarios.fn_mantenimiento_proximo(
                 timestamptz '2026-01-10 02:00+00', null, 7) as por_la_paz,
               horarios.fn_mantenimiento_proximo(
                 null, timestamptz '2026-01-10 12:00+00', 30) as sin_registros
        """
    )[0]
    assert fila["ocho"] == "verde"
    assert fila["siete"] == "amarillo"
    assert fila["cero"] == "amarillo"
    assert fila["menos_uno"] == "rojo"
    # 02:00 UTC is still 9 January in La Paz
    assert str(fila["por_la_paz"]) == "2026-01-16"
    assert str(fila["sin_registros"]) == "2026-02-09"


def test_plan_semaforo_from_registros(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    plan = _plan_lab(c, lab, frecuencia=10)
    assert plan["ultimo_en"] is None
    assert plan["dias_restantes"] == 10
    assert plan["dias_desde"] is None
    assert plan["semaforo"] == "verde"
    casos = {2: "verde", 3: "amarillo", 10: "amarillo", 11: "rojo"}
    for hace, color in casos.items():
        ejecutar("delete from horarios.mantenimiento_registros where plan_id = :p", p=plan["id"])
        _registrar_hace(plan["id"], hace)
        r = client.get(f"{API}/planes/{plan['id']}", headers=c.auth("Encargado"))
        assert r.status_code == 200
        datos = _json(r)
        assert datos["dias_desde"] == hace
        assert datos["dias_restantes"] == 10 - hace
        assert datos["semaforo"] == color, hace


# --- CRUD, validation, permissions -------------------------------------------------------


def test_crud_lab_plan(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    plan = _plan_lab(c, lab, descripcion="  Soplar polvo  ")
    assert plan["objetivo"] == "laboratorio"
    assert plan["ambiente_codigo"] == c.esc.nombre("LAB")
    assert plan["descripcion"] == "Soplar polvo"
    assert plan["creado_por"] == c.ids["Encargado"]
    assert plan["activo"] is True

    enc = c.auth("Encargado")
    r = client.put(
        f"{API}/planes/{plan['id']}",
        json={
            "objetivo": "laboratorio",
            "ambiente_id": lab,
            "titulo": "Limpieza mensual",
            "frecuencia_dias": 31,
            "activo": False,
        },
        headers=enc,
    )
    assert r.status_code == 200, r.text
    assert _json(r)["titulo"] == "Limpieza mensual"
    assert _json(r)["activo"] is False

    r = client.get(f"{API}/planes", params={"ambiente_id": lab}, headers=enc)
    assert [p["id"] for p in cast(list[dict[str, object]], r.json())] == [plan["id"]]
    r = client.get(f"{API}/planes", params={"ambiente_id": lab, "activo": True}, headers=enc)
    assert r.json() == []

    assert client.delete(f"{API}/planes/{plan['id']}", headers=enc).status_code == 204
    assert client.get(f"{API}/planes/{plan['id']}", headers=enc).status_code == 404


@pytest.mark.parametrize(
    "cambio",
    [
        {"titulo": "x"},
        {"titulo": "a" * 121},
        {"frecuencia_dias": 0},
        {"frecuencia_dias": 731},
        {"descripcion": "d" * 501},
        {"activo_id": 1},
        {"ambiente_id": None},
        {"otro": 1},
    ],
)
def test_plan_validation(c: Caso, cambio: dict[str, object]) -> None:
    lab = c.esc.lab("LAB")
    cuerpo: dict[str, object] = {
        "objetivo": "laboratorio",
        "ambiente_id": lab,
        "titulo": "Limpieza",
        "frecuencia_dias": 7,
        **cambio,
    }
    r = client.post(f"{API}/planes", json=cuerpo, headers=c.auth("Encargado"))
    assert r.status_code == 422, r.text


def test_unknown_target_is_422(c: Caso) -> None:
    r = client.post(
        f"{API}/planes",
        json={"objetivo": "laboratorio", "ambiente_id": 999999999, "titulo": "Limpieza",
              "frecuencia_dias": 7},
        headers=c.auth("Encargado"),
    )
    assert r.status_code == 422
    detalle = cast(dict[str, object], _json(r)["detail"])
    assert "laboratorio" in str(detalle["message"]).lower()
    r = client.post(
        f"{API}/planes",
        json={"objetivo": "activo", "activo_id": 999999999, "titulo": "Limpieza",
              "frecuencia_dias": 7},
        headers=c.auth("Tecnico"),
    )
    assert r.status_code == 422


def test_permissions_by_objetivo(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    activo = c.activo()
    plan_lab = _plan_lab(c, lab)
    tecnico = c.auth("Tecnico")
    auxiliar = c.auth("Auxiliar")
    encargado = c.auth("Encargado")
    plan_activo = {"objetivo": "activo", "activo_id": activo, "titulo": "Revisión de tóner",
                   "frecuencia_dias": 90}

    # Lab plans: laboratorios editar (Encargado); Auxiliar and Técnico only read
    cuerpo_lab = {"objetivo": "laboratorio", "ambiente_id": lab, "titulo": "Otro",
                  "frecuencia_dias": 7}
    assert client.post(f"{API}/planes", json=cuerpo_lab, headers=auxiliar).status_code == 403
    assert client.post(f"{API}/planes", json=cuerpo_lab, headers=tecnico).status_code == 403
    assert client.get(f"{API}/planes/{plan_lab['id']}", headers=auxiliar).status_code == 200
    r = client.post(f"{API}/planes/{plan_lab['id']}/registros", json={}, headers=auxiliar)
    assert r.status_code == 403

    # Asset plans: inventario editar (Técnico); the Encargado has no inventario
    assert client.post(f"{API}/planes", json=plan_activo, headers=encargado).status_code == 403
    r = client.post(f"{API}/planes", json=plan_activo, headers=tecnico)
    assert r.status_code == 201, r.text
    creado = _json(r)
    assert creado["activo_codigo"]
    assert client.get(f"{API}/planes/{creado['id']}", headers=encargado).status_code == 403
    r = client.get(f"{API}/planes", params={"objetivo": "activo"}, headers=encargado)
    assert r.status_code == 403

    # Without objetivo the list keeps only what the reader may see
    r = client.get(f"{API}/planes", headers=encargado)
    assert r.status_code == 200
    assert {p["objetivo"] for p in cast(list[dict[str, object]], r.json())} <= {"laboratorio"}
    ids_tecnico = {p["id"] for p in cast(list[dict[str, object]],
                                          client.get(f"{API}/planes", headers=tecnico).json())}
    assert {plan_lab["id"], creado["id"]} <= ids_tecnico

    # A Técnico cannot move an asset plan to a lab (needs laboratorios editar)
    r = client.put(
        f"{API}/planes/{creado['id']}",
        json={**cuerpo_lab, "titulo": "Movido"},
        headers=tecnico,
    )
    assert r.status_code == 403


# --- auto-registration from preventivo tickets ------------------------------------------


def test_preventivo_created_resolved_registers_active_plans_of_its_lab(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    otro = c.esc.lab("OTRO")
    activo = _plan_lab(c, lab)
    inactivo = _plan_lab(c, lab, activo=False)
    ajeno = _plan_lab(c, otro)

    ticket = _ticket(lab, "resuelto")
    assert [r["atencion_id"] for r in _registros(activo["id"])] == [ticket]
    assert _registros(inactivo["id"]) == []
    assert _registros(ajeno["id"]) == []
    r = client.get(f"{API}/planes/{activo['id']}", headers=c.auth("Encargado"))
    assert _json(r)["ultimo_en"] is not None
    assert _json(r)["dias_desde"] == 0
    assert _json(r)["dias_restantes"] == 30

    # Other ticket types never register
    _ = _ticket(lab, "resuelto", tipo="correctivo")
    assert len(_registros(activo["id"])) == 1


def test_preventivo_transition_to_resolved_is_idempotent(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    plan = _plan_lab(c, lab)
    ticket = _ticket(lab, "pendiente")
    assert _registros(plan["id"]) == []
    ejecutar("update horarios.atenciones set estado = 'resuelto' where id = :t", t=ticket)
    assert [r["atencion_id"] for r in _registros(plan["id"])] == [ticket]
    ejecutar("update horarios.atenciones set estado = 'en_proceso' where id = :t", t=ticket)
    ejecutar("update horarios.atenciones set estado = 'resuelto' where id = :t", t=ticket)
    assert len(_registros(plan["id"])) == 1


def test_preventivo_lote_counts_once(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    plan = _plan_lab(c, lab)
    lote = str(uuid4())
    primero = _ticket(lab, "resuelto", lote=lote)
    _ = _ticket(lab, "resuelto", lote=lote)
    assert [r["atencion_id"] for r in _registros(plan["id"])] == [primero]


# --- manual registros and the asset timeline ----------------------------------------------


def test_manual_registro_on_asset_shows_in_timeline(c: Caso) -> None:
    activo = c.activo()
    tecnico = c.auth("Tecnico")
    r = client.post(
        f"{API}/planes",
        json={"objetivo": "activo", "activo_id": activo, "titulo": "Limpieza de cabezal",
              "frecuencia_dias": 60},
        headers=tecnico,
    )
    plan = _json(r)
    r = client.post(
        f"{API}/planes/{plan['id']}/registros", json={"notas": "  Cabezal limpio  "},
        headers=tecnico,
    )
    assert r.status_code == 201, r.text
    assert _json(r)["notas"] == "Cabezal limpio"
    r = client.get(f"{API}/planes/{plan['id']}/registros", headers=tecnico)
    registros = cast(list[dict[str, object]], r.json())
    assert len(registros) == 1
    assert registros[0]["usuario_id"] == c.ids["Tecnico"]
    assert registros[0]["usuario"]
    r = client.get(f"{API}/planes/{plan['id']}", headers=tecnico)
    assert _json(r)["dias_desde"] == 0

    r = client.get(f"/api/asignacion/activos/{activo}/historial", headers=tecnico)
    assert r.status_code == 200
    items = cast(list[dict[str, object]], _json(r)["items"])
    mant = [i for i in items if i["tipo"] == "mantenimiento"]
    assert len(mant) == 1
    assert mant[0]["titulo"] == "Limpieza de cabezal"
    assert mant[0]["detalle"] == "Cabezal limpio"
    assert mant[0]["por"]

    r = client.post(
        f"{API}/planes/{plan['id']}/registros", json={"notas": "n" * 501}, headers=tecnico
    )
    assert r.status_code == 422


# --- aviso mantenimiento_vencido ------------------------------------------------------------


def test_aviso_once_per_due_date_and_rearmed_by_a_registro(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    encargado = c.auth("Encargado")
    plan = _plan_lab(c, lab, frecuencia=7)
    _registrar_hace(plan["id"], 10)  # due 3 days ago
    esperados = sorted(
        cast(
            list[str],
            [
                f["d"]
                for f in _filas(
                    "select distinct cast(d as text) as d"
                    + " from unnest(horarios.fn_perfiles_con_rol('{encargado,admin}')) d"
                )
            ],
        )
    )
    # Read path: the bell of the test encargado runs the check
    r = client.get("/api/asignacion/avisos", headers=encargado)
    assert r.status_code == 200
    propios = [a for a in cast(list[dict[str, object]], r.json())
               if a["tipo"] == "mantenimiento_vencido"
               and a["enlace"] == f"/mantenimiento?plan={plan['id']}"]
    assert len(propios) == 1
    assert "Limpieza de equipos" in str(propios[0]["titulo"])
    assert _avisos(plan["id"]) == esperados
    assert _avisar() == 0  # same due date: nothing new

    # A new registro moves the due date: earlier avisos are read, nothing is due
    _registrar_hace(plan["id"], 1)
    assert _avisos(plan["id"], solo_no_leidos=True) == []
    assert _avisar() == 0
    # ... and a later overdue date warns again
    ejecutar("delete from horarios.mantenimiento_registros where plan_id = :p", p=plan["id"])
    _registrar_hace(plan["id"], 9)
    assert _avisar() >= len(esperados)
    assert _avisos(plan["id"], solo_no_leidos=True) == esperados


def test_aviso_for_asset_plan_goes_to_jefes_and_creator(c: Caso) -> None:
    activo = c.activo()
    tecnico = c.auth("Tecnico")
    r = client.post(
        f"{API}/planes",
        json={"objetivo": "activo", "activo_id": activo, "titulo": "Revisión UPS",
              "frecuencia_dias": 5},
        headers=tecnico,
    )
    plan = _json(r)
    _registrar_hace(plan["id"], 6)
    assert _avisar() > 0
    creador = cast(
        str,
        _uno("select cast(id as text) from horarios.perfiles where usuario_id = :u",
             u=c.ids["Tecnico"]),
    )
    jefes = {
        cast(str, f["d"])
        for f in _filas(
            "select cast(d as text) as d from unnest(horarios.fn_perfiles_con_rol('{admin}')) d"
        )
    }
    assert set(_avisos(plan["id"])) == jefes | {creador}


def test_inactive_plans_never_warn(c: Caso) -> None:
    lab = c.esc.lab("LAB")
    plan = _plan_lab(c, lab, frecuencia=1, activo=False)
    _registrar_hace(plan["id"], 5)
    _ = _avisar()
    assert _avisos(plan["id"]) == []

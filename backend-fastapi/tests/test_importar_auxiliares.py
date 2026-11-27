"""Supabase auxiliares backup → horarios importer, plus the alias name matcher.

Every test runs inside one rolled-back transaction that starts without any
supabase:* mapping, so a database that already ran the real import behaves
like a first import. The backup is a tiny synthetic directory (one JSON per
table) written to tmp_path; the target rows
it must be merged with (ambiente, PC, docente, materia, carrera, software, a
Usuarios account) are seeded with names no real row uses.
"""

import json
from collections.abc import Iterator
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Connection, text

from app.db.base import engine
from app.services.importar_auxiliares import (
    ARCHIVOS_FECHAS,
    Reglas,
    importar,
)
from app.services.migracion_soporte import Personas, nombres_compatibles

LUNES = date(2031, 3, 3)  # a Monday far from real data
SABADO = LUNES + timedelta(days=5)

U_AUX = "11111111-1111-4111-8111-111111111111"
U_DUP = "22222222-2222-4222-8222-222222222222"
U_PRUEBA = "33333333-3333-4333-8333-333333333333"
U_CUENTA = "44444444-4444-4444-8444-444444444444"
U_ENC = "55555555-5555-4555-8555-555555555555"
U_VISITA = "66666666-6666-4666-8666-666666666666"

REGLAS = Reglas(
    omitir={"zimp prueba": "perfil_de_prueba"},
    fusionar={"zimp aux dup": "zimp aux uno"},
    cuentas=frozenset({"zimp carla cuenta larga"}),
)


@pytest.fixture
def conn() -> Iterator[Connection]:
    with engine.connect() as c:
        tx = c.begin()
        try:
            # A database that already went through the real import keeps its
            # supabase:* mappings, and the synthetic backup reuses small source
            # ids (1, 10, 92...). Inside this rolled-back transaction the
            # mappings are dropped so the run starts as a first import and the
            # counts below only see the synthetic rows.
            c.execute(text("delete from horarios.migracion_origen where origen like 'supabase:%'"))
            yield c
        finally:
            tx.rollback()


def _uno(c: Connection, sql: str, /, **p: Any) -> Any:
    return c.execute(text(sql), p).scalar_one()


def _contar(c: Connection, sql: str, /, **p: Any) -> int:
    return int(_uno(c, sql, **p))


@pytest.fixture
def destino(conn: Connection) -> dict[str, Any]:
    """Rows that already exist in Soporte and must be reused, not duplicated."""
    amb = int(
        _uno(conn, "insert into horarios.ambientes (codigo, nombre) values ('ZIMP-01', 'Z') returning id")
    )
    pc = int(
        _uno(
            conn,
            "insert into horarios.ambiente_pcs (ambiente_id, etiqueta) values (:a, 'ZPC-1') returning id",
            a=amb,
        )
    )
    docente = int(
        _uno(
            conn,
            "insert into horarios.docentes (nombres, apellidos) values ('Zimp', 'Docente Uno') returning id",
        )
    )
    materia = int(_uno(conn, "insert into horarios.materias (nombre) values ('Zimp Materia') returning id"))
    carrera = int(_uno(conn, "insert into horarios.carreras (nombre) values ('Zimp Carrera') returning id"))
    software = int(_uno(conn, "insert into horarios.software (nombre) values ('Zimp Soft') returning id"))
    usuario = int(
        _uno(
            conn,
            'insert into "Usuarios" ("Email","DisplayName","Role","EstadoActual",'
            '"CanViewDashboard","CreatedAt","UpdatedAt") values '
            "('zimp.cuenta@upds.test', 'Zimp Carla Cuenta', 'Tecnico', 'Disponible', false, now(), now()) "
            'returning "Id"',
        )
    )
    return {
        "amb": amb,
        "pc": pc,
        "docente": docente,
        "materia": materia,
        "carrera": carrera,
        "software": software,
        "usuario": usuario,
    }


def _perfil(uid: str, nombre: str, rol: str, activo: bool = True) -> dict[str, Any]:
    return {
        "id": uid,
        "nombre_completo": nombre,
        "correo": f"{uid[:4]}@zimp.test",
        "rol": rol,
        "activo": activo,
        "turno_habitual": None,
        "sabado_rotativo": True,
        "cuenta_completa": True,
        "creado_en": "2031-01-01T12:00:00+00:00",
    }


def _dia(n: int) -> str:
    return (LUNES + timedelta(days=n)).isoformat()


def _backup(directorio: Path, con_fechas: bool) -> Path:
    tablas: dict[str, list[dict[str, Any]]] = {
        "perfiles": [
            _perfil(U_AUX, "Zimp Aux Uno", "auxiliar"),
            _perfil(U_DUP, "Zimp Aux Dup", "admin"),
            _perfil(U_PRUEBA, "Zimp Prueba", "admin"),
            _perfil(U_CUENTA, "Zimp Carla Cuenta Larga", "admin"),
            _perfil(U_ENC, "Zimp Enc", "encargado"),
        ],
        "ambientes": [
            {"id": 1, "codigo": "ZIMP-01", "nombre": "Z", "tipo": "laboratorio", "capacidad": 30,
             "tipo_equipo": None, "ubicacion": None, "estado": "activo", "color": "#2563eb", "orden": 1},
            {"id": 2, "codigo": "ZIMP-99", "nombre": "Z baja", "tipo": "laboratorio", "capacidad": 0,
             "tipo_equipo": None, "ubicacion": None, "estado": "baja", "color": "#2563eb", "orden": 99},
        ],
        "ambiente_pcs": [
            {"id": 50, "ambiente_id": 1, "etiqueta": "ZPC-1", "estado": "operativa"},
            {"id": 51, "ambiente_id": 1, "etiqueta": "ZPC-FANTASMA", "estado": "operativa"},
        ],
        "docentes": [
            {"id": 900, "nombres": "Zimp", "apellidos": "Docente  Uno", "carnet": None, "telefono": None,
             "correo": None, "activo": True},
            {"id": 901, "nombres": "Zimp", "apellidos": "Docente Nuevo", "carnet": None, "telefono": None,
             "correo": None, "activo": True},
        ],
        "materias": [
            {"id": 700, "nombre": "ZIMP MATERIA", "sigla": None, "requiere_laboratorio": True, "activo": True},
            {"id": 701, "nombre": "Zimp Materia Nueva", "sigla": None, "requiere_laboratorio": True,
             "activo": True},
        ],
        "carreras": [
            {"id": 600, "nombre": "Zimp Carrera", "sigla": None, "color": "#64748b", "activo": True},
        ],
        "feriados": [{"fecha": "2031-12-31", "descripcion": "Zimp feriado"}],
        "docente_materias": [{"docente_id": 901, "materia_id": 701}],
        "docente_carreras": [{"docente_id": 901, "carrera_id": 600}],
        "sistemas_academicos": [{"id": 77, "codigo": "MOD_PRES"}],
        "tipos_reserva": [{"id": 55, "codigo": "EVENTO"}],
        "bloques_horario": [],
        "horarios_turno": [],
        "periodos_competencia": [],
        "asignaciones": [
            {"id": 1, "sistema_id": 77, "docente_id": 901, "materia_id": 701, "carrera_id": 600,
             "grupo": None, "fecha_inicio": _dia(0), "fecha_fin": _dia(25), "observacion": "Zimp",
             "creado_por": U_DUP, "creado_en": "2031-01-02T12:00:00+00:00"},
        ],
        "asignacion_horarios": [
            {"id": 10, "asignacion_id": 1, "dia_semana": 1, "hora_inicio": "07:30:00",
             "hora_fin": "10:30:00", "ambiente_id": 1},
        ],
        "reservas": [
            {"id": 5, "tipo_id": 55, "titulo": "Zimp evento", "descripcion": None, "responsable": "Z",
             "carrera_id": None, "creado_por": U_PRUEBA, "creado_en": "2031-01-02T12:00:00+00:00",
             "categoria": "otros"},
        ],
        "cesiones": [
            {"id": 3, "asignacion_horario_id": 10, "docente_receptor_id": 900, "carrera_receptor_id": None,
             "materia_receptor": None, "motivo": "Zimp cesión", "creado_por": U_AUX,
             "creado_en": "2031-01-02T12:00:00+00:00", "aula_destino": "B10",
             "lote": "9b70fe35-d103-42df-8799-3f56ff1335c6"},
        ],
        "reubicaciones": [
            {"id": 1, "asignacion_horario_id": 10, "fecha": _dia(14), "ambiente_destino_id": None,
             "hora_inicio": None, "hora_fin": None, "motivo": "Zimp reubica", "reserva_id": None,
             "cesion_id": None, "creado_por": None, "creado_en": "2031-01-02T12:00:00+00:00",
             "aula_destino": "D08"},
            # Not a class day of the horario: the database rejects it.
            {"id": 2, "asignacion_horario_id": 10, "fecha": _dia(1), "ambiente_destino_id": None,
             "hora_inicio": None, "hora_fin": None, "motivo": "Zimp inválida", "reserva_id": None,
             "cesion_id": None, "creado_por": None, "creado_en": "2031-01-02T12:00:00+00:00",
             "aula_destino": "D09"},
        ],
        "rotacion_sabados": [
            {"id": 1, "fecha": SABADO.isoformat(), "auxiliar_id": U_AUX, "turno": "M", "nota": None},
            {"id": 2, "fecha": SABADO.isoformat(), "auxiliar_id": U_PRUEBA, "turno": "T", "nota": None},
        ],
        "turnos_programados": [
            {"id": 6, "perfil_id": U_AUX, "turno": "M", "desde": _dia(0), "creado_por": U_DUP,
             "creado_en": "2031-01-02T12:00:00+00:00"},
            {"id": 7, "perfil_id": U_PRUEBA, "turno": "T", "desde": _dia(0), "creado_por": None,
             "creado_en": "2031-01-02T12:00:00+00:00"},
        ],
        "atenciones": [
            {"id": 92, "turno_trabajo_id": None, "ambiente_id": 1, "pc_id": 50, "docente_id": 900,
             "solicitante": None, "tipo": "programas", "descripcion": "Zimp instalación",
             "prioridad": 2, "estado": "resuelto", "auxiliar_id": U_AUX,
             "creado_en": "2031-03-03T13:00:00+00:00", "resuelto_por": U_AUX,
             "resuelto_en": "2031-03-03T13:05:00+00:00", "actualizado_en": "2031-03-03T13:05:00+00:00",
             "alcance": "individual", "solucion": "Listo", "lote": "0c7ded83-a9f5-4656-87b8-c94962bef4dc",
             "colaboradores": [U_DUP, U_ENC, U_PRUEBA],
             "detalles": {"accion": "instalar", "programas": "Zimp Soft, Nada Existe", "software_ids": [1, 2]},
             "fallas": [], "falla_otra": None, "pieza": None, "estado_anterior": None,
             "estado_final": None, "fuera_de_turno": True},
            {"id": 93, "turno_trabajo_id": None, "ambiente_id": 1, "pc_id": 51, "docente_id": None,
             "solicitante": None, "tipo": "apertura_lab", "descripcion": "Apertura de ZIMP-01",
             "prioridad": 2, "estado": "resuelto", "auxiliar_id": U_PRUEBA,
             "creado_en": "2031-03-03T12:00:00+00:00", "resuelto_por": U_PRUEBA,
             "resuelto_en": "2031-03-03T12:00:00+00:00", "actualizado_en": "2031-03-03T12:00:00+00:00",
             "alcance": "grupal", "solucion": None, "lote": None, "colaboradores": [], "detalles": {},
             "fallas": [], "falla_otra": None, "pieza": None, "estado_anterior": None,
             "estado_final": None, "fuera_de_turno": False},
        ],
        "objetos_perdidos": [
            {"id": 1, "nombre": "Zimp gorra", "descripcion": None, "ambiente_id": 1,
             "encontrado_en": "2031-03-03T21:10:00+00:00", "encontrado_por": U_AUX,
             "foto_path": "objetos/2031-03/zimp.jpg", "estado": "en_custodia",
             "creado_en": "2031-03-03T21:11:00+00:00"},
        ],
    }
    if con_fechas:
        tablas["asignacion_fechas"] = [
            {"asignacion_id": 1, "fecha": _dia(n)} for n in (0, 7, 14, 21)
        ]
        tablas["cesion_fechas"] = [{"cesion_id": 3, "fecha": _dia(7)}]
        tablas["reserva_horarios"] = [
            {"id": 1, "reserva_id": 5, "ambiente_id": 1, "fecha": _dia(2), "hora_inicio": "08:00:00",
             "hora_fin": "09:00:00"},
        ]
    directorio.mkdir(parents=True, exist_ok=True)
    for tabla, filas in tablas.items():
        (directorio / f"{tabla}.json").write_text(json.dumps(filas), encoding="utf-8")
    return directorio


def _origen(c: Connection, tabla: str) -> int:
    return _contar(
        c, "select count(*) from horarios.migracion_origen where origen = :o", o=f"supabase:{tabla}"
    )


def _motivos(res: Any) -> set[str]:
    return {i.motivo for i in res.incidencias}


def test_sin_tablas_de_fechas_omite_la_cadena_del_horario(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    res = importar(conn, _backup(tmp_path / "b", con_fechas=False), aplicar=True, reglas=REGLAS)

    assert "cadena_horario_omitida" in _motivos(res)
    omitida = next(i for i in res.incidencias if i.motivo == "cadena_horario_omitida")
    for archivo in ARCHIVOS_FECHAS:
        assert archivo in omitida.detalle
    for tabla in ("asignaciones", "asignacion_horarios", "reservas", "cesiones", "reubicaciones"):
        assert _origen(conn, tabla) == 0
    assert _contar(conn, "select count(*) from horarios.asignaciones where observacion = 'Zimp'") == 0
    # Everything else did import.
    assert _origen(conn, "perfiles") == 2  # aux uno + encargado
    assert _origen(conn, "atenciones") == 2
    assert _origen(conn, "objetos_perdidos") == 1


def test_perfiles_conservan_uuid_y_se_fusionan(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    res = importar(conn, _backup(tmp_path / "b", con_fechas=False), aplicar=True, reglas=REGLAS)

    filas = {
        str(f.id): f
        for f in conn.execute(
            text("select id, rol, usuario_id, correo from horarios.perfiles where id = any(cast(:i as uuid[]))"),
            {"i": [U_AUX, U_DUP, U_PRUEBA, U_CUENTA, U_ENC]},
        )
    }
    assert set(filas) == {U_AUX, U_ENC}
    assert filas[U_AUX].usuario_id is None and filas[U_AUX].rol == "auxiliar"
    assert filas[U_ENC].rol == "encargado"
    # The account holder got the perfil of her Usuarios account (rol from Usuarios).
    cuenta = conn.execute(
        text("select rol from horarios.perfiles where usuario_id = :u"), {"u": destino["usuario"]}
    ).scalar_one()
    assert cuenta == "tecnico"
    assert {"perfil_omitido", "perfil_fusionado", "perfil_de_cuenta_existente"} <= _motivos(res)
    # Skipped perfil: nullable refs go NULL, NOT NULL refs drop the row.
    assert _contar(
        conn, "select count(*) from horarios.rotacion_sabados where fecha = :f", f=SABADO
    ) == 1
    assert _contar(
        conn,
        "select count(*) from horarios.turnos_programados where perfil_id = cast(:p as uuid)",
        p=U_AUX,
    ) == 1
    assert "perfil_omitido_referencia_obligatoria" in _motivos(res)


@pytest.mark.parametrize("columna", ["GoogleEmail", "Email"])
def test_visitante_con_correo_de_cuenta_se_fusiona_en_su_perfil(
    conn: Connection, destino: dict[str, Any], tmp_path: Path, columna: str
) -> None:
    """A Soporte técnico who is an admin "visitor" in the auxiliares system:
    his perfil (correo = his Usuarios Email/GoogleEmail, name in no rule) is
    fused into his account's perfil, references follow, the role stays."""
    correo = "Zimp.Visitante@Gmail.test"
    usuario = int(
        _uno(
            conn,
            'insert into "Usuarios" ("Email","GoogleEmail","DisplayName","Role","EstadoActual",'
            '"CanViewDashboard","CreatedAt","UpdatedAt") values '
            "(:email, :google, 'Zimp Tecnico Visita', 'Tecnico', 'Disponible', false, now(), now()) "
            'returning "Id"',
            email=correo.lower() if columna == "Email" else "zimp.visita@upds.test",
            google=correo.lower() if columna == "GoogleEmail" else None,
        )
    )
    directorio = _backup(tmp_path / "b", con_fechas=False)
    perfiles = json.loads((directorio / "perfiles.json").read_text(encoding="utf-8"))
    visitante = _perfil(U_VISITA, "Zimp Nombre Distinto Del Todo", "admin") | {"correo": correo}
    (directorio / "perfiles.json").write_text(json.dumps([*perfiles, visitante]), encoding="utf-8")
    atenciones = json.loads((directorio / "atenciones.json").read_text(encoding="utf-8"))
    atenciones[0] = atenciones[0] | {"resuelto_por": U_VISITA}
    (directorio / "atenciones.json").write_text(json.dumps(atenciones), encoding="utf-8")

    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    perfil = conn.execute(
        text("select id, rol from horarios.perfiles where usuario_id = :u"), {"u": usuario}
    ).one()
    assert perfil.rol == "tecnico"
    assert _contar(conn, "select count(*) from horarios.perfiles where id = cast(:i as uuid)", i=U_VISITA) == 0
    assert _contar(
        conn, "select count(*) from horarios.perfiles where lower(correo) = :c and rol = 'admin'", c=correo.lower()
    ) == 0
    assert _uno(conn, 'select "Role" from "Usuarios" where "Id" = :u', u=usuario) == "Tecnico"
    detalle = [i.detalle for i in res.incidencias if i.origen_id == U_VISITA]
    assert detalle == [f"Zimp Nombre Distinto Del Todo → Usuarios {usuario}"]
    resuelto_por = _uno(
        conn,
        "select a.resuelto_por from horarios.atenciones a join horarios.migracion_origen m "
        "on m.destino_id = a.id::text and m.origen = 'supabase:atenciones' and m.origen_id = '92'",
    )
    assert resuelto_por == perfil.id
    # The name rule still fuses the other account holder.
    assert _contar(
        conn, "select count(*) from horarios.perfiles where usuario_id = :u", u=destino["usuario"]
    ) == 1

    # Re-run: nothing new, same target perfil.
    total = _contar(conn, "select count(*) from horarios.perfiles")
    res2 = importar(conn, directorio, aplicar=True, reglas=REGLAS)
    assert _contar(conn, "select count(*) from horarios.perfiles") == total
    assert not [k for k, v in res2.conteos.items() if k.endswith("_nuevos") and v]


def test_atenciones_remapean_y_conservan_fuera_de_turno(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    importar(conn, _backup(tmp_path / "b", con_fechas=False), aplicar=True, reglas=REGLAS)

    a = conn.execute(
        text(
            "select a.* from horarios.atenciones a join horarios.migracion_origen m "
            "on m.destino_id = a.id::text and m.origen = 'supabase:atenciones' and m.origen_id = '92'"
        )
    ).mappings().one()
    assert a["ambiente_id"] == destino["amb"]
    assert a["pc_id"] == destino["pc"]
    assert a["docente_id"] == destino["docente"]
    assert str(a["auxiliar_id"]) == U_AUX
    assert [str(x) for x in a["colaboradores"]] == [U_ENC]  # dup → author, skipped → dropped
    assert a["fuera_de_turno"] is True
    assert a["detalles"]["migracion"]["fuera_de_turno"] is True
    assert a["detalles"]["software_ids"] == [destino["software"]]
    assert a["detalles"]["programas"] == "Zimp Soft, Nada Existe"
    assert a["creado_en"].isoformat().startswith("2031-03-03T13:00")
    assert str(a["lote"]) == "0c7ded83-a9f5-4656-87b8-c94962bef4dc"

    b = conn.execute(
        text(
            "select a.* from horarios.atenciones a join horarios.migracion_origen m "
            "on m.destino_id = a.id::text and m.origen = 'supabase:atenciones' and m.origen_id = '93'"
        )
    ).mappings().one()
    assert b["auxiliar_id"] is None  # skipped perfil
    assert b["pc_id"] is None  # PC unknown in Soporte
    assert b["detalles"]["migracion"]["pc"] == "ZPC-FANTASMA"


def test_catalogos_solo_insertan_lo_nuevo(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    importar(conn, _backup(tmp_path / "b", con_fechas=False), aplicar=True, reglas=REGLAS)

    assert _contar(conn, "select count(*) from horarios.docentes where nombres = 'Zimp'") == 2
    assert _contar(conn, "select count(*) from horarios.materias where nombre ilike 'zimp materia%'") == 2
    assert _contar(conn, "select count(*) from horarios.carreras where nombre = 'Zimp Carrera'") == 1
    assert _contar(conn, "select count(*) from horarios.ambientes where codigo like 'ZIMP-%'") == 2
    assert _contar(conn, "select count(*) from horarios.feriados where fecha = '2031-12-31'") == 1
    assert _contar(
        conn,
        "select count(*) from horarios.docente_materias dm join horarios.docentes d on d.id = dm.docente_id "
        "where d.apellidos = 'Docente Nuevo'",
    ) == 1
    objeto = conn.execute(
        text("select foto_path, ambiente_id from horarios.objetos_perdidos where nombre = 'Zimp gorra'")
    ).one()
    assert objeto.foto_path == "objetos/2031-03/zimp.jpg"
    assert objeto.ambiente_id == destino["amb"]


def test_cadena_completa_e_idempotencia_al_llegar_las_fechas(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    sin = _backup(tmp_path / "sin", con_fechas=False)
    importar(conn, sin, aplicar=True, reglas=REGLAS)
    antes = _contar(conn, "select count(*) from horarios.migracion_origen where origen like 'supabase:%'")

    con = _backup(tmp_path / "con", con_fechas=True)
    res = importar(conn, con, aplicar=True, reglas=REGLAS)

    # Steps already done are no-ops; only the schedule chain lands now.
    for tabla in ("perfiles", "atenciones", "objetos_perdidos", "docentes", "rotacion_sabados"):
        assert res.conteos[f"{tabla}_nuevos"] == 0, tabla
    assert _origen(conn, "asignaciones") == 1
    assert _origen(conn, "asignacion_horarios") == 1
    assert _origen(conn, "asignacion_fechas") == 4
    assert _origen(conn, "reservas") == 1
    assert _origen(conn, "reserva_horarios") == 1
    assert _origen(conn, "cesiones") == 1
    assert _origen(conn, "cesion_fechas") == 1
    assert _origen(conn, "reubicaciones") == 1
    rechazo = [i for i in res.incidencias if i.seccion == "reubicaciones" and i.origen_id == "2"]
    assert rechazo and rechazo[0].motivo == "rechazada_por_la_base"
    asig = conn.execute(
        text(
            "select a.creado_por, a.docente_id from horarios.asignaciones a where a.observacion = 'Zimp'"
        )
    ).one()
    assert str(asig.creado_por) == U_AUX  # collapsed perfil
    reserva = conn.execute(
        text("select creado_por from horarios.reservas where titulo = 'Zimp evento'")
    ).scalar_one()
    assert reserva is None  # skipped perfil
    assert _contar(conn, "select count(*) from horarios.migracion_origen where origen like 'supabase:%'") > antes

    # Third run: nothing at all.
    total = _contar(conn, "select count(*) from horarios.migracion_origen where origen like 'supabase:%'")
    atenciones = _contar(conn, "select count(*) from horarios.atenciones")
    res3 = importar(conn, con, aplicar=True, reglas=REGLAS)
    assert _contar(conn, "select count(*) from horarios.migracion_origen where origen like 'supabase:%'") == total
    assert _contar(conn, "select count(*) from horarios.atenciones") == atenciones
    assert not [k for k, v in res3.conteos.items() if k.endswith("_nuevos") and v]


def test_fechas_de_sabado_vienen_del_archivo_si_existe(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    directorio = _backup(tmp_path / "b", con_fechas=False)
    (directorio / "sabados.json").write_text(
        json.dumps([{"fecha": SABADO.isoformat(), "nota": "Zimp nota"}]), encoding="utf-8"
    )
    (directorio / "sabado_horarios.json").write_text(
        json.dumps([{"fecha": SABADO.isoformat(), "turno": "M", "hora_inicio": "08:00:00",
                     "hora_fin": "12:00:00"}]),
        encoding="utf-8",
    )
    importar(conn, directorio, aplicar=True, reglas=REGLAS)

    assert conn.execute(
        text("select nota from horarios.sabados where fecha = :f"), {"f": SABADO}
    ).scalar_one() == "Zimp nota"
    assert _contar(conn, "select count(*) from horarios.sabado_horarios where fecha = :f", f=SABADO) == 1


@pytest.mark.parametrize(
    ("fuente", "perfil"),
    [
        ("Guillermo Méndez Saucedo", "Guilermo Mendez"),
        ("Lizeth Adela Vaca Montaño", "Liz Vaca"),
        ("Suárez Ortiz Mabel", "Mavel Suárez"),
        ("Yerko Lino Alvarez", "yerko lino"),
        ("Omar Domínguez Rivero", "Omar Dominguez"),
        ("Joel Vargas Vargas", "Joel vargas"),
        ("Iván Tapia Ruiz", "Iván Tapia"),
    ],
)
def test_alias_de_nombres(fuente: str, perfil: str) -> None:
    assert nombres_compatibles(fuente, perfil)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("Joel", "Joel Vargas Vargas"),  # a lone first name never matches
        ("María joaquina Suárez Ortiz", "Suárez Ortiz Mabel"),
        ("Diego Rocha Herrera", "Jose Maria Rocha"),
    ],
)
def test_alias_no_adivina(a: str, b: str) -> None:
    assert not nombres_compatibles(a, b)


def test_personas_resuelve_alias_y_reporta_ambiguos(conn: Connection) -> None:
    for nombre, correo in (
        ("Zeta Mavel Quispez", "zq@zimp.test"),
        ("Zeta Ambi Uno", "za1@zimp.test"),
        ("Zeta Ambi Dos", "za2@zimp.test"),
    ):
        conn.execute(
            text("insert into horarios.perfiles (nombre_completo, correo) values (:n, :c)"),
            {"n": nombre, "c": correo},
        )
    personas = Personas(conn)

    perfil, motivo = personas.buscar("Zeta Quispez Mabel Extra")
    assert perfil is not None and motivo == ""
    assert personas.perfiles[perfil]["nombre_completo"] == "Zeta Mavel Quispez"
    assert personas.buscar("Zeta Ambi") == (None, "auxiliar_ambiguo")


def test_archivos_que_no_son_tablas_se_ignoran_y_se_reportan(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    directorio = _backup(tmp_path / "b", con_fechas=True)
    (directorio / "resumen.json").write_text(
        json.dumps({"perfiles": 5, "sabados": "ERROR 404"}), encoding="utf-8"
    )
    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    ignorado = [i for i in res.incidencias if i.motivo == "archivo_no_es_tabla"]
    assert [i.origen_id for i in ignorado] == ["resumen.json"]
    assert _origen(conn, "asignaciones") == 1


def _agregar(directorio: Path, tabla: str, filas: list[dict[str, Any]]) -> None:
    ruta = directorio / f"{tabla}.json"
    actuales: list[dict[str, Any]] = json.loads(ruta.read_text(encoding="utf-8"))
    ruta.write_text(json.dumps(actuales + filas), encoding="utf-8")


def _segunda_clase_en_el_mismo_horario(directorio: Path, reubicada: bool) -> None:
    """A second Monday class in the same lab and hours as asignacion 1, on one
    shared date. In the source system the clash is solved by a reubicacion."""
    _agregar(directorio, "asignaciones", [
        {"id": 2, "sistema_id": 77, "docente_id": 900, "materia_id": 700, "carrera_id": 600,
         "grupo": None, "fecha_inicio": _dia(0), "fecha_fin": _dia(25), "observacion": "Zimp dos",
         "creado_por": None, "creado_en": "2031-01-02T12:00:00+00:00"},
    ])
    _agregar(directorio, "asignacion_horarios", [
        {"id": 11, "asignacion_id": 2, "dia_semana": 1, "hora_inicio": "07:30:00",
         "hora_fin": "10:30:00", "ambiente_id": 1},
    ])
    _agregar(directorio, "asignacion_fechas", [{"asignacion_id": 2, "fecha": _dia(21)}])
    if reubicada:
        _agregar(directorio, "reubicaciones", [
            {"id": 3, "asignacion_horario_id": 11, "fecha": _dia(21), "ambiente_destino_id": None,
             "hora_inicio": None, "hora_fin": None, "motivo": "Zimp choque resuelto", "reserva_id": None,
             "cesion_id": None, "creado_por": None, "creado_en": "2031-01-02T12:00:00+00:00",
             "aula_destino": "D10"},
        ])


def test_un_choque_resuelto_por_reubicacion_se_importa(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    directorio = _backup(tmp_path / "b", con_fechas=True)
    _segunda_clase_en_el_mismo_horario(directorio, reubicada=True)

    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    assert _origen(conn, "asignacion_fechas") == 5
    assert _origen(conn, "reubicaciones") == 2
    assert res.conteos["asignacion_fechas_rechazados"] == 0


def test_un_choque_real_deja_la_cadena_fuera_y_lo_reporta(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    directorio = _backup(tmp_path / "b", con_fechas=True)
    _segunda_clase_en_el_mismo_horario(directorio, reubicada=False)

    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    rechazo = [i for i in res.incidencias if i.motivo == "cadena_horario_rechazada"]
    assert rechazo and "Choque" in rechazo[0].detalle
    for tabla in ("asignaciones", "asignacion_fechas", "reubicaciones", "cesiones", "reservas"):
        assert _origen(conn, tabla) == 0, tabla
    # The other steps still landed.
    assert _origen(conn, "atenciones") == 2


def _reemplazar(directorio: Path, tabla: str, filas: list[dict[str, Any]]) -> None:
    (directorio / f"{tabla}.json").write_text(json.dumps(filas), encoding="utf-8")


def _leer(directorio: Path, tabla: str) -> list[dict[str, Any]]:
    return json.loads((directorio / f"{tabla}.json").read_text(encoding="utf-8"))


def _escrituras(res: Any) -> dict[str, int]:
    return {
        k: v
        for k, v in res.conteos.items()
        if v and k.endswith(("_nuevos", "_actualizados", "_borrados"))
    }


def test_ediciones_y_borrados_del_origen_se_aplican_antes_del_choque(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    """The source shortened asignacion 1 and dropped its last class date; a
    new class now uses that slot. The stale date must go before the clash
    checks, so the chain imports with no rejection."""
    directorio = _backup(tmp_path / "b", con_fechas=True)
    importar(conn, directorio, aplicar=True, reglas=REGLAS)

    asignaciones = _leer(directorio, "asignaciones")
    asignaciones[0]["fecha_fin"] = _dia(15)
    _reemplazar(directorio, "asignaciones", asignaciones)
    _reemplazar(
        directorio,
        "asignacion_fechas",
        [f for f in _leer(directorio, "asignacion_fechas") if f["fecha"] != _dia(21)],
    )
    reubicaciones = _leer(directorio, "reubicaciones")
    reubicaciones[0]["motivo"] = "Zimp reubica editada"
    _reemplazar(directorio, "reubicaciones", reubicaciones)
    _segunda_clase_en_el_mismo_horario(directorio, reubicada=False)

    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    assert "cadena_horario_rechazada" not in _motivos(res), [
        i.detalle for i in res.incidencias if i.motivo == "cadena_horario_rechazada"
    ]
    assert res.conteos["asignacion_fechas_rechazados"] == 0
    assert res.conteos["asignaciones_actualizados"] == 1
    assert res.conteos["reubicaciones_actualizados"] == 1
    assert res.conteos["asignacion_fechas_borrados"] == 1
    assert res.conteos["asignaciones_nuevos"] == 1
    editada = next(
        i for i in res.incidencias if i.motivo == "actualizada_en_origen" and i.seccion == "asignaciones"
    )
    assert editada.origen_id == "1" and editada.detalle == "fecha_fin"
    borrada = next(i for i in res.incidencias if i.motivo == "borrada_en_origen")
    assert borrada.seccion == "asignacion_fechas" and borrada.origen_id == f"1:{_dia(21)}"
    asig = conn.execute(
        text("select id, fecha_fin from horarios.asignaciones where observacion = 'Zimp'")
    ).one()
    assert asig.fecha_fin.isoformat() == _dia(15)
    assert _contar(
        conn, "select count(*) from horarios.asignacion_fechas where asignacion_id = :a", a=asig.id
    ) == 3
    assert _contar(
        conn, "select count(*) from horarios.reubicaciones where motivo = 'Zimp reubica editada'"
    ) == 1
    assert _origen(conn, "asignacion_fechas") == 4  # 3 left + the new class

    # Same export again: nothing to write.
    assert _escrituras(importar(conn, directorio, aplicar=True, reglas=REGLAS)) == {}


def test_tabla_ausente_no_borra_lo_importado(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    directorio = _backup(tmp_path / "b", con_fechas=True)
    importar(conn, directorio, aplicar=True, reglas=REGLAS)
    (directorio / "reubicaciones.json").unlink()

    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    assert "borrada_en_origen" not in _motivos(res)
    assert _origen(conn, "reubicaciones") == 1


def test_perfiles_importados_toman_rol_y_activo_del_origen(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    directorio = _backup(tmp_path / "b", con_fechas=False)
    importar(conn, directorio, aplicar=True, reglas=REGLAS)
    # U_AUX signed in meanwhile: linked to a Usuarios account, keeps its role.
    otro = int(
        _uno(
            conn,
            'insert into "Usuarios" ("Email","DisplayName","Role","EstadoActual",'
            '"CanViewDashboard","CreatedAt","UpdatedAt") values '
            "('zimp.aux@upds.test', 'Zimp Aux Uno', 'Tecnico', 'Disponible', false, now(), now()) "
            'returning "Id"',
        )
    )
    conn.execute(
        text("update horarios.perfiles set usuario_id = :u where id = cast(:p as uuid)"),
        {"u": otro, "p": U_AUX},
    )
    # The Soporte cutover sets turno_habitual; the source has none and must not erase it.
    conn.execute(
        text("update horarios.perfiles set turno_habitual = 'T' where id = cast(:p as uuid)"),
        {"p": U_ENC},
    )
    perfiles = _leer(directorio, "perfiles")
    for p in perfiles:
        if p["id"] == U_ENC:
            p.update(rol="decano", activo=False)
        if p["id"] == U_AUX:
            p.update(rol="admin")
    _reemplazar(directorio, "perfiles", perfiles)

    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    roles = {
        str(f.id): (f.rol, f.activo)
        for f in conn.execute(
            text("select id, rol, activo from horarios.perfiles where id = any(cast(:i as uuid[]))"),
            {"i": [U_AUX, U_ENC]},
        )
    }
    assert roles == {U_ENC: ("decano", False), U_AUX: ("auxiliar", True)}
    editado = [i for i in res.incidencias if i.motivo == "actualizada_en_origen"]
    assert [(i.seccion, i.origen_id, i.detalle) for i in editado] == [("perfiles", U_ENC, "rol, activo")]
    assert res.conteos["perfiles_actualizados"] == 1
    turno = _uno(
        conn, f"select turno_habitual from horarios.perfiles where id = '{U_ENC}'"
    )
    assert turno == "T"
    assert _escrituras(importar(conn, directorio, aplicar=True, reglas=REGLAS)) == {}


def test_reglas_reales_solo_omiten_el_perfil_de_prueba() -> None:
    from app.services.importar_auxiliares import REGLAS as REALES

    assert set(REALES.omitir) == {"admin de prueba"}


def _fila_software(sid: int, nombre: str, licencia: str = "gratuita") -> dict[str, Any]:
    return {"id": sid, "nombre": nombre, "tipo": "programa", "categoria": "Zimp", "version": None,
            "licencia": licencia, "uso": None, "notas": "n", "activo": True,
            "creado_en": "2031-01-01T12:00:00+00:00"}


def test_fallas_y_software_se_mapean_por_nombre(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    falla = int(
        _uno(conn, "insert into horarios.fallas_pc (nombre, categoria) values ('Zimp Falla Uno', 'hardware') returning id")
    )
    directorio = _backup(tmp_path / "b", con_fechas=False)
    atenciones = _leer(directorio, "atenciones")
    atenciones[0]["fallas"] = [9001, 9002, 9999]
    _reemplazar(directorio, "atenciones", atenciones)
    importar(conn, directorio, aplicar=True, reglas=REGLAS)  # an export without both catalogues

    _reemplazar(directorio, "fallas_pc", [
        {"id": 9001, "nombre": "ZIMP falla  uno", "categoria": "hardware", "activo": True, "orden": 1,
         "creado_en": "2031-01-01T12:00:00+00:00"},
        {"id": 9002, "nombre": "Zimp Falla Sin Destino", "categoria": "otro", "activo": True, "orden": 2,
         "creado_en": "2031-01-01T12:00:00+00:00"},
    ])
    _reemplazar(directorio, "software", [_fila_software(1, "Zimp Soft", "paga"), _fila_software(2, "Nada Existe", "paga")])
    nueva = atenciones[0] | {"id": 94, "fallas": [9001], "lote": None, "creado_en": "2031-03-03T14:00:00+00:00"}
    _agregar(directorio, "atenciones", [nueva])

    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    nuevo_soft = _uno(conn, "select id from horarios.software where nombre = 'Nada Existe'")
    assert _uno(conn, "select licencia from horarios.software where id = :i", i=nuevo_soft) == "paga"
    assert _uno(conn, "select licencia from horarios.software where id = :i", i=destino["software"]) == "gratuita"
    assert _origen(conn, "software") == 1
    for oid in ("92", "94"):
        a = conn.execute(
            text(
                "select a.fallas, a.detalles from horarios.atenciones a join horarios.migracion_origen m "
                "on m.destino_id = a.id::text and m.origen = 'supabase:atenciones' and m.origen_id = :o"
            ),
            {"o": oid},
        ).one()
        assert list(a.fallas) == [falla], oid
        assert a.detalles["software_ids"] == [destino["software"], nuevo_soft], oid
    assert "programa_sin_catalogo" not in _motivos(res)
    sin = sorted(i.detalle for i in res.incidencias if i.motivo == "fallas_sin_catalogo")
    assert sin == ["9002, 9999"]  # only the existing atencion still lists them; 94 maps fully
    editada = [i for i in res.incidencias if i.motivo == "actualizada_en_origen"]
    assert [(i.seccion, i.origen_id, i.detalle) for i in editada] == [("atenciones", "92", "fallas, software_ids")]
    assert _escrituras(importar(conn, directorio, aplicar=True, reglas=REGLAS)) == {}


def test_reportes_de_turno_y_sus_tareas(
    conn: Connection, destino: dict[str, Any], tmp_path: Path
) -> None:
    directorio = _backup(tmp_path / "b", con_fechas=False)
    _reemplazar(directorio, "reportes_turno", [
        {"id": 1, "fecha": _dia(0), "turno": "M", "auxiliar_id": U_AUX, "novedades": "Zimp novedad",
         "creado_en": "2031-03-03T16:00:00+00:00", "actualizado_en": "2031-03-03T16:10:00+00:00",
         "turno_realizado": "M", "foto_path": "reportes/zimp.jpg", "foto_expira": "2031-04-02T16:00:00+00:00",
         "hora_inicio_turno": "07:00:00", "hora_fin_turno": "12:00:00", "minutos_retraso": 0, "pcs_baja": []},
        {"id": 2, "fecha": _dia(0), "turno": "T", "auxiliar_id": U_PRUEBA, "novedades": None,
         "creado_en": "2031-03-03T22:00:00+00:00", "actualizado_en": None, "turno_realizado": "T",
         "foto_path": None, "foto_expira": None, "hora_inicio_turno": None, "hora_fin_turno": None,
         "minutos_retraso": None, "pcs_baja": []},
    ])
    _reemplazar(directorio, "reporte_tareas", [
        {"id": 1, "reporte_id": 1, "ambiente_id": 1, "descripcion": "Zimp tarea", "hecha": True,
         "hecha_por": U_AUX, "hecha_en": "2031-03-03T16:05:00+00:00", "creado_en": "2031-03-03T16:00:01+00:00"},
        {"id": 2, "reporte_id": 999, "ambiente_id": None, "descripcion": "Zimp huérfana", "hecha": False,
         "hecha_por": None, "hecha_en": None, "creado_en": "2031-03-03T16:00:01+00:00"},
    ])
    for tabla in ("pc_equipos", "pc_componentes", "pc_conexion", "solicitudes_baja", "turnos_trabajo"):
        _reemplazar(directorio, tabla, [{"id": 1}])

    res = importar(conn, directorio, aplicar=True, reglas=REGLAS)

    assert _origen(conn, "reportes_turno") == 2
    assert _origen(conn, "reporte_tareas") == 1
    r = conn.execute(
        text(
            "select r.* from horarios.reportes_turno r join horarios.migracion_origen m "
            "on m.destino_id = r.id::text and m.origen = 'supabase:reportes_turno' and m.origen_id = '1'"
        )
    ).mappings().one()
    assert str(r["auxiliar_id"]) == U_AUX
    assert r["novedades"] == "Zimp novedad"
    assert r["foto_path"] is None
    assert r["estado"] == "validado"
    assert r["creado_en"].isoformat().startswith("2031-03-03T16:00")
    t = conn.execute(
        text("select * from horarios.reporte_tareas where descripcion = 'Zimp tarea'")
    ).mappings().one()
    assert t["reporte_id"] == r["id"] and t["ambiente_id"] == destino["amb"]
    assert t["hecha"] is True and str(t["hecha_por"]) == U_AUX
    fotos = [i for i in res.incidencias if i.motivo == "foto_no_disponible" and i.seccion == "reportes_turno"]
    assert len(fotos) == 1
    huerfana = [i for i in res.incidencias if i.seccion == "reporte_tareas"]
    assert [(i.origen_id, i.motivo) for i in huerfana] == [("2", "padre_omitido")]
    no_importadas = sorted(i.origen_id for i in res.incidencias if i.motivo == "tabla_no_importada")
    assert no_importadas == sorted(
        f"{t}.json" for t in ("pc_equipos", "pc_componentes", "pc_conexion", "solicitudes_baja", "turnos_trabajo")
    )
    assert _escrituras(importar(conn, directorio, aplicar=True, reglas=REGLAS)) == {}

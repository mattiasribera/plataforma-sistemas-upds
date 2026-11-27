"""Incremental sync of the old Soporte production export into the unified DB.

Every test runs inside one rolled-back transaction. The export is a synthetic
document shaped like the old Soporte export; its ids start
right after the target's current Atenciones id / sequence, so the only lasting
trace of a test is a sequence value (sequences are not transactional).
"""

from collections.abc import Iterator
from datetime import UTC, date, datetime, time
from typing import Any

import pytest
from sqlalchemy import Connection, text

from app.db.base import engine
from app.services.horarios import LA_PAZ
from app.services.sync_soporte import WILMERCITO_EMAIL, sincronizar

FECHA = date(2031, 4, 7)
CREADO = datetime(2031, 4, 7, 14, 30, tzinfo=UTC)


@pytest.fixture
def conn() -> Iterator[Connection]:
    with engine.connect() as c:
        tx = c.begin()
        try:
            yield c
        finally:
            tx.rollback()


def _uno(c: Connection, sql: str, /, **p: Any) -> Any:
    return c.execute(text(sql), p).scalar_one()


def _contar(c: Connection, sql: str, /, **p: Any) -> int:
    return int(_uno(c, sql, **p))


def _base_id(c: Connection) -> int:
    maximo = _contar(c, 'select coalesce(max("Id"), 0) from "Atenciones"')
    secuencia = _contar(c, 'select last_value from "Atenciones_Id_seq"')
    return max(maximo, secuencia) + 1


def _usuario(c: Connection) -> dict[str, Any]:
    fila = c.execute(
        text(
            'select "Id", "Email", "DisplayName", "Role", "Activo" from "Usuarios" '
            'order by "Id" limit 1'
        )
    ).mappings().one()
    return dict(fila)


def _atencion(id_: int, usuario: int, **campos: Any) -> dict[str, Any]:
    fila: dict[str, Any] = {
        "Id": id_,
        "UsuarioId": usuario,
        "GrupoPadreId": None,
        "GrupoId": None,
        "AreaId": None,
        "AreaSolicitante": "Zsync Area",
        "MedioSolicitud": "Presencial",
        "UsuarioSolicitante": "Docente",
        "Categoria": "Zsync Categoria",
        "Descripcion": "No enciende",
        "Solucion": "Cable cambiado",
        "Observaciones": None,
        "EnlaceApoyo": None,
        "ColaboradorId": None,
        "FueraDeTurno": False,
        "FechaRegistro": FECHA.isoformat(),
        "CreatedAt": CREADO.isoformat(),
    }
    fila.update(campos)
    return fila


def _export(usuarios: list[dict[str, Any]], atenciones: list[dict[str, Any]], lab: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    return {
        "generado_en": "2031-04-07T20:00:00+00:00",
        "Usuarios": usuarios,
        "Atenciones": atenciones,
        "LabAtenciones": lab or [],
    }


def _insertar_destino(c: Connection, fila: dict[str, Any]) -> None:
    c.execute(
        text(
            'insert into "Atenciones" ("Id","UsuarioId","AreaSolicitante","MedioSolicitud",'
            '"UsuarioSolicitante","Categoria","Descripcion","Solucion","FueraDeTurno",'
            '"FechaRegistro","CreatedAt") values (:Id, :UsuarioId, :AreaSolicitante, '
            ":MedioSolicitud, :UsuarioSolicitante, :Categoria, :Descripcion, :Solucion, "
            ":FueraDeTurno, cast(:FechaRegistro as date), cast(:CreatedAt as timestamptz))"
        ),
        fila,
    )


def _motivos(res: Any) -> dict[str, list[str]]:
    salida: dict[str, list[str]] = {}
    for i in res.incidencias:
        salida.setdefault(i.motivo, []).append(i.origen_id)
    return salida


def test_inserta_nuevas_con_mismo_id_y_avanza_la_secuencia(conn: Connection) -> None:
    u = _usuario(conn)
    base = _base_id(conn)
    datos = _export([u], [_atencion(base, u["Id"]), _atencion(base + 2, u["Id"], Solucion="Otra")])

    res = sincronizar(conn, datos, aplicar=True)

    assert res.conteos["atenciones_nuevas"] == 2
    fila = conn.execute(
        text('select * from "Atenciones" where "Id" = :i'), {"i": base}
    ).mappings().one()
    assert fila["Estado"] == "resuelta"
    assert fila["ResueltaEn"] == datetime.combine(FECHA, time(12), LA_PAZ)
    for columna in ("Prioridad", "AsignadoAId", "MotivoPendiente", "ResueltaPorId", "AtencionLabId", "ActivoId", "GuiaId"):
        assert fila[columna] is None
    assert fila["CreatedAt"] == CREADO
    assert _contar(conn, 'select count(*) from "Atenciones" where "Id" = :i', i=base + 2) == 1
    assert _contar(conn, 'select last_value from "Atenciones_Id_seq"') >= base + 2


def test_dry_run_no_mueve_la_secuencia(conn: Connection) -> None:
    u = _usuario(conn)
    base = _base_id(conn)
    antes = _contar(conn, 'select last_value from "Atenciones_Id_seq"')

    res = sincronizar(conn, _export([u], [_atencion(base + 5, u["Id"])]), aplicar=False)

    assert res.conteos["atenciones_nuevas"] == 1
    assert _contar(conn, 'select last_value from "Atenciones_Id_seq"') == antes


def test_segunda_corrida_no_hace_nada(conn: Connection) -> None:
    u = _usuario(conn)
    base = _base_id(conn)
    datos = _export([u], [_atencion(base, u["Id"])])
    sincronizar(conn, datos, aplicar=True)

    res = sincronizar(conn, datos, aplicar=True)

    assert res.conteos["atenciones_nuevas"] == 0
    assert res.conteos["atenciones_iguales"] >= 1
    assert not [i for i in res.incidencias if i.origen_id == str(base)]


def test_usuario_inexistente_se_omite_y_se_reporta(conn: Connection) -> None:
    u = _usuario(conn)
    base = _base_id(conn)
    falta = _contar(conn, 'select max("Id") from "Usuarios"') + 1000
    nuevo = {"Id": falta, "Email": "zsync.nuevo@upds.edu.bo", "DisplayName": "Z", "Role": "Tecnico", "Activo": True}
    datos = _export([u, nuevo], [_atencion(base, falta), _atencion(base + 1, u["Id"], ColaboradorId=falta)])

    res = sincronizar(conn, datos, aplicar=True)

    assert res.conteos["atenciones_nuevas"] == 0
    assert res.conteos["atenciones_omitidas"] == 2
    motivos = _motivos(res)
    assert sorted(motivos["usuario_sin_destino"]) == sorted([str(base), str(base + 1)])
    assert str(falta) in motivos["usuario_falta_en_destino"]
    assert _contar(conn, 'select count(*) from "Atenciones" where "Id" >= :i', i=base) == 0


def test_usuario_con_otro_email_no_se_usa(conn: Connection) -> None:
    u = _usuario(conn)
    base = _base_id(conn)
    otro = {**u, "Email": "zsync.otra.persona@upds.edu.bo"}

    res = sincronizar(conn, _export([otro], [_atencion(base, u["Id"])]), aplicar=True)

    assert res.conteos["atenciones_nuevas"] == 0
    assert str(base) in _motivos(res)["usuario_sin_destino"]
    assert str(u["Id"]) in _motivos(res)["usuario_distinto"]


def test_id_ocupado_por_otro_ticket_es_conflicto_sin_escribir(conn: Connection) -> None:
    u = _usuario(conn)
    base = _base_id(conn)
    _insertar_destino(conn, _atencion(base, u["Id"], CreatedAt="2031-04-08T15:00:00+00:00", Descripcion="Creada en la VM"))

    res = sincronizar(conn, _export([u], [_atencion(base, u["Id"])]), aplicar=True)

    assert res.conteos["atenciones_nuevas"] == 0
    assert str(base) in _motivos(res)["conflicto_id"]
    assert _uno(conn, 'select "Descripcion" from "Atenciones" where "Id" = :i', i=base) == "Creada en la VM"


def test_fila_editada_en_origen_se_reporta_sin_actualizar(conn: Connection) -> None:
    u = _usuario(conn)
    base = _base_id(conn)
    _insertar_destino(conn, _atencion(base, u["Id"]))

    res = sincronizar(conn, _export([u], [_atencion(base, u["Id"], Solucion="Corregida despues")]), aplicar=True)

    editadas = [i for i in res.incidencias if i.motivo == "editada_en_origen"]
    assert [i.origen_id for i in editadas] == [str(base)]
    assert "Solucion" in editadas[0].detalle
    assert _uno(conn, 'select "Solucion" from "Atenciones" where "Id" = :i', i=base) == "Cable cambiado"


def test_wilmercito_se_ignora(conn: Connection) -> None:
    u = _usuario(conn)
    wilmer = {"Id": 999_999_11, "Email": WILMERCITO_EMAIL, "DisplayName": "Wilmercito", "Role": "IA", "Activo": False}

    res = sincronizar(conn, _export([u, wilmer], []), aplicar=False)

    assert res.conteos["usuarios_ignorados"] == 1
    assert "usuario_falta_en_destino" not in _motivos(res)


def test_lab_atencion_nueva_pasa_por_el_cutover(conn: Connection) -> None:
    u = _usuario(conn)
    cat = int(_uno(conn, 'insert into "LabCategorias" ("Nombre","Activa","CreatedAt") values (\'Zsync Cat\', true, now()) returning "Id"'))
    lab = int(
        _uno(
            conn,
            'insert into "Laboratorios" ("Codigo","Nombre","Activa","FilasPc","ColsPc","CreatedAt") '
            "values ('ZSYNC-01', 'ZSYNC-01', true, 0, 0, now()) returning \"Id\"",
        )
    )
    _uno(conn, "insert into horarios.ambientes (codigo, nombre) values ('ZSYNC-01', 'Lab sync') returning id")
    lab_id = max(
        _contar(conn, 'select coalesce(max("Id"), 0) from "LabAtenciones"'),
        _contar(conn, 'select last_value from "LabAtenciones_Id_seq"'),
    ) + 1
    fila = {
        "Id": lab_id,
        "UsuarioId": u["Id"],
        "LaboratorioId": lab,
        "CategoriaId": cat,
        "AuxiliarNombre": "Zsync Auxiliar",
        "Descripcion": "Sin red",
        "Solucion": "Cable conectado",
        "Observaciones": None,
        "FueraDeTurno": False,
        "FechaRegistro": FECHA.isoformat(),
        "CreatedAt": CREADO.isoformat(),
        "Turno": "mañana",
        "MedioSolicitud": "Presencial",
        "PcNombre": None,
    }

    res = sincronizar(conn, _export([u], [], [fila]), aplicar=True)

    assert res.conteos["lab_nuevas"] == 1
    assert res.conteos["cutover_atenciones_nuevas"] == 1
    assert _contar(
        conn,
        "select count(*) from horarios.migracion_origen where origen = 'LabAtenciones' and origen_id = :i",
        i=str(lab_id),
    ) == 1

    otra = sincronizar(conn, _export([u], [], [fila]), aplicar=True)
    assert otra.conteos["lab_nuevas"] == 0
    assert otra.conteos["cutover_atenciones_nuevas"] == 0

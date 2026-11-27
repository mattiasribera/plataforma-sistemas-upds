"""Office assets (migration 0050): schema, history trigger, modules, FK links.

- schema: `horarios.activos` checks, uniques, trimming and `updated_at`;
- history trigger (alta / estado / area / responsable) attributed to the
  session user (perfil `por` + Usuarios `usuario_id`), origen from the setting
  `app.origen_activo` or the session;
- permission modules `inventario` and `actas`: Jefe and Técnico editar, the
  rest sin_acceso;
- FK columns `Atenciones.ActivoId` and `vencimientos.activo_id` (SET NULL).
"""

from collections.abc import Iterator
from typing import cast

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.db.base import SessionLocal
from tests.activos_util import (
    API,
    PREFIX,
    Entorno,
    auth,
    client,
    cuerpo,
    ejecutar_como,
    entero,
    filas,
    valor,
)


@pytest.fixture
def entorno() -> Iterator[Entorno]:
    e = Entorno()
    yield e
    e.limpiar()


_INSERT = """
insert into horarios.activos (codigo_activo, tipo, area_id, responsable)
values (:codigo, :tipo, :area, :responsable) returning id
"""


def _insertar(usuario_id: int, area: int, codigo: str, **extra: object) -> int:
    params: dict[str, object] = {
        "codigo": f"{PREFIX}{codigo}",
        "tipo": "pc",
        "area": area,
        "responsable": None,
        **extra,
    }
    return entero(ejecutar_como(usuario_id, _INSERT, params))


def _historial(activo_id: int) -> list[dict[str, object]]:
    return filas(
        """
        select h.campo, h.valor_anterior, h.valor_nuevo, h.detalle, h.origen,
               h.usuario_id, p.usuario_id as perfil_usuario
          from horarios.activos_historial h
          left join horarios.perfiles p on p.id = h.por
         where h.activo_id = :a
         order by h.id
        """,
        {"a": activo_id},
    )


# --- modules and permissions ------------------------------------------------------


def test_modules_registered_with_role_defaults() -> None:
    modulos = filas(
        """
        select codigo, etiqueta, nivel_maximo, orden from horarios.modulos
         where codigo in ('inventario', 'actas') order by orden
        """
    )
    roles = {
        (str(r["rol"]), str(r["modulo"])): r["nivel"]
        for r in filas(
            """
            select rol, modulo, nivel from horarios.permisos_rol
             where modulo in ('inventario', 'actas')
            """
        )
    }
    assert modulos == [
        {"codigo": "inventario", "etiqueta": "Inventario", "nivel_maximo": "editar", "orden": 20},
        {"codigo": "actas", "etiqueta": "Actas de entrega", "nivel_maximo": "editar", "orden": 21},
    ]
    assert valor("select count(*) from horarios.modulos") == 20  # 0060 dropped novedades
    for modulo in ("inventario", "actas"):
        assert roles[("admin", modulo)] == "editar"
        assert roles[("tecnico", modulo)] == "editar"
        for rol in ("encargado", "auxiliar", "decano"):
            assert roles[(rol, modulo)] == "sin_acceso"
        assert ("dashboard", modulo) not in roles
        assert ("invitado", modulo) not in roles


@pytest.mark.parametrize(
    ("role", "nivel"),
    [
        ("Jefe", "editar"),
        ("Tecnico", "editar"),
        ("Encargado", "sin_acceso"),
        ("Auxiliar", "sin_acceso"),
        ("Decano", "sin_acceso"),
        ("Invitado", "sin_acceso"),
    ],
)
def test_me_includes_inventario_and_actas(
    role: str, nivel: str, entorno: Entorno
) -> None:
    r = client.get(f"{API}/me", headers=auth(entorno.usuario(role)))
    assert r.status_code == 200, r.text
    permisos = cast(dict[str, str], cuerpo(r)["permisos"])
    assert permisos["inventario"] == nivel
    assert permisos["actas"] == nivel


# --- schema checks -----------------------------------------------------------------


@pytest.mark.parametrize(
    "extra",
    [
        {"tipo": "nevera"},
        {"estado": "perdido"},
        {"mac": "00:11:22:33:44"},
        {"fecha_compra": "2025-05-01", "garantia_hasta": "2025-04-01"},
        {"codigo_activo": "   "},
        {"marca": "x" * 61},
        {"notas": "x" * 501},
    ],
)
def test_checks_reject_invalid_rows(extra: dict[str, str], entorno: Entorno) -> None:
    area = entorno.area("Contabilidad")
    columnas: dict[str, object] = {
        "codigo_activo": f"{PREFIX}chk",
        "tipo": "pc",
        "area_id": area,
        **extra,
    }
    sql = (
        f"insert into horarios.activos ({', '.join(columnas)})"
        + f" values ({', '.join(f':{c}' for c in columnas)})"
    )
    with SessionLocal() as db, pytest.raises(IntegrityError):
        _ = db.execute(text(sql), columnas)
        db.commit()


_SERIE = "update horarios.activos set numero_serie = 'SN-ZZ-1' where codigo_activo = :c"


def test_codigo_and_serie_are_unique(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Caja")
    _ = _insertar(jefe.id, area, "U1")
    with pytest.raises(IntegrityError):
        _ = _insertar(jefe.id, area, "U1")
    _ = ejecutar_como(jefe.id, _SERIE, {"c": f"{PREFIX}U1"})
    _ = _insertar(jefe.id, area, "U2")  # NULL serials never collide
    _ = _insertar(jefe.id, area, "U3")
    with pytest.raises(IntegrityError):
        _ = ejecutar_como(jefe.id, _SERIE, {"c": f"{PREFIX}U2"})


def test_codigo_is_trimmed_and_updated_at_moves(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Rectorado")
    activo = entero(
        ejecutar_como(
            jefe.id,
            """
            insert into horarios.activos (codigo_activo, tipo, area_id, numero_serie)
            values (:c, 'laptop', :a, '  ') returning id
            """,
            {"c": f"  {PREFIX}T1  ", "a": area},
        )
    )
    antes = filas(
        """
        select codigo_activo, numero_serie, estado, updated_at
          from horarios.activos where id = :id
        """,
        {"id": activo},
    )[0]
    assert antes["codigo_activo"] == f"{PREFIX}T1"
    assert antes["numero_serie"] is None
    assert antes["estado"] == "operativo"
    _ = ejecutar_como(
        jefe.id, "update horarios.activos set notas = 'x' where id = :id", {"id": activo}
    )
    assert valor(
        "select updated_at > :antes from horarios.activos where id = :id",
        {"id": activo, "antes": antes["updated_at"]},
    )


# --- history trigger ---------------------------------------------------------------


def test_history_records_alta_and_tracked_fields(entorno: Entorno) -> None:
    tecnico = entorno.usuario("Tecnico")
    _ = client.get(f"{API}/me", headers=auth(tecnico))  # creates the perfil
    origen = entorno.area("Biblioteca")
    destino = entorno.area("Sistemas")
    activo = _insertar(tecnico.id, origen, "H1", responsable="Ana")
    _ = ejecutar_como(
        tecnico.id,
        """
        update horarios.activos
           set estado = 'mantenimiento', area_id = :d, responsable = 'Luis',
               notas = 'solo notas'
         where id = :id
        """,
        {"d": destino, "id": activo},
    )
    # A change outside estado/area/responsable writes no history
    _ = ejecutar_como(
        tecnico.id, "update horarios.activos set notas = 'otra' where id = :id", {"id": activo}
    )
    historial = _historial(activo)
    assert [f["campo"] for f in historial] == ["alta", "estado", "area", "responsable"]
    alta, estado, area, responsable = historial
    assert (alta["origen"], alta["valor_nuevo"]) == ("alta", "operativo")
    assert (estado["valor_anterior"], estado["valor_nuevo"]) == ("operativo", "mantenimiento")
    assert (area["valor_anterior"], area["valor_nuevo"]) == (str(origen), str(destino))
    assert area["detalle"] == f"Biblioteca {entorno.tag} → Sistemas {entorno.tag}"
    assert (responsable["valor_anterior"], responsable["valor_nuevo"]) == ("Ana", "Luis")
    assert {f["origen"] for f in historial[1:]} == {"manual"}
    for fila in historial:
        assert fila["usuario_id"] == tecnico.id
        assert fila["perfil_usuario"] == tecnico.id


def test_history_origin_follows_session_setting(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")  # no perfil yet: attributed by usuario_id only
    area = entorno.area("Archivo")
    activo = entero(
        ejecutar_como(
            jefe.id,
            """
            with origen as (select set_config('app.origen_activo', 'importacion', true))
            insert into horarios.activos (codigo_activo, tipo, area_id)
            select :c, 'ups', :a from origen returning id
            """,
            {"c": f"{PREFIX}O1", "a": area},
        )
    )
    primera = _historial(activo)[0]
    assert (primera["origen"], primera["usuario_id"]) == ("importacion", jefe.id)
    # Without a session user nor a setting: sistema (direct SQL)
    _ = ejecutar_como(
        None, "update horarios.activos set estado = 'baja' where id = :id", {"id": activo}
    )
    ultima = _historial(activo)[-1]
    assert (ultima["campo"], ultima["origen"], ultima["usuario_id"]) == (
        "estado",
        "sistema",
        None,
    )


# --- FK columns ----------------------------------------------------------------------


def test_fk_columns_are_set_null_on_delete(entorno: Entorno) -> None:
    jefe = entorno.usuario("Jefe")
    area = entorno.area("Finanzas")
    activo = _insertar(jefe.id, area, "F1")
    venc = entero(
        ejecutar_como(
            jefe.id,
            """
            insert into horarios.vencimientos (tipo, nombre, fecha_vencimiento, activo_id)
            values ('garantia', 'zzact-venc-fk', current_date + 400, :a) returning id
            """,
            {"a": activo},
        )
    )
    atencion = entero(
        ejecutar_como(
            jefe.id,
            """
            insert into "Atenciones" ("UsuarioId", "AreaSolicitante", "MedioSolicitud",
                "UsuarioSolicitante", "Categoria", "Descripcion", "Solucion",
                "FueraDeTurno", "FechaRegistro", "CreatedAt", "Estado", "ActivoId")
            values (:u, 'x', 'Interno', 'ADM', 'Otros', 'zzact', 'ok', false,
                    current_date, now(), 'resuelta', :a)
            returning "Id"
            """,
            {"u": jefe.id, "a": activo},
        )
    )
    _ = ejecutar_como(jefe.id, "delete from horarios.activos where id = :a returning id", {"a": activo})
    assert valor("select activo_id from horarios.vencimientos where id = :v", {"v": venc}) is None
    assert valor('select "ActivoId" from "Atenciones" where "Id" = :i', {"i": atencion}) is None
    assert _historial(activo) == []  # the history goes with the asset

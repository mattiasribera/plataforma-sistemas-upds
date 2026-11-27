"""Incremental sync of the OLD Soporte production into the unified DB.

Input: a JSON export of the old Soporte database
(`Atenciones` with every 0020 column, `LabAtenciones`, `Usuarios` without
secrets). The sync is insert-only and idempotent:

- Atenciones: a source row whose Id is missing in the target is inserted with
  the same Id, filled like the 0044 backfill filled every legacy ticket
  (Estado 'resuelta', ResueltaEn = FechaRegistro at 12:00 La Paz, the other
  post-0020 columns NULL). Its users must exist in the target with the same Id
  and email, and its Area/Grupo/GrupoPadre must exist; otherwise the row is
  skipped and reported. A target row with the same Id is never overwritten:
  another ticket (UsuarioId or CreatedAt differ) is a `conflicto_id`, the same
  ticket edited afterwards is `editada_en_origen` (changed columns listed).
- LabAtenciones: a source row neither in the target table nor already moved
  (`horarios.migracion_origen`, origen 'LabAtenciones') is inserted with its
  Id and moved by the existing cutover step (`migracion_soporte`).
- Usuarios: never written. Source users missing (or with another email) in
  the target are reported; the Wilmercito placeholder removed by 0049 is
  ignored.

Sequences are advanced (never lowered) only when applying: setval is not
transactional, so a dry-run must not touch them. The caller owns the
transaction: commit after an applied run, roll back otherwise.
"""

import json
from collections.abc import Mapping
from datetime import date, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import Connection, text

from app.services.atenciones_pendientes import HORA_RESUELTA_ATRASADA
from app.services.horarios import LA_PAZ
from app.services.migracion_soporte import (
    ORIGEN_ATENCION,
    Personas,
    Resultado,
    _mapear_laboratorios,  # pyright: ignore[reportPrivateUsage]
    _migrar_atenciones,  # pyright: ignore[reportPrivateUsage]
)

WILMERCITO_EMAIL = "wilmercito@sistema.upds.edu.bo"

# Columns of public."Atenciones" at 0020 (the old production schema).
ATENCION_COLUMNAS = (
    "Id",
    "UsuarioId",
    "GrupoPadreId",
    "GrupoId",
    "AreaId",
    "AreaSolicitante",
    "MedioSolicitud",
    "UsuarioSolicitante",
    "Categoria",
    "Descripcion",
    "Solucion",
    "Observaciones",
    "EnlaceApoyo",
    "ColaboradorId",
    "FueraDeTurno",
    "FechaRegistro",
    "CreatedAt",
)
LAB_COLUMNAS = (
    "Id",
    "UsuarioId",
    "LaboratorioId",
    "CategoriaId",
    "AuxiliarNombre",
    "Descripcion",
    "Solucion",
    "Observaciones",
    "FueraDeTurno",
    "FechaRegistro",
    "CreatedAt",
    "Turno",
    "MedioSolicitud",
    "PcNombre",
)
USUARIO_COLUMNAS = ("Id", "Email", "DisplayName", "Role", "Activo")
# Same Id, same ticket: who logged it and when.
IDENTIDAD = ("UsuarioId", "CreatedAt")
# Optional catalog references: (column, table).
CATALOGOS = (("AreaId", "Areas"), ("GrupoId", "Grupos"), ("GrupoPadreId", "GruposPadres"))


def leer_export(ruta: Path) -> dict[str, Any]:
    datos = json.loads(ruta.read_text(encoding="utf-8"))
    if not isinstance(datos, dict):
        raise ValueError(f"{ruta}: se esperaba un objeto JSON")
    for clave in ("Atenciones", "LabAtenciones", "Usuarios"):
        if not isinstance(datos.get(clave), list):  # pyright: ignore[reportUnknownMemberType]
            raise ValueError(f"{ruta}: falta la lista {clave!r}")
    return datos  # pyright: ignore[reportUnknownVariableType]


def _valor(columna: str, valor: Any) -> Any:
    """Source JSON value → the Python value the target row returns."""
    if valor is None:
        return None
    if columna == "FechaRegistro":
        return date.fromisoformat(str(valor))
    if columna == "CreatedAt":
        return datetime.fromisoformat(str(valor))
    return valor


def _normalizar(fila: Mapping[str, Any], columnas: tuple[str, ...]) -> dict[str, Any]:
    faltan = [c for c in columnas if c not in fila]
    if faltan:
        raise ValueError(f"fila {fila.get('Id')!r} sin columnas {faltan}")
    return {c: _valor(c, fila[c]) for c in columnas}


def _ids(conn: Connection, tabla: str) -> set[int]:
    return {int(i) for i in conn.execute(text(f'select "Id" from "{tabla}"')).scalars()}


def _columnas(columnas: tuple[str, ...]) -> str:
    return ", ".join(f'"{c}"' for c in columnas)


def _parametros(columnas: tuple[str, ...]) -> str:
    return ", ".join(f":{c}" for c in columnas)


def _avanzar_secuencia(conn: Connection, tabla: str) -> None:
    """setval to max(Id), never below the sequence's current value."""
    seq = str(
        conn.execute(
            text("select pg_get_serial_sequence(:t, 'Id')"), {"t": f'public."{tabla}"'}
        ).scalar_one()
    )
    conn.execute(
        text(
            f'select setval(cast(:s as regclass), greatest((select coalesce(max("Id"), 1) '
            f'from "{tabla}"), (select last_value from {seq})))'
        ),
        {"s": seq},
    )


def _usuarios(
    conn: Connection, origen: list[dict[str, Any]], res: Resultado
) -> set[int]:
    """Report source users the target lacks; return the source user ids that
    are safe to reference (same Id and email in the target)."""
    destino = {
        int(f.Id): str(f.Email).lower()
        for f in conn.execute(text('select "Id", "Email" from "Usuarios"'))
    }
    validos: set[int] = set()
    for fila in origen:
        u = _normalizar(fila, USUARIO_COLUMNAS)
        res.conteos["usuarios_origen"] += 1
        email = str(u["Email"]).lower()
        if email == WILMERCITO_EMAIL:
            res.conteos["usuarios_ignorados"] += 1
            continue
        actual = destino.get(int(u["Id"]))
        if actual == email:
            validos.add(int(u["Id"]))
        elif actual is None:
            res.reportar("usuarios", u["Id"], "usuario_falta_en_destino", u["Email"])
        else:
            res.reportar(
                "usuarios", u["Id"], "usuario_distinto", f"origen {u['Email']} · destino {actual}"
            )
    return validos


def _atenciones(
    conn: Connection, origen: list[dict[str, Any]], usuarios: set[int], res: Resultado
) -> None:
    destino = {
        int(f["Id"]): f
        for f in conn.execute(
            text(f'select {_columnas(ATENCION_COLUMNAS)} from "Atenciones"')
        ).mappings()
    }
    catalogos = {tabla: _ids(conn, tabla) for _, tabla in CATALOGOS}
    vistos: set[int] = set()
    insertar: list[dict[str, Any]] = []
    for fila in origen:
        a = _normalizar(fila, ATENCION_COLUMNAS)
        oid = int(a["Id"])
        vistos.add(oid)
        res.conteos["atenciones_origen"] += 1
        actual = destino.get(oid)
        if actual is not None:
            distintas = [c for c in ATENCION_COLUMNAS if actual[c] != a[c]]
            if not distintas:
                res.conteos["atenciones_iguales"] += 1
            elif any(c in IDENTIDAD for c in distintas):
                res.conteos["atenciones_conflicto"] += 1
                res.reportar("atenciones", oid, "conflicto_id", ", ".join(distintas))
            else:
                res.conteos["atenciones_editadas"] += 1
                res.reportar("atenciones", oid, "editada_en_origen", ", ".join(distintas))
            continue
        faltan = [
            f"{c}={a[c]}"
            for c in ("UsuarioId", "ColaboradorId")
            if a[c] is not None and int(a[c]) not in usuarios
        ]
        if faltan:
            res.conteos["atenciones_omitidas"] += 1
            res.reportar("atenciones", oid, "usuario_sin_destino", ", ".join(faltan))
            continue
        sin_catalogo = [
            f"{c}={a[c]}"
            for c, tabla in CATALOGOS
            if a[c] is not None and int(a[c]) not in catalogos[tabla]
        ]
        if sin_catalogo:
            res.conteos["atenciones_omitidas"] += 1
            res.reportar("atenciones", oid, "catalogo_sin_destino", ", ".join(sin_catalogo))
            continue
        a["ResueltaEn"] = datetime.combine(a["FechaRegistro"], HORA_RESUELTA_ATRASADA, LA_PAZ)
        insertar.append(a)

    for a in insertar:
        columnas = (*ATENCION_COLUMNAS, "ResueltaEn")
        conn.execute(
            text(
                f'insert into "Atenciones" ({_columnas(columnas)}, "Estado") '
                f"values ({_parametros(columnas)}, 'resuelta')"
            ),
            a,
        )
        res.conteos["atenciones_nuevas"] += 1
    for oid in sorted(set(destino) - vistos):
        res.conteos["atenciones_solo_en_destino"] += 1
        res.reportar("atenciones", oid, "solo_en_destino", destino[oid]["CreatedAt"])
    if insertar and res.aplicado:
        _avanzar_secuencia(conn, "Atenciones")


def _lab_atenciones(conn: Connection, origen: list[dict[str, Any]], res: Resultado) -> None:
    en_tabla = _ids(conn, "LabAtenciones")
    movidas = {
        str(i)
        for i in conn.execute(
            text("select origen_id from horarios.migracion_origen where origen = :o"),
            {"o": ORIGEN_ATENCION},
        ).scalars()
    }
    labs = _ids(conn, "Laboratorios")
    categorias = _ids(conn, "LabCategorias")
    usuarios = _ids(conn, "Usuarios")
    nuevas = 0
    for fila in origen:
        a = _normalizar(fila, LAB_COLUMNAS)
        oid = int(a["Id"])
        res.conteos["lab_origen"] += 1
        if oid in en_tabla or str(oid) in movidas:
            res.conteos["lab_existentes"] += 1
            continue
        faltan = [
            f"{c}={a[c]}"
            for c, ids in (
                ("UsuarioId", usuarios),
                ("LaboratorioId", labs),
                ("CategoriaId", categorias),
            )
            if int(a[c]) not in ids
        ]
        if faltan:
            res.conteos["lab_omitidas"] += 1
            res.reportar("lab_atenciones", oid, "referencia_sin_destino", ", ".join(faltan))
            continue
        conn.execute(
            text(
                f'insert into "LabAtenciones" ({_columnas(LAB_COLUMNAS)}) '
                f"values ({_parametros(LAB_COLUMNAS)})"
            ),
            a,
        )
        nuevas += 1
    res.conteos["lab_nuevas"] += nuevas
    if nuevas and res.aplicado:
        _avanzar_secuencia(conn, "LabAtenciones")
    _cutover(conn, res)


def _cutover(conn: Connection, res: Resultado) -> None:
    """Move every LabAtenciones row not yet in horarios.atenciones, with the
    existing cutover step (no-op when nothing is pending)."""
    pendientes = int(
        conn.execute(
            text(
                'select count(*) from "LabAtenciones" a where not exists (select 1 from '
                "horarios.migracion_origen m where m.origen = :o and m.origen_id = a.\"Id\"::text)"
            ),
            {"o": ORIGEN_ATENCION},
        ).scalar_one()
    )
    if not pendientes:
        return
    sub = Resultado(aplicado=res.aplicado)
    _migrar_atenciones(conn, sub, _mapear_laboratorios(conn, sub), Personas(conn))
    for clave, total in sub.conteos.items():
        res.conteos[f"cutover_{clave}"] += total
    res.incidencias.extend(sub.incidencias)


def sincronizar(conn: Connection, datos: Mapping[str, Any], aplicar: bool) -> Resultado:
    """Run the whole sync on `conn` (see the module docstring)."""
    res = Resultado(aplicado=aplicar)
    usuarios = _usuarios(conn, list(datos["Usuarios"]), res)
    _atenciones(conn, list(datos["Atenciones"]), usuarios, res)
    _lab_atenciones(conn, list(datos["LabAtenciones"]), res)
    return res

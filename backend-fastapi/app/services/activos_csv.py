"""CSV import of office assets (module inventario, migration 0050).

File: UTF-8 with or without BOM; delimiter `;` or `,`, taken from the header
(the one that appears more). Columns (any order, names case-insensitive):
codigo_activo, tipo, marca, modelo, numero_serie, area, responsable,
ubicacion, estado, fecha_compra, garantia_hasta, ip, mac, notas. Required:
codigo_activo, tipo, area. `area` is an Areas.Codigo or an exact Nombre.
Dates: YYYY-MM-DD or DD/MM/YYYY. Blank estado = operativo.

Validation reuses `ActivoIn` and adds what needs the whole file or the DB:
área lookup and duplicated código / serie (in the file or already stored).
Nothing is upserted: a duplicate is a row error. The real import runs only
when every row is valid, in one transaction, with `app.origen_activo =
'importacion'` so the history trigger tags the alta rows.

The legacy Soporte CSV (`csv_import.py`) is a fixed-column, latin-1 parser;
only its BOM check idea is shared.
"""

import csv
import io
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import cast

from pydantic import ValidationError
from pydantic_core import ErrorDetails
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.schemas.asignacion.activos import (
    ESTADOS_ACTIVO,
    GARANTIA_ANTES,
    TIPOS_ACTIVO,
    ActivoIn,
)
from app.services.activos import COLUMNAS

COLUMNAS_CSV: tuple[str, ...] = (
    "codigo_activo",
    "tipo",
    "marca",
    "modelo",
    "numero_serie",
    "area",
    "responsable",
    "ubicacion",
    "estado",
    "fecha_compra",
    "garantia_hasta",
    "ip",
    "mac",
    "notas",
)
OBLIGATORIAS: tuple[str, ...] = ("codigo_activo", "tipo", "area")
MAX_FILAS = 2000
MAX_BYTES = 2 * 1024 * 1024
BOM = b"\xef\xbb\xbf"

_ETIQUETAS: dict[str, str] = {
    "codigo_activo": "código de activo",
    "tipo": "tipo",
    "marca": "marca",
    "modelo": "modelo",
    "numero_serie": "número de serie",
    "area_id": "área",
    "responsable": "responsable",
    "ubicacion": "ubicación",
    "estado": "estado",
    "fecha_compra": "fecha de compra",
    "garantia_hasta": "garantía hasta",
    "ip": "IP",
    "mac": "MAC",
    "notas": "notas",
}


class ArchivoInvalido(ValueError):
    """The file as a whole cannot be read (encoding, header, size)."""


@dataclass
class FilaImportacion:
    fila: int
    codigo_activo: str
    numero_serie: str | None = None
    errores: list[str] = field(default_factory=list)
    datos: ActivoIn | None = None

    def resumen(self) -> dict[str, object]:
        return {
            "fila": self.fila,
            "codigo_activo": self.codigo_activo,
            "estado": "error" if self.errores else "ok",
            "errores": self.errores,
        }


def plantilla() -> bytes:
    """Header-only template, UTF-8 with BOM (Excel opens it with accents) and `;`."""
    return BOM + (";".join(COLUMNAS_CSV) + "\r\n").encode("utf-8")


def _texto(contenido: bytes) -> str:
    try:
        return contenido.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ArchivoInvalido(
            "El archivo no está en UTF-8. Guárdalo como «CSV UTF-8» e inténtalo de nuevo."
        ) from None


def _fecha(valor: str) -> date | str:
    """ISO or DD/MM/YYYY; anything else is returned as is so the schema rejects it."""
    for formato in ("%Y-%m-%d", "%d/%m/%Y"):
        try:
            # Only the calendar date is kept, so the missing timezone is irrelevant.
            return datetime.strptime(valor, formato).date()  # noqa: DTZ007
        except ValueError:
            continue
    return valor


def _mensaje(error: ErrorDetails) -> str:
    loc = error["loc"]
    campo = str(loc[0]) if loc else ""
    etiqueta = _ETIQUETAS.get(campo, campo)
    tipo = error["type"]
    if tipo == "value_error":
        # Our own validators already speak Spanish ("Value error, <mensaje>")
        return error["msg"].removeprefix("Value error, ")
    if campo == "tipo":
        return f"Tipo no válido: usa {', '.join(TIPOS_ACTIVO)}."
    if campo == "estado":
        return f"Estado no válido: usa {', '.join(ESTADOS_ACTIVO)}."
    if campo == "mac":
        return "La MAC no es válida (ejemplo: AA:BB:CC:DD:EE:FF)."
    if campo in ("fecha_compra", "garantia_hasta"):
        return f"La {etiqueta} no es una fecha válida (AAAA-MM-DD o DD/MM/AAAA)."
    if tipo == "string_too_long":
        return f"El campo {etiqueta} es demasiado largo."
    return f"El campo {etiqueta} no es válido."


def _areas(db: Session) -> tuple[dict[str, int], dict[str, list[int]]]:
    por_codigo: dict[str, int] = {}
    por_nombre: dict[str, list[int]] = {}
    for fila in db.execute(text('select "Id", "Codigo", "Nombre" from "Areas"')).all():
        area_id, codigo, nombre = cast(tuple[int, str, str], tuple(fila))
        por_codigo[codigo.strip().lower()] = area_id
        por_nombre.setdefault(nombre.strip(), []).append(area_id)
    return por_codigo, por_nombre


def _existentes(db: Session, columna: str, valores: set[str]) -> set[str]:
    if not valores:
        return set()
    sql = text(f"select {columna} from horarios.activos where {columna} = any(:v)")
    encontrados = cast(list[str], list(db.execute(sql, {"v": list(valores)}).scalars()))
    return set(encontrados)


def validar(db: Session, contenido: bytes) -> list[FilaImportacion]:
    """Every data row with its errors (empty list = valid). Raises ArchivoInvalido."""
    texto = _texto(contenido)
    primera = texto.split("\n", 1)[0]
    delimitador = ";" if primera.count(";") >= primera.count(",") else ","
    lector = csv.reader(io.StringIO(texto), delimiter=delimitador)
    try:
        cabecera = [c.strip().lower() for c in next(lector)]
    except StopIteration:
        raise ArchivoInvalido("El archivo está vacío.") from None
    faltan = [c for c in OBLIGATORIAS if c not in cabecera]
    if faltan:
        raise ArchivoInvalido(
            f"Faltan columnas obligatorias: {', '.join(faltan)}. Descarga la plantilla."
        )
    desconocidas = [c for c in cabecera if c and c not in COLUMNAS_CSV]
    if desconocidas:
        raise ArchivoInvalido(f"Columnas desconocidas: {', '.join(desconocidas)}.")

    por_codigo, por_nombre = _areas(db)
    resultado: list[FilaImportacion] = []
    for numero, valores in enumerate(lector, start=2):
        if not any(v.strip() for v in valores):
            continue
        if len(resultado) >= MAX_FILAS:
            raise ArchivoInvalido(f"El archivo supera el máximo de {MAX_FILAS} filas.")
        crudo = {
            col: (valores[i].strip() if i < len(valores) else "")
            for i, col in enumerate(cabecera)
            if col
        }
        fila = FilaImportacion(
            fila=numero,
            codigo_activo=crudo.get("codigo_activo", ""),
            numero_serie=crudo.get("numero_serie") or None,
        )
        if len(valores) > len(cabecera):
            fila.errores.append("La fila tiene más columnas que la cabecera.")
        area_texto = crudo.get("area", "")
        area_id = por_codigo.get(area_texto.lower())
        if area_id is None:
            candidatas = por_nombre.get(area_texto, [])
            if len(candidatas) == 1:
                area_id = candidatas[0]
            elif len(candidatas) > 1:
                fila.errores.append(
                    f"Hay varias áreas llamadas «{area_texto}»: usa su código."
                )
            else:
                fila.errores.append(
                    f"El área «{area_texto}» no existe (usa el código o el nombre exacto)."
                )
        datos: dict[str, object] = {
            c: crudo[c] for c in COLUMNAS_CSV if c in crudo and c != "area" and crudo[c]
        }
        for clave in ("tipo", "estado"):
            if clave in datos:
                datos[clave] = str(datos[clave]).lower()
        for clave in ("fecha_compra", "garantia_hasta"):
            if clave in datos:
                datos[clave] = _fecha(str(datos[clave]))
        datos["area_id"] = area_id if area_id is not None else 0
        compra, garantia = datos.get("fecha_compra"), datos.get("garantia_hasta")
        if isinstance(compra, date) and isinstance(garantia, date) and garantia < compra:
            # The schema's cross-field check only runs when every field is valid
            fila.errores.append(GARANTIA_ANTES)
        try:
            fila.datos = ActivoIn.model_validate(datos)
        except ValidationError as exc:
            for mensaje in (_mensaje(e) for e in exc.errors() if e["loc"] != ("area_id",)):
                if mensaje not in fila.errores:
                    fila.errores.append(mensaje)
        resultado.append(fila)

    _duplicados(db, resultado)
    return resultado


def _duplicados(db: Session, filas: list[FilaImportacion]) -> None:
    """Repeated código / serie inside the file or already stored: row errors."""
    vistos_codigo: dict[str, int] = {}
    vistos_serie: dict[str, int] = {}
    for fila in filas:
        codigo, serie = fila.codigo_activo, fila.numero_serie
        if codigo:
            if codigo in vistos_codigo:
                fila.errores.append(
                    f"Código repetido en el archivo (fila {vistos_codigo[codigo]})."
                )
            else:
                vistos_codigo[codigo] = fila.fila
        if serie is not None:
            if serie in vistos_serie:
                fila.errores.append(
                    f"Número de serie repetido en el archivo (fila {vistos_serie[serie]})."
                )
            else:
                vistos_serie[serie] = fila.fila
    codigos = _existentes(db, "codigo_activo", set(vistos_codigo))
    series = _existentes(db, "numero_serie", set(vistos_serie))
    for fila in filas:
        if fila.codigo_activo in codigos:
            fila.errores.append("Ya existe un activo con este código (no se actualiza).")
        if fila.numero_serie in series:
            fila.errores.append("Ya existe un activo con este número de serie.")


def reporte(filas: list[FilaImportacion], importados: int = 0) -> dict[str, object]:
    con_errores = sum(1 for f in filas if f.errores)
    return {
        "total": len(filas),
        "validas": len(filas) - con_errores,
        "con_errores": con_errores,
        "importados": importados,
        "filas": [f.resumen() for f in filas],
    }


def importar(db: Session, filas: list[FilaImportacion]) -> int:
    """Insert every (already valid) row in the caller's open transaction."""
    _ = db.execute(text("select set_config('app.origen_activo', 'importacion', true)"))
    sql = text(
        f"insert into horarios.activos ({', '.join(COLUMNAS)})"
        + f" values ({', '.join(f':{c}' for c in COLUMNAS)})"
    )
    total = 0
    for fila in filas:
        if fila.datos is not None:
            _ = db.execute(sql, fila.datos.model_dump())
            total += 1
    return total

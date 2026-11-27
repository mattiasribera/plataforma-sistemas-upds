"""Input schemas of the office assets (horarios.activos, migration 0050).

Lengths, choices and the MAC pattern repeat the DB checks so the API answers
422 with a field error before reaching Postgres. Texts are trimmed and blank
optional texts become NULL; the IP is normalised to its host form.
"""

import ipaddress
from datetime import date
from typing import Annotated, ClassVar, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

TipoActivo = Literal[
    "pc",
    "laptop",
    "impresora",
    "multifuncional",
    "proyector",
    "monitor",
    "red",
    "ups",
    "otro",
]
EstadoActivo = Literal["operativo", "mantenimiento", "en_deposito", "baja"]
TIPOS_ACTIVO: tuple[str, ...] = (
    "pc",
    "laptop",
    "impresora",
    "multifuncional",
    "proyector",
    "monitor",
    "red",
    "ups",
    "otro",
)
ESTADOS_ACTIVO: tuple[str, ...] = ("operativo", "mantenimiento", "en_deposito", "baja")
GARANTIA_ANTES = "La garantía no puede terminar antes de la fecha de compra."
MAC_PATRON = r"^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$"

_TEXTOS_OPCIONALES = (
    "marca",
    "modelo",
    "numero_serie",
    "responsable",
    "ubicacion",
    "mac",
    "notas",
)


def texto_opcional(valor: str | None) -> str | None:
    """Trimmed text, or None when blank."""
    if valor is None:
        return None
    valor = valor.strip()
    return valor or None


def ip_normalizada(valor: str | None) -> str | None:
    """The address in canonical form; ValueError (Spanish) when it is not one."""
    valor = texto_opcional(valor)
    if valor is None:
        return None
    try:
        return str(ipaddress.ip_address(valor))
    except ValueError:
        raise ValueError("La IP no es válida (ejemplo: 192.168.1.20).") from None


def _codigo(valor: str) -> str:
    valor = valor.strip()
    if not valor:
        raise ValueError("El código de activo es obligatorio.")
    return valor


def _fechas(compra: date | None, garantia: date | None) -> None:
    if compra is not None and garantia is not None and garantia < compra:
        raise ValueError(GARANTIA_ANTES)


class _Campos(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    @field_validator(*_TEXTOS_OPCIONALES, mode="before", check_fields=False)
    @classmethod
    def _textos(cls, valor: object) -> object:
        return texto_opcional(valor) if isinstance(valor, str) else valor

    @field_validator("ip", mode="before", check_fields=False)
    @classmethod
    def _ip(cls, valor: object) -> object:
        return ip_normalizada(valor) if isinstance(valor, str) else valor


class ActivoIn(_Campos):
    """A new asset; estado defaults to operativo."""

    codigo_activo: Annotated[str, Field(max_length=40)]
    tipo: TipoActivo
    marca: Annotated[str | None, Field(max_length=60)] = None
    modelo: Annotated[str | None, Field(max_length=60)] = None
    numero_serie: Annotated[str | None, Field(max_length=60)] = None
    area_id: int
    responsable: Annotated[str | None, Field(max_length=120)] = None
    ubicacion: Annotated[str | None, Field(max_length=120)] = None
    estado: EstadoActivo = "operativo"
    fecha_compra: date | None = None
    garantia_hasta: date | None = None
    ip: str | None = None
    mac: Annotated[str | None, Field(pattern=MAC_PATRON)] = None
    notas: Annotated[str | None, Field(max_length=500)] = None

    @field_validator("codigo_activo")
    @classmethod
    def _codigo_activo(cls, valor: str) -> str:
        return _codigo(valor)

    @model_validator(mode="after")
    def _garantia(self) -> Self:
        _fechas(self.fecha_compra, self.garantia_hasta)
        return self


class ActivoPatch(_Campos):
    """Partial update: only the fields sent change (null clears an optional one)."""

    codigo_activo: Annotated[str | None, Field(max_length=40)] = None
    tipo: TipoActivo | None = None
    marca: Annotated[str | None, Field(max_length=60)] = None
    modelo: Annotated[str | None, Field(max_length=60)] = None
    numero_serie: Annotated[str | None, Field(max_length=60)] = None
    area_id: int | None = None
    responsable: Annotated[str | None, Field(max_length=120)] = None
    ubicacion: Annotated[str | None, Field(max_length=120)] = None
    estado: EstadoActivo | None = None
    fecha_compra: date | None = None
    garantia_hasta: date | None = None
    ip: str | None = None
    mac: Annotated[str | None, Field(pattern=MAC_PATRON)] = None
    notas: Annotated[str | None, Field(max_length=500)] = None

    @field_validator("codigo_activo")
    @classmethod
    def _codigo_activo(cls, valor: str | None) -> str | None:
        return None if valor is None else _codigo(valor)

    @model_validator(mode="after")
    def _obligatorios(self) -> Self:
        for campo in ("codigo_activo", "tipo", "area_id", "estado"):
            if campo in self.model_fields_set and getattr(self, campo) is None:
                raise ValueError(f"El campo {campo} no puede quedar vacío.")
        _fechas(self.fecha_compra, self.garantia_hasta)
        return self

    def cambios(self) -> dict[str, object]:
        """Only the fields the client sent."""
        return self.model_dump(include=self.model_fields_set)

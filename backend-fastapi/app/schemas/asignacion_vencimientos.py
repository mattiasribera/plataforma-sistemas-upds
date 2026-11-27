"""Input schemas of the expirations tracking (vencimientos, migration 0043).

Lengths and ranges are repeated from the DB checks so the API answers 422 with
a field error before reaching Postgres; texts are trimmed and blank optional
texts become NULL.
"""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

TipoVencimiento = Literal[
    "licencia", "certificado", "garantia", "contrato", "dominio", "otro"
]
Costo = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]


def _opcional(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


class VencimientoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tipo: TipoVencimiento
    nombre: Annotated[str, Field(max_length=150)]
    proveedor: Annotated[str | None, Field(max_length=150)] = None
    fecha_vencimiento: date
    renovacion_automatica: bool = False
    costo: Costo | None = None
    moneda: Annotated[str, Field(pattern=r"^[A-Z]{3}$")] = "BOB"
    responsable_id: int | None = None
    ambiente_id: int | None = None
    # Office asset it covers (horarios.activos, 0050), e.g. a warranty
    activo_id: int | None = None
    notas: Annotated[str | None, Field(max_length=2000)] = None

    @field_validator("nombre")
    @classmethod
    def _nombre(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("El nombre es obligatorio.")
        return value

    @field_validator("proveedor", "notas")
    @classmethod
    def _textos(cls, value: str | None) -> str | None:
        return _opcional(value)


class RenovacionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    fecha_nueva: date
    costo: Costo | None = None
    nota: Annotated[str | None, Field(max_length=500)] = None

    @field_validator("nota")
    @classmethod
    def _nota(cls, value: str | None) -> str | None:
        return _opcional(value)

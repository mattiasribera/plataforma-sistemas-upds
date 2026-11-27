"""Input schemas of the actas de entrega (horarios.actas / actas_items, 0052).

Lengths and the item shape repeat the DB checks so the API answers 422 with a
Spanish field error before reaching Postgres. Texts are trimmed and blank
optional texts become NULL.
"""

from typing import Annotated, ClassVar, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.asignacion.activos import texto_opcional
from app.schemas.asignacion.insumos import CANTIDAD_MAX

EstadoActa = Literal["borrador", "emitida", "anulada"]
TipoActa = Literal["entrega", "devolucion"]
EstadoDestino = Literal["en_deposito", "baja"]
TipoFirma = Literal["dibujada", "foto"]

MAX_ITEMS = 100
_TEXTOS_OPCIONALES = ("receptor_ci", "receptor_cargo", "ubicacion_destino", "observaciones")


def _receptor(valor: str) -> str:
    valor = valor.strip()
    if len(valor) < 2:
        raise ValueError("El nombre del receptor debe tener al menos 2 caracteres.")
    return valor


class ItemIn(BaseModel):
    """One line: an asset (cantidad 1) or an insumo amount. `estado_destino` is the
    asset's state after a devolución (required there, refused in an entrega: the
    service checks it against the acta tipo)."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    activo_id: int | None = None
    insumo_id: int | None = None
    cantidad: Annotated[int, Field(ge=1, le=CANTIDAD_MAX)] = 1
    estado_destino: EstadoDestino | None = None

    @model_validator(mode="after")
    def _forma(self) -> Self:
        if (self.activo_id is None) == (self.insumo_id is None):
            raise ValueError("Cada línea lleva un activo o un insumo.")
        if self.activo_id is not None and self.cantidad != 1:
            raise ValueError("Un activo se entrega con cantidad 1.")
        if self.insumo_id is not None and self.estado_destino is not None:
            raise ValueError("El estado destino solo aplica a un activo.")
        return self


def _sin_repetidos(items: list[ItemIn] | None) -> None:
    activos: set[int] = set()
    insumos: set[int] = set()
    for item in items or []:
        if item.activo_id is not None:
            if item.activo_id in activos:
                raise ValueError("Hay un activo repetido en el acta.")
            activos.add(item.activo_id)
        if item.insumo_id is not None:
            if item.insumo_id in insumos:
                raise ValueError("Hay un insumo repetido en el acta: suma las cantidades.")
            insumos.add(item.insumo_id)


class _Campos(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    @field_validator(*_TEXTOS_OPCIONALES, mode="before", check_fields=False)
    @classmethod
    def _textos(cls, valor: object) -> object:
        return texto_opcional(valor) if isinstance(valor, str) else valor


class ActaIn(_Campos):
    """A new borrador (items may be empty until it is emitted). The tipo is fixed
    here: a devolución `area_id` is the destination área (e.g. depósito) and the
    receptor fields describe the person returning the equipment."""

    tipo: TipoActa = "entrega"
    area_id: int
    receptor_nombre: Annotated[str, Field(max_length=120)]
    receptor_ci: Annotated[str | None, Field(max_length=20)] = None
    receptor_cargo: Annotated[str | None, Field(max_length=120)] = None
    ubicacion_destino: Annotated[str | None, Field(max_length=120)] = None
    observaciones: Annotated[str | None, Field(max_length=1000)] = None
    items: Annotated[list[ItemIn], Field(max_length=MAX_ITEMS)] = []

    @field_validator("receptor_nombre")
    @classmethod
    def _v_receptor(cls, valor: str) -> str:
        return _receptor(valor)

    @model_validator(mode="after")
    def _repetidos(self) -> Self:
        _sin_repetidos(self.items)
        return self

    def datos(self) -> dict[str, object]:
        return self.model_dump(exclude={"items"})


class ActaPatch(_Campos):
    """Partial update of a borrador; `items`, when sent, replaces every line."""

    area_id: int | None = None
    receptor_nombre: Annotated[str | None, Field(max_length=120)] = None
    receptor_ci: Annotated[str | None, Field(max_length=20)] = None
    receptor_cargo: Annotated[str | None, Field(max_length=120)] = None
    ubicacion_destino: Annotated[str | None, Field(max_length=120)] = None
    observaciones: Annotated[str | None, Field(max_length=1000)] = None
    items: Annotated[list[ItemIn] | None, Field(max_length=MAX_ITEMS)] = None

    @field_validator("receptor_nombre")
    @classmethod
    def _v_receptor(cls, valor: str | None) -> str | None:
        return None if valor is None else _receptor(valor)

    @model_validator(mode="after")
    def _requeridos(self) -> Self:
        enviados = self.model_fields_set
        for campo, nombre in (("area_id", "El área"), ("receptor_nombre", "El receptor")):
            if campo in enviados and getattr(self, campo) is None:
                raise ValueError(f"{nombre} es obligatorio.")
        if "items" in enviados and self.items is None:
            raise ValueError("Envía la lista de líneas (puede estar vacía).")
        _sin_repetidos(self.items)
        return self

    def cambios(self) -> dict[str, object]:
        """Only the fields sent, without the items."""
        return self.model_dump(exclude_unset=True, exclude={"items"})


class AnularIn(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    motivo: Annotated[str, Field(max_length=300)]

    @field_validator("motivo")
    @classmethod
    def _v_motivo(cls, valor: str) -> str:
        valor = valor.strip()
        if len(valor) < 3:
            raise ValueError("Escribe el motivo de la anulación (al menos 3 caracteres).")
        return valor

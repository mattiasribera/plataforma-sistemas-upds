"""Input schemas of the insumos (horarios.insumos / insumos_movimientos, 0051).

Choices, lengths and the cantidad sign rules repeat the DB checks so the API
answers 422 with a Spanish field error before reaching Postgres. Texts are
trimmed and blank optional texts become NULL.
"""

from typing import Annotated, ClassVar, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.asignacion.activos import texto_opcional

TipoInsumo = Literal["toner", "cable", "repuesto", "periferico", "otro"]
UnidadInsumo = Literal["unidad", "metro", "rollo", "caja", "paquete"]
TipoMovimiento = Literal["entrada", "salida", "ajuste"]

CANTIDAD_MAX = 1_000_000
_TEXTOS_OPCIONALES = ("compatible_con", "notas")


def _codigo(valor: str) -> str:
    valor = valor.strip()
    if not valor:
        raise ValueError("El código del insumo es obligatorio.")
    return valor


def _nombre(valor: str) -> str:
    valor = valor.strip()
    if len(valor) < 2:
        raise ValueError("El nombre debe tener al menos 2 caracteres.")
    return valor


class _Campos(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    @field_validator(*_TEXTOS_OPCIONALES, mode="before", check_fields=False)
    @classmethod
    def _textos(cls, valor: object) -> object:
        return texto_opcional(valor) if isinstance(valor, str) else valor


class InsumoIn(_Campos):
    """A new catalogue row; unidad defaults to unidad, mínimo to 0."""

    codigo: Annotated[str, Field(max_length=40)]
    nombre: Annotated[str, Field(max_length=120)]
    tipo: TipoInsumo
    unidad: UnidadInsumo = "unidad"
    stock_minimo: Annotated[int, Field(ge=0, le=CANTIDAD_MAX)] = 0
    compatible_con: Annotated[str | None, Field(max_length=200)] = None
    notas: Annotated[str | None, Field(max_length=500)] = None
    activo: bool = True

    @field_validator("codigo")
    @classmethod
    def _v_codigo(cls, valor: str) -> str:
        return _codigo(valor)

    @field_validator("nombre")
    @classmethod
    def _v_nombre(cls, valor: str) -> str:
        return _nombre(valor)


class InsumoPatch(_Campos):
    """Partial update: only the fields sent change (null clears an optional one)."""

    codigo: Annotated[str | None, Field(max_length=40)] = None
    nombre: Annotated[str | None, Field(max_length=120)] = None
    tipo: TipoInsumo | None = None
    unidad: UnidadInsumo | None = None
    stock_minimo: Annotated[int | None, Field(ge=0, le=CANTIDAD_MAX)] = None
    compatible_con: Annotated[str | None, Field(max_length=200)] = None
    notas: Annotated[str | None, Field(max_length=500)] = None
    activo: bool | None = None

    @field_validator("codigo")
    @classmethod
    def _v_codigo(cls, valor: str | None) -> str | None:
        return None if valor is None else _codigo(valor)

    @field_validator("nombre")
    @classmethod
    def _v_nombre(cls, valor: str | None) -> str | None:
        return None if valor is None else _nombre(valor)

    @model_validator(mode="after")
    def _obligatorios(self) -> Self:
        for campo in ("codigo", "nombre", "tipo", "unidad", "stock_minimo", "activo"):
            if campo in self.model_fields_set and getattr(self, campo) is None:
                raise ValueError(f"El campo {campo} no puede quedar vacío.")
        return self

    def cambios(self) -> dict[str, object]:
        """Only the fields the client sent."""
        return self.model_dump(include=self.model_fields_set)


class MovimientoIn(BaseModel):
    """One ledger row: entrada/salida with cantidad > 0, ajuste signed with a motivo."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    tipo_movimiento: TipoMovimiento
    cantidad: Annotated[int, Field(ge=-CANTIDAD_MAX, le=CANTIDAD_MAX)]
    area_id: int | None = None
    activo_id: int | None = None
    atencion_id: int | None = None
    motivo: Annotated[str | None, Field(max_length=300)] = None
    referencia: Annotated[str | None, Field(max_length=120)] = None

    @field_validator("motivo", "referencia", mode="before")
    @classmethod
    def _textos(cls, valor: object) -> object:
        return texto_opcional(valor) if isinstance(valor, str) else valor

    @model_validator(mode="after")
    def _reglas(self) -> Self:
        if self.tipo_movimiento == "ajuste":
            if self.cantidad == 0:
                raise ValueError("El ajuste no puede ser 0.")
            if self.motivo is None:
                raise ValueError("Escribe el motivo del ajuste.")
        elif self.cantidad <= 0:
            raise ValueError("La cantidad debe ser mayor a 0.")
        return self


class InsumoUsadoIn(BaseModel):
    """One line of the insumos consumed when a Soporte ticket is resolved."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    insumo_id: int
    cantidad: Annotated[int, Field(gt=0, le=CANTIDAD_MAX)]

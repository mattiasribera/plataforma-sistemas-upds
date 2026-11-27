"""Input schemas of the preventive maintenance plans (migration 0057).

Lengths and ranges repeat the DB checks so the API answers 422 with a field error
before reaching Postgres. Texts are trimmed; a blank description or note becomes NULL.
"""

from typing import Annotated, ClassVar, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ObjetivoMantenimiento = Literal["laboratorio", "activo"]
Semaforo = Literal["verde", "amarillo", "rojo"]


def _opcional(valor: str | None) -> str | None:
    if valor is None:
        return None
    valor = valor.strip()
    return valor or None


class PlanIn(BaseModel):
    """A plan targets exactly one lab (`laboratorio`) or one office asset (`activo`)."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    objetivo: ObjetivoMantenimiento
    ambiente_id: Annotated[int, Field(ge=1)] | None = None
    activo_id: Annotated[int, Field(ge=1)] | None = None
    titulo: Annotated[str, Field(max_length=200)]
    descripcion: Annotated[str, Field(max_length=600)] | None = None
    frecuencia_dias: Annotated[int, Field(ge=1, le=730)]
    activo: bool = True

    @field_validator("titulo")
    @classmethod
    def _titulo(cls, valor: str) -> str:
        valor = valor.strip()
        if not 2 <= len(valor) <= 120:
            raise ValueError("El título debe tener entre 2 y 120 caracteres.")
        return valor

    @field_validator("descripcion")
    @classmethod
    def _descripcion(cls, valor: str | None) -> str | None:
        valor = _opcional(valor)
        if valor is not None and len(valor) > 500:
            raise ValueError("La descripción admite hasta 500 caracteres.")
        return valor

    @model_validator(mode="after")
    def _destino(self) -> Self:
        if self.objetivo == "laboratorio":
            if self.ambiente_id is None or self.activo_id is not None:
                raise ValueError("Un plan de laboratorio necesita solo el laboratorio.")
        elif self.activo_id is None or self.ambiente_id is not None:
            raise ValueError("Un plan de activo necesita solo el activo.")
        return self


class RegistroIn(BaseModel):
    """A maintenance done now, with optional notes."""

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    notas: Annotated[str, Field(max_length=600)] | None = None

    @field_validator("notas")
    @classmethod
    def _notas(cls, valor: str | None) -> str | None:
        valor = _opcional(valor)
        if valor is not None and len(valor) > 500:
            raise ValueError("Las notas admiten hasta 500 caracteres.")
        return valor

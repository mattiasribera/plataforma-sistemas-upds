from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

# Area criticality: 1 high, 2 medium (default), 3 low. Copied into a pending
# Soporte ticket's Prioridad when the ticket has none.
Criticidad = Annotated[int, Field(ge=1, le=3)]


class GrupoPadreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    nombre: str
    codigo: str
    descripcion: str | None
    orden: int


class GrupoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    grupo_padre_id: int
    nombre: str
    codigo: str
    activo: bool


class AreaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    grupo_padre_id: int
    grupo_id: int | None
    nombre: str
    codigo: str
    activo: bool
    criticidad: int


class AreaConversionOut(BaseModel):
    grupo_id: int
    atenciones_movidas: int
    area_eliminada: bool


class ArbolOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    padres: list[GrupoPadreOut]
    grupos: list[GrupoOut]
    areas: list[AreaOut]


class GrupoPadreIn(BaseModel):
    nombre: str
    codigo: str | None = None
    descripcion: str | None = None
    orden: int | None = None


class GrupoPadreUpd(BaseModel):
    nombre: str | None = None
    codigo: str | None = None
    descripcion: str | None = None
    orden: int | None = None


class GrupoIn(BaseModel):
    nombre: str
    grupo_padre_id: int
    codigo: str | None = None
    activo: bool = True


class GrupoUpd(BaseModel):
    nombre: str | None = None
    grupo_padre_id: int | None = None
    codigo: str | None = None
    activo: bool | None = None


class AreaIn(BaseModel):
    nombre: str
    grupo_padre_id: int
    grupo_id: int | None = None
    codigo: str | None = None
    activo: bool = True
    criticidad: Criticidad = 2


class AreaUpd(BaseModel):
    nombre: str | None = None
    grupo_padre_id: int | None = None
    grupo_id: int | None = None
    codigo: str | None = None
    activo: bool | None = None
    criticidad: Criticidad | None = None
    actualizar_texto_legado: bool = False

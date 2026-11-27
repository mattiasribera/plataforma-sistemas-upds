"""Input schemas of suplencias (feature suplencias, table horarios.suplencias)."""

from datetime import date
from typing import ClassVar, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.asignacion_turnos import TurnoCodigo

EstadoSuplencia = Literal["pendiente", "aprobada", "rechazada", "cancelada"]


class _In(BaseModel):
    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")


class SuplenciaIn(_In):
    """A cover. `titular_id` is only for equipo editar (default: the requester)."""

    fecha: date
    turno: TurnoCodigo
    suplente_id: UUID
    motivo: str = Field(max_length=300)
    ambiente_id: int | None = None
    titular_id: UUID | None = None


class ResolucionIn(_In):
    nota: str | None = Field(default=None, max_length=300)

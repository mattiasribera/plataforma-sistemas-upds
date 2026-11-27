"""Input schema of a loan (feature prestamos-turno, table horarios.prestamos)."""

from typing import ClassVar, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.asignacion_turnos import TurnoCodigo

ItemPrestamo = Literal[
    "hdmi",
    "vga",
    "control_proyector",
    "control_aire",
    "adaptador",
    "extension",
    "periferico",
    "otro",
]


class PrestamoIn(BaseModel):
    """A new loan. Who borrows it: `docente_id`, or `solicitante` in free text.

    `turno` is optional: the API stamps the open work shift (or the clock's).
    Cross-field rules (someone to lend to, detalle for "otro") are checked in
    `app.services.prestamos` so the message is Spanish, and again in the DB.
    """

    model_config: ClassVar[ConfigDict] = ConfigDict(extra="forbid")

    ambiente_id: int
    item: ItemPrestamo
    docente_id: int | None = None
    solicitante: str | None = Field(default=None, max_length=120)
    detalle: str | None = Field(default=None, max_length=200)
    turno: TurnoCodigo | None = None

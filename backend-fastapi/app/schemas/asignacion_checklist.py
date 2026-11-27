"""Input schemas of the open/close lab checklist (auxiliares A2).

Value rules (lengths, unique text per tipo, ticket tipo) stay in the DB
constraints and the 0038 trigger; inputs forbid unknown fields. Blank notes and
help texts become NULL.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.asignacion_turnos import TurnoCodigo

TipoChecklist = Literal["apertura", "cierre"]


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _o_nulo(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


class ChecklistItemIn(_In):
    tipo: TipoChecklist
    texto: str
    ayuda: str | None = None
    orden: int = 100
    activo: bool = True

    _texto = field_validator("texto")(lambda v: v.strip())
    _ayuda = field_validator("ayuda")(_o_nulo)


class ChecklistItemUpdate(_In):
    texto: str | None = None
    ayuda: str | None = None
    orden: int | None = None
    activo: bool | None = None

    _texto = field_validator("texto")(lambda v: v.strip() if v is not None else v)
    _ayuda = field_validator("ayuda")(_o_nulo)


class RespuestaIn(_In):
    item_id: int
    ok: bool
    nota: str | None = None

    _nota = field_validator("nota")(_o_nulo)


class ChecklistIn(_In):
    """Answers of an open/close ticket: every active item of its tipo, once."""

    atencion_id: int
    respuestas: list[RespuestaIn] = Field(min_length=1, max_length=50)


class BorradorRespuestaIn(_In):
    """One autosaved answer of the caller's draft for (lab, tipo, turno) of today."""

    ambiente_id: int
    tipo: TipoChecklist
    turno: TurnoCodigo
    ok: bool
    nota: str | None = Field(default=None, max_length=300)

    @field_validator("nota")
    @classmethod
    def _nota_o_nulo(cls, value: str | None) -> str | None:
        return _o_nulo(value)


class ConfirmarBorradorIn(_In):
    """Confirms the caller's draft with its open/close ticket."""

    ambiente_id: int
    tipo: TipoChecklist
    turno: TurnoCodigo
    atencion_id: int

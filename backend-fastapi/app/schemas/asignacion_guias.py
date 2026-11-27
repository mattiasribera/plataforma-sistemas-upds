"""Input schema of the quick guides (auxiliares A3).

Lengths and counts stay in the DB checks (fn_pasos_validos, fn_tags_validos);
here texts are trimmed, blank steps are kept so the DB refuses them, and tags
are lower-cased without duplicates. `fallas_ids` (B3) are deduplicated here and
checked against horarios.fallas_pc by the router; `categorias_soporte` must be
Soporte categories (`CATEGORIAS_VALIDAS`, the DB CHECK repeats the list).
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.categorias import CATEGORIAS_VALIDAS, normalizar_categoria

CategoriaGuia = Literal[
    "docente",
    "programas",
    "preventivo",
    "correctivo",
    "personal",
    "apertura_lab",
    "cierre_lab",
]


class GuiaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    titulo: str
    problema: str
    pasos: list[str]
    categoria: CategoriaGuia
    tags: list[str] = []
    activo: bool = True
    fallas_ids: list[int] = Field(default_factory=list, max_length=20)
    categorias_soporte: list[str] = Field(default_factory=list, max_length=8)

    @field_validator("titulo", "problema")
    @classmethod
    def _recortar(cls, value: str) -> str:
        return value.strip()

    @field_validator("pasos")
    @classmethod
    def _pasos(cls, value: list[str]) -> list[str]:
        return [p.strip() for p in value]

    @field_validator("tags")
    @classmethod
    def _tags(cls, value: list[str]) -> list[str]:
        limpios: list[str] = []
        for tag in value:
            tag = tag.strip().lower()
            if tag and tag not in limpios:
                limpios.append(tag)
        return limpios

    @field_validator("fallas_ids")
    @classmethod
    def _fallas(cls, value: list[int]) -> list[int]:
        return list(dict.fromkeys(value))

    @field_validator("categorias_soporte")
    @classmethod
    def _categorias(cls, value: list[str]) -> list[str]:
        limpias = list(dict.fromkeys(normalizar_categoria(c.strip()) for c in value))
        invalidas = [c for c in limpias if c not in CATEGORIAS_VALIDAS]
        if invalidas:
            raise ValueError(
                f"Categorías de Soporte inválidas: {', '.join(invalidas)}. "
                + f"Usa: {', '.join(sorted(CATEGORIAS_VALIDAS))}."
            )
        return limpias

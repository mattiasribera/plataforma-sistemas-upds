from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.asignacion.insumos import InsumoUsadoIn

EstadoAtencion = Literal["resuelta", "pendiente"]
MotivoPendiente = Literal["repuesto", "garantia", "visita", "otro"]


class AtencionCreate(BaseModel):
    area_solicitante: str = ""
    grupo_padre_id: int | None = None
    grupo_id: int | None = None
    area_id: int | None = None
    medio_solicitud: str
    usuario_solicitante: str
    categoria: str
    descripcion: str
    # Optional only for a pending ticket; a solved one needs a non-blank text.
    solucion: str | None = None
    observaciones: str | None = None
    enlace_apoyo: str | None = None
    colaborador_id: int | None = None
    fecha_registro: date | None = None
    estado: EstadoAtencion = "resuelta"
    # 1-3; when missing, copied from Areas.Criticidad of the resolved area
    prioridad: int | None = Field(default=None, ge=1, le=3)
    motivo_pendiente: MotivoPendiente | None = None
    # Pending tickets default to the creator; someone else needs soporte_gestion
    asignado_a_id: int | None = None
    # Office asset the ticket is about (horarios.activos, optional)
    activo_id: int | None = None
    # Guide applied (horarios.guias, optional)
    guia_id: int | None = None

    @model_validator(mode="after")
    def _solucion_segun_estado(self) -> "AtencionCreate":
        if self.estado == "resuelta":
            if not (self.solucion or "").strip():
                raise ValueError("Una atención resuelta necesita la solución.")
            if self.motivo_pendiente is not None:
                raise ValueError("El motivo solo aplica a una atención pendiente.")
        elif self.solucion is not None and not self.solucion.strip():
            self.solucion = None
        return self


INSUMOS_POR_ATENCION_MAX = 10


class ResolverIn(BaseModel):
    solucion: str = Field(max_length=1000)
    # "Guía aplicada" (optional); omitted keeps the ticket's guide, null unlinks it
    guia_id: int | None = None
    # Insumos consumed (0051): one salida per line, in the resolution transaction
    insumos: list[InsumoUsadoIn] = Field(
        default_factory=list, max_length=INSUMOS_POR_ATENCION_MAX
    )

    @model_validator(mode="after")
    def _solucion_no_vacia(self) -> "ResolverIn":
        self.solucion = self.solucion.strip()
        if not self.solucion:
            raise ValueError("Escribe la solución para cerrar la atención.")
        ids = [linea.insumo_id for linea in self.insumos]
        if len(ids) != len(set(ids)):
            raise ValueError("No repitas un insumo: suma las cantidades en una sola línea.")
        return self


class InsumoUsadoOut(BaseModel):
    """An insumo consumed by the ticket (its salida in insumos_movimientos)."""

    insumo_id: int
    codigo: str
    nombre: str
    unidad: str
    cantidad: int


class DevolverIn(BaseModel):
    """Body of POST /api/atenciones/{id}/devolver (a lab ticket sent back)."""

    motivo: str = Field(max_length=500)

    @model_validator(mode="after")
    def _motivo_no_vacio(self) -> "DevolverIn":
        self.motivo = self.motivo.strip()
        if not self.motivo:
            raise ValueError("Escribe por qué devuelves el ticket al laboratorio.")
        return self


class AsignarIn(BaseModel):
    # None leaves the ticket unassigned (only the "todos" inbox shows it)
    asignado_a_id: int | None


class AtencionBatchIn(BaseModel):
    atenciones: list[AtencionCreate]


class AtencionBatchOut(BaseModel):
    registros_insertados: int


class AtencionUpdate(BaseModel):
    area_solicitante: str | None = None
    grupo_padre_id: int | None = None
    grupo_id: int | None = None
    area_id: int | None = None
    medio_solicitud: str | None = None
    usuario_solicitante: str | None = None
    categoria: str | None = None
    descripcion: str | None = None
    solucion: str | None = None
    observaciones: str | None = None
    enlace_apoyo: str | None = None
    colaborador_id: int | None = None
    fecha_registro: date | None = None
    # None leaves the linked office asset as it is
    activo_id: int | None = None
    # Omitted keeps the guide applied; an explicit null unlinks it
    guia_id: int | None = None


class JerarquiaAtencionIn(BaseModel):
    """Solo la clasificación: el jefe elige el área y los 3 FK se derivan de ella."""

    area_id: int


class AtencionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    usuario_id: int
    usuario_nombre: str
    area_solicitante: str
    grupo_padre_id: int | None
    grupo_padre_nombre: str | None
    grupo_id: int | None
    grupo_nombre: str | None
    area_id: int | None
    area_nombre: str | None
    medio_solicitud: str
    usuario_solicitante: str
    categoria: str
    descripcion: str
    solucion: str | None
    observaciones: str | None
    enlace_apoyo: str | None
    colaborador_id: int | None
    colaborador_nombre: str | None
    fecha_registro: date
    fuera_de_turno: bool
    created_at: datetime
    estado: EstadoAtencion = "resuelta"
    prioridad: int | None = None
    asignado_a_id: int | None = None
    asignado_a_nombre: str | None = None
    motivo_pendiente: str | None = None
    resuelta_en: datetime | None = None
    resuelta_por_id: int | None = None
    resuelta_por_nombre: str | None = None
    atencion_lab_id: int | None = None
    # The técnico's own running ticket number (0063): their 124th ticket is 124
    numero_tecnico: int | None = None
    activo_id: int | None = None
    guia_id: int | None = None
    insumos_usados: list[InsumoUsadoOut] = Field(default_factory=list)


class PaginaAtencionesOut(BaseModel):
    """One page of the Soporte list with the total matching rows and the months
    (YYYY-MM, newest first) the caller's scope has rows in, for the month filter."""

    items: list[AtencionOut]
    total: int
    pagina: int
    por_pagina: int
    meses: list[str]


class AtencionPendienteOut(AtencionOut):
    """Inbox row: wall-clock age since `CreatedAt` and its traffic light."""

    edad_minutos: int
    semaforo: Literal["verde", "amarillo", "rojo"]


class PorTecnico(BaseModel):
    usuario_id: int
    display_name: str
    total: int


class PendientesAsignado(BaseModel):
    usuario_id: int | None  # None: unassigned
    display_name: str
    total: int


class PorCategoria(BaseModel):
    categoria: str
    total: int


class PorMes(BaseModel):
    anio: int
    mes: int
    total: int


class PorArea(BaseModel):
    area: str
    total: int


class PorMedio(BaseModel):
    medio: str
    total: int


class TipoSolicitante(BaseModel):
    tipo: str
    total: int


class CategoriaMes(BaseModel):
    categoria: str
    anio: int
    mes: int
    total: int


class NodoConteo(BaseModel):
    id: int
    nombre: str
    total: int
    padre_id: int | None = None
    grupo_id: int | None = None


class DiaTotal(BaseModel):
    fecha: date
    total: int


class FlujoSankey(BaseModel):
    medio: str
    categoria: str
    grupo_padre: str
    total: int


class TecnicoFuera(BaseModel):
    usuario_id: int
    display_name: str
    total: int
    fuera: int


class TecnicoCategoria(BaseModel):
    usuario_id: int
    display_name: str
    categoria: str
    total: int


class StatsOut(BaseModel):
    total: int
    fuera_de_turno: int
    por_tecnico: list[PorTecnico]
    por_categoria: list[PorCategoria]
    por_mes: list[PorMes]
    por_area: list[PorArea]
    por_medio: list[PorMedio]
    por_tipo_solicitante: list[TipoSolicitante]
    por_categoria_mes: list[CategoriaMes]
    por_padre: list[NodoConteo]
    por_grupo: list[NodoConteo]
    por_area_id: list[NodoConteo]
    por_dia: list[DiaTotal]
    flujo_sankey: list[FlujoSankey]
    por_tecnico_fuera: list[TecnicoFuera]
    por_tecnico_categoria: list[TecnicoCategoria]
    asistencias: list[PorTecnico]
    # `total` and every list above count registered tickets (FechaRegistro,
    # UsuarioId). Solved: La Paz day of ResueltaEn, COALESCE(ResueltaPorId,
    # UsuarioId). Pending: open right now (no date range), by assignee.
    registradas: int = 0
    resueltas: int = 0
    por_tecnico_resueltas: list[PorTecnico] = []
    pendientes: int = 0
    pendientes_por_asignado: list[PendientesAsignado] = []

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import bad_request, forbidden, not_found
from app.core.security import CurrentUser, require_staff
from app.db.session import DbSession
from app.models.horario import Horario
from app.models.periodo_modulo import PeriodoModulo
from app.models.usuario import Usuario
from app.schemas.horario import (
    AsignarIn,
    AsignarLoteIn,
    CoberturaFranja,
    CoberturaOut,
    HorarioOut,
    PeriodoOut,
)
from app.services.horarios import fecha_la_paz, periodo_vigente
from app.services.permisos import puede

# An Invitado (still waiting for access) gets nothing from Soporte.
router = APIRouter(
    prefix="/api/horarios", tags=["horarios"], dependencies=[Depends(require_staff)]
)

FRANJAS = (
    ("Mañana", "08:00", "12:00"),
    ("Medio día", "12:00", "14:30"),
    ("Tarde", "14:30", "18:30"),
    ("Noche", "18:30", "20:00"),
)

LUNES = 1
SABADO = 6
ROLES_CON_HORARIO = ("Tecnico", "Jefe")


def _exigir_jefe(db: Session, user: Usuario) -> None:
    if not puede(db, user, "soporte_gestion", "editar"):
        raise forbidden("Solo Jefe puede administrar horarios")


def _label_de(
    inicio1: str | None, fin1: str | None, inicio2: str | None, fin2: str | None
) -> str:
    tramos = []
    if inicio1 and fin1:
        tramos.append(f"{inicio1}-{fin1}")
    if inicio2 and fin2:
        tramos.append(f"{inicio2}-{fin2}")
    return " + ".join(tramos) or "Sin horario"


def _tiene_cobertura(
    inicio1: str | None,
    fin1: str | None,
    inicio2: str | None,
    fin2: str | None,
    f_inicio: str,
    f_fin: str,
) -> bool:
    if inicio1 is None or fin1 is None:
        return False
    if inicio1 < f_fin and fin1 > f_inicio:
        return True
    if inicio2 is not None and fin2 is not None:
        return inicio2 < f_fin and fin2 > f_inicio
    return False


def _upsert(db: DbSession, dto: AsignarIn) -> None:
    if not 1 <= dto.dia_semana <= 7:
        raise bad_request("DiaSemana va de 1 (lunes) a 7 (domingo)")
    persona = db.get(Usuario, dto.usuario_id)
    if persona is None or persona.role not in ROLES_CON_HORARIO:
        raise bad_request("Solo se pueden asignar horarios a tecnicos y jefes")
    if db.get(PeriodoModulo, dto.periodo_id) is None:
        raise bad_request("El módulo no existe")
    existente = db.scalars(
        select(Horario).where(
            Horario.usuario_id == dto.usuario_id,
            Horario.periodo_id == dto.periodo_id,
            Horario.dia_semana == dto.dia_semana,
        )
    ).first()
    label = _label_de(dto.hora_inicio1, dto.hora_fin1, dto.hora_inicio2, dto.hora_fin2)
    if existente is not None:
        existente.label = label
        existente.hora_inicio1 = dto.hora_inicio1
        existente.hora_fin1 = dto.hora_fin1
        existente.hora_inicio2 = dto.hora_inicio2
        existente.hora_fin2 = dto.hora_fin2
        return
    db.add(
        Horario(
            usuario_id=dto.usuario_id,
            label=label,
            hora_inicio1=dto.hora_inicio1,
            hora_fin1=dto.hora_fin1,
            hora_inicio2=dto.hora_inicio2,
            hora_fin2=dto.hora_fin2,
            dia_semana=dto.dia_semana,
            periodo_id=dto.periodo_id,
            created_at=datetime.now(UTC),
        )
    )


@router.get("", response_model=list[HorarioOut])
def get_all(
    db: DbSession,
    user: CurrentUser,
    periodo_id: int | None = None,
    dia_semana: int | None = None,
):
    q = select(Horario, Usuario.display_name).join(
        Usuario, Usuario.id == Horario.usuario_id
    )
    if periodo_id is not None:
        q = q.where(Horario.periodo_id == periodo_id)
    if dia_semana is not None:
        q = q.where(Horario.dia_semana == dia_semana)
    if not puede(db, user, "soporte_gestion", "ver"):
        q = q.where(Horario.usuario_id == user.id)
    rows = db.execute(q.order_by(Usuario.display_name, Horario.dia_semana)).all()
    return [
        {
            "id": h.id,
            "usuario_id": h.usuario_id,
            "nombre": nombre,
            "label": h.label,
            "dia_semana": h.dia_semana,
            "hora_inicio1": h.hora_inicio1,
            "hora_fin1": h.hora_fin1,
            "hora_inicio2": h.hora_inicio2,
            "hora_fin2": h.hora_fin2,
            "periodo_id": h.periodo_id,
        }
        for h, nombre in rows
    ]


@router.post("", status_code=204)
def asignar(dto: AsignarIn, db: DbSession, user: CurrentUser) -> None:
    _exigir_jefe(db, user)
    _upsert(db, dto)
    db.commit()


@router.post("/lote", status_code=204)
def asignar_lote(dto: AsignarLoteIn, db: DbSession, user: CurrentUser) -> None:
    _exigir_jefe(db, user)
    if not dto.asignaciones:
        raise bad_request("No hay horarios para guardar")
    for asignacion in dto.asignaciones:
        _upsert(db, asignacion)
    db.commit()


@router.delete("/{horario_id}", status_code=204)
def eliminar(horario_id: int, db: DbSession, user: CurrentUser) -> None:
    _exigir_jefe(db, user)
    horario = db.get(Horario, horario_id)
    if horario is None:
        raise not_found("Horario no encontrado")
    db.delete(horario)
    db.commit()


@router.delete("", status_code=204)
def eliminar_dia(
    db: DbSession,
    user: CurrentUser,
    usuario_id: int,
    periodo_id: int,
    dia_semana: int,
) -> None:
    _exigir_jefe(db, user)
    filas = db.scalars(
        select(Horario).where(
            Horario.usuario_id == usuario_id,
            Horario.periodo_id == periodo_id,
            Horario.dia_semana == dia_semana,
        )
    ).all()
    for fila in filas:
        db.delete(fila)
    db.commit()


def _cobertura_dia(
    db: DbSession, periodo_id: int | None, dia: int
) -> list[CoberturaFranja]:
    rows = db.execute(
        select(Horario, Usuario.display_name)
        .join(Usuario, Usuario.id == Horario.usuario_id)
        .where(
            Horario.periodo_id == periodo_id,
            Horario.dia_semana == dia,
            Usuario.role == "Tecnico",
        )
    ).all()
    return [
        CoberturaFranja(
            franja=nombre,
            hora=f"{inicio} - {fin}",
            tecnicos=[
                nombre_u
                for h, nombre_u in rows
                if _tiene_cobertura(
                    h.hora_inicio1,
                    h.hora_fin1,
                    h.hora_inicio2,
                    h.hora_fin2,
                    inicio,
                    fin,
                )
            ],
        )
        for nombre, inicio, fin in FRANJAS
    ]


@router.get("/periodos", response_model=list[PeriodoOut])
def get_periodos(db: DbSession, user: CurrentUser) -> list[PeriodoOut]:
    """All academic modules; `vigente` marks the one in force today (La Paz)."""
    vigente = periodo_vigente(db, fecha_la_paz())
    periodos = db.scalars(select(PeriodoModulo).order_by(PeriodoModulo.fecha_inicio))
    return [
        PeriodoOut(
            id=p.id,
            nombre=p.nombre,
            fecha_inicio=p.fecha_inicio,
            fecha_fin=p.fecha_fin,
            vigente=vigente is not None and p.id == vigente.id,
        )
        for p in periodos
    ]


@router.get("/cobertura", response_model=CoberturaOut)
def get_cobertura(
    db: DbSession,
    user: CurrentUser,
    periodo_id: int | None = None,
):
    if periodo_id is None:
        vigente = periodo_vigente(db, fecha_la_paz())
        periodo_id = vigente.id if vigente is not None else None
    return CoberturaOut(
        periodo_id=periodo_id,
        laborable=_cobertura_dia(db, periodo_id, LUNES),
        sabado=_cobertura_dia(db, periodo_id, SABADO),
    )

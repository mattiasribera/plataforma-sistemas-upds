"""Port de HorarioHelper .NET: cálculo de fuera-de-turno en America/La_Paz.

Also the one lookup of "today's schedule": the weekday row of the academic module
in force on the La Paz date. No reader filters Horario by calendar month or UTC date.
"""

from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.models.horario import Horario
from app.models.periodo_modulo import PeriodoModulo

LA_PAZ = ZoneInfo("America/La_Paz")


def fecha_la_paz(ahora_utc: datetime | None = None) -> date:
    dt = ahora_utc or datetime.now(UTC)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(LA_PAZ).date()


def periodo_vigente(db: Session, fecha: date) -> PeriodoModulo | None:
    """Latest module started on or before `fecha`: a break keeps the previous module."""
    return db.scalars(
        select(PeriodoModulo)
        .where(PeriodoModulo.fecha_inicio <= fecha)
        .order_by(PeriodoModulo.fecha_inicio.desc())
        .limit(1)
    ).first()


def _del_dia(ahora_utc: datetime | None) -> Select[tuple[Horario]]:
    fecha = fecha_la_paz(ahora_utc)
    vigente = (
        select(PeriodoModulo.id)
        .where(PeriodoModulo.fecha_inicio <= fecha)
        .order_by(PeriodoModulo.fecha_inicio.desc())
        .limit(1)
        .scalar_subquery()
    )
    return select(Horario).where(
        Horario.periodo_id == vigente, Horario.dia_semana == fecha.isoweekday()
    )


def horario_del_dia(
    db: Session, usuario_id: int, ahora_utc: datetime | None = None
) -> Horario | None:
    """Today's row of the user's schedule: module in force, weekday, La Paz date."""
    return db.scalars(
        _del_dia(ahora_utc).where(Horario.usuario_id == usuario_id)
    ).first()


def horarios_del_dia(
    db: Session, ahora_utc: datetime | None = None
) -> dict[int, Horario]:
    """`horario_del_dia` for every user at once, keyed by usuario_id."""
    return {h.usuario_id: h for h in db.scalars(_del_dia(ahora_utc)).all()}


def _parse_hhmm(value: str | None) -> time | None:
    if not value:
        return None
    try:
        hora, minuto = value.split(":")
        return time(int(hora), int(minuto))
    except ValueError:
        return None


def _dentro_de_bloques(
    inicio1: str | None,
    fin1: str | None,
    inicio2: str | None,
    fin2: str | None,
    hora: time,
) -> bool:
    for ini_raw, fin_raw in ((inicio1, fin1), (inicio2, fin2)):
        ini, fin = _parse_hhmm(ini_raw), _parse_hhmm(fin_raw)
        if ini is not None and fin is not None and ini <= hora <= fin:
            return True
    return False


def esta_fuera_de_horario(
    hora_inicio1: str | None,
    hora_fin1: str | None,
    hora_inicio2: str | None,
    hora_fin2: str | None,
    fecha_utc: datetime,
) -> bool:
    dt = fecha_utc
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    hora_local = dt.astimezone(LA_PAZ).timetz().replace(tzinfo=None)
    return not _dentro_de_bloques(
        hora_inicio1, hora_fin1, hora_inicio2, hora_fin2, hora_local
    )

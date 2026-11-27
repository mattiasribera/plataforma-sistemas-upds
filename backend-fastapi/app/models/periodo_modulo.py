from datetime import date

from sqlalchemy import Date, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PeriodoModulo(Base):
    """An academic module (Calendario Académico). Técnico schedules are keyed by it.

    The module in force on a date is the latest one with FechaInicio <= date, so the
    breaks between modules keep the previous module (see services.horarios).
    Overlaps are rejected by an exclusion constraint created in migration 0062.
    """

    __tablename__: str = "PeriodosModulo"

    id: Mapped[int] = mapped_column("Id", Integer, primary_key=True)
    nombre: Mapped[str] = mapped_column(
        "Nombre", String(60), unique=True, nullable=False
    )
    fecha_inicio: Mapped[date] = mapped_column("FechaInicio", Date, nullable=False)
    fecha_fin: Mapped[date] = mapped_column("FechaFin", Date, nullable=False)

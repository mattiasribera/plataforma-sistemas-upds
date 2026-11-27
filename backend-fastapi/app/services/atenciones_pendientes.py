"""Rules for Soporte tickets that can stay pending (feature soporte-pendientes).

A ticket logged as already solved resolves "now" when it is logged for today
(La Paz), and at 12:00 La Paz of its own day when it is backdated, so a late
log counts as solved on the day the work happened, not on the day it was typed.
"""

from datetime import date, datetime, time

from app.services.horarios import LA_PAZ

HORA_RESUELTA_ATRASADA = time(12)


def hoy_la_paz(ahora: datetime) -> date:
    return ahora.astimezone(LA_PAZ).date()


def resuelta_en_para(fecha_registro: date | None, ahora: datetime) -> datetime:
    """`ResueltaEn` for a ticket created (or re-dated) as already solved."""
    if fecha_registro is None or fecha_registro == hoy_la_paz(ahora):
        return ahora
    return datetime.combine(fecha_registro, HORA_RESUELTA_ATRASADA, LA_PAZ)

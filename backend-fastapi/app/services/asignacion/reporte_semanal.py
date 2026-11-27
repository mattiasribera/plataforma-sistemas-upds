"""Weekly lab report (B2): occupation, PC operativity, cesiones/reubicaciones and tickets.

Own queries on purpose: the dashboard functions (`fn_dashboard_*`) require
`equipo`/`desempeno` levels the Decano does not hold.

Definitions (also in `odd/tasks/reporte-semanal.md`):

- available hours of a lab per day = length of the UNION of the four shift windows of
  that day (`fn_horario_del_dia` M, MD, T, N, so Saturday overrides apply), Monday to
  Saturday, feriados excluded. With the default windows it is 07:00-22:00 = 15 h; the
  union keeps the MD/T and T/N overlaps from being counted twice;
- occupied hours = union of the lab's occupation intervals of the day (clase, cesión,
  reserva from `fn_ocupaciones`, which already applies feriados, `modo_fechas`,
  reubicaciones and cesiones) clipped to those windows. `por_origen` adds the clipped
  hours of each origin (overlapping occupations may add up to more than the union);
- PC operativity = share of PC-time in estado `operativa`, from `pc_estado_historial`.
  The state at the start of the range is the last change before it; a PC whose first
  change is later and has no `estado_anterior` (its alta) only counts from that alta; a PC
  without history keeps its current `ambiente_pcs.estado`. Time in `baja` does not count
  (retired PCs are not part of the lab), and the range stops at the current moment;
- escalations = Soporte rows linked to a lab ticket (`AtencionLabId`) created in the range
  plus the devoluciones of the range (`detalles.devoluciones` of the lab ticket: Soporte
  deletes its row when it sends a ticket back).
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import cast
from zoneinfo import ZoneInfo

from sqlalchemy import TextClause, text
from sqlalchemy.orm import Session

LA_PAZ = ZoneInfo("America/La_Paz")
MAX_DIAS = 31
TURNOS = ("M", "MD", "T", "N")
ORIGENES = ("clase", "cesion", "reserva")

Json = dict[str, object]
Intervalo = tuple[int, int]  # minutes since midnight [inicio, fin)


@dataclass(frozen=True)
class Rango:
    desde: date
    hasta: date

    @property
    def semana(self) -> str:
        anio, numero, _ = self.desde.isocalendar()
        return f"{anio}-W{numero:02d}"


class RangoInvalido(ValueError):
    """The requested week or range cannot be reported (message in Spanish)."""


def semana_actual(hoy: date) -> Rango:
    lunes = hoy - timedelta(days=hoy.isoweekday() - 1)
    return Rango(lunes, lunes + timedelta(days=6))


def resolver_rango(
    semana: str | None, desde: date | None, hasta: date | None, hoy: date
) -> Rango:
    """The ISO week `semana` (YYYY-Www), the `desde/hasta` range or the current week."""
    if semana is not None:
        try:
            anio, numero = semana.split("-W")
            lunes = date.fromisocalendar(int(anio), int(numero), 1)
        except ValueError:
            raise RangoInvalido("La semana debe tener el formato AAAA-Wnn.") from None
        return Rango(lunes, lunes + timedelta(days=6))
    if desde is None and hasta is None:
        return semana_actual(hoy)
    if desde is None or hasta is None:
        raise RangoInvalido("Indica las dos fechas del rango (desde y hasta).")
    if hasta < desde:
        raise RangoInvalido("La fecha final no puede ser anterior a la inicial.")
    if (hasta - desde).days + 1 > MAX_DIAS:
        raise RangoInvalido(f"El rango puede tener como máximo {MAX_DIAS} días.")
    return Rango(desde, hasta)


# --- intervals ----------------------------------------------------------------------


def _minutos(valor: time) -> int:
    return valor.hour * 60 + valor.minute


def _union(intervalos: list[Intervalo]) -> list[Intervalo]:
    unidos: list[Intervalo] = []
    for ini, fin in sorted(i for i in intervalos if i[1] > i[0]):
        if unidos and ini <= unidos[-1][1]:
            unidos[-1] = (unidos[-1][0], max(unidos[-1][1], fin))
        else:
            unidos.append((ini, fin))
    return unidos


def _largo(intervalos: list[Intervalo]) -> int:
    return sum(fin - ini for ini, fin in intervalos)


def _recortar(intervalos: list[Intervalo], ventanas: list[Intervalo]) -> list[Intervalo]:
    return [
        (max(i0, v0), min(i1, v1))
        for i0, i1 in intervalos
        for v0, v1 in ventanas
        if min(i1, v1) > max(i0, v0)
    ]


def _horas(minutos: int) -> float:
    return round(minutos / 60, 1)


def _porcentaje(parte: float, total: float) -> float | None:
    return round(parte * 100 / total, 1) if total > 0 else None


# --- queries ------------------------------------------------------------------------

_LABS = text(
    """
    select id, codigo, nombre
      from horarios.ambientes
     where tipo = 'laboratorio' and estado <> 'baja'
     order by orden, codigo
    """
)
_VENTANAS = text(
    """
    select d::date as fecha, h.hora_inicio, h.hora_fin
      from generate_series(cast(:desde as date), cast(:hasta as date), interval '1 day') d
      cross join unnest(cast(:turnos as text[])) t(turno)
      cross join lateral horarios.fn_horario_del_dia(t.turno, d::date) h
     where extract(isodow from d) <= 6
       and not exists (select 1 from horarios.feriados f where f.fecha = d::date)
    """
)
_OCUPACIONES = text(
    """
    select ambiente_id, fecha, hora_inicio, hora_fin, origen
      from horarios.fn_ocupaciones(:desde, :hasta)
     where ambiente_id = any(:labs)
    """
)
_PCS = text(
    "select id, ambiente_id, estado from horarios.ambiente_pcs where ambiente_id = any(:labs)"
)
_HISTORIAL = text(
    """
    select pc_id, estado_anterior, estado_nuevo, en
      from horarios.pc_estado_historial
     where pc_id = any(:pcs) and en < :fin
     order by pc_id, en, id
    """
)
_CESIONES = text(
    """
    select cf.fecha, h.hora_inicio, h.hora_fin, am.codigo as laboratorio,
           m.nombre as materia,
           trim(d.apellidos || ' ' || d.nombres) as docente,
           trim(dr.apellidos || ' ' || dr.nombres) as receptor,
           c.motivo
      from horarios.cesiones c
      join horarios.cesion_fechas cf on cf.cesion_id = c.id
      join horarios.asignacion_horarios h on h.id = c.asignacion_horario_id
      join horarios.asignaciones a on a.id = h.asignacion_id
      join horarios.materias m on m.id = a.materia_id
      join horarios.docentes d on d.id = a.docente_id
      join horarios.docentes dr on dr.id = c.docente_receptor_id
      left join horarios.ambientes am on am.id = h.ambiente_id
     where cf.fecha between :desde and :hasta
     order by cf.fecha, h.hora_inicio, am.codigo
    """
)
_REUBICACIONES = text(
    """
    select r.fecha, coalesce(r.hora_inicio, h.hora_inicio) as hora_inicio,
           coalesce(r.hora_fin, h.hora_fin) as hora_fin,
           ao.codigo as origen, ad.codigo as destino, r.aula_destino,
           m.nombre as materia, r.motivo
      from horarios.reubicaciones r
      join horarios.asignacion_horarios h on h.id = r.asignacion_horario_id
      join horarios.asignaciones a on a.id = h.asignacion_id
      join horarios.materias m on m.id = a.materia_id
      left join horarios.ambientes ao on ao.id = h.ambiente_id
      left join horarios.ambientes ad on ad.id = r.ambiente_destino_id
     where r.fecha between :desde and :hasta
     order by r.fecha, 2, ao.codigo
    """
)
_EN_RANGO = (
    "(a.creado_en at time zone 'America/La_Paz')::date between :desde and :hasta"
)
_TICKETS = text(
    f"""
    select a.tipo, count(*) as total,
           count(*) filter (where a.estado = 'resuelto') as resueltos
      from horarios.atenciones a
     where {_EN_RANGO}
     group by a.tipo
     order by count(*) desc, a.tipo
    """
)
_FALLAS = text(
    f"""
    select f.nombre, count(*) as total
      from horarios.atenciones a
      cross join unnest(a.fallas) as x(falla_id)
      join horarios.fallas_pc f on f.id = x.falla_id
     where {_EN_RANGO}
     group by f.nombre
     order by count(*) desc, f.nombre
     limit 5
    """
)
_ESCALADAS = text(
    """
    select count(*) as total,
           count(*) filter (where s."Estado" = 'resuelta') as resueltas
      from "Atenciones" s
     where s."AtencionLabId" is not null
       and (s."CreatedAt" at time zone 'America/La_Paz')::date between :desde and :hasta
    """
)
_DEVUELTAS = text(
    """
    select count(*)
      from horarios.atenciones a
      cross join lateral jsonb_array_elements(
             case when jsonb_typeof(a.detalles -> 'devoluciones') = 'array'
                  then a.detalles -> 'devoluciones' else '[]'::jsonb end) d
     where d ? 'en'
       and (cast(d ->> 'en' as timestamptz) at time zone 'America/La_Paz')::date
           between :desde and :hasta
    """
)


def _hhmm(valor: object) -> str:
    return valor.strftime("%H:%M") if isinstance(valor, time) else ""


# --- sections -----------------------------------------------------------------------


def _ocupacion(db: Session, rango: Rango, labs: list[Json]) -> list[Json]:
    params = {"desde": rango.desde, "hasta": rango.hasta}
    ventanas: dict[date, list[Intervalo]] = {}
    for fila in db.execute(_VENTANAS, {**params, "turnos": list(TURNOS)}).mappings():
        ventana = (
            _minutos(cast(time, fila["hora_inicio"])),
            _minutos(cast(time, fila["hora_fin"])),
        )
        ventanas.setdefault(cast(date, fila["fecha"]), []).append(ventana)
    ventanas = {dia: _union(v) for dia, v in ventanas.items()}
    disponibles = sum(_largo(v) for v in ventanas.values())

    ids = [cast(int, lab["id"]) for lab in labs]
    por_lab_dia: dict[tuple[int, date], list[tuple[str, Intervalo]]] = {}
    for fila in db.execute(_OCUPACIONES, {**params, "labs": ids}).mappings():
        clave = (cast(int, fila["ambiente_id"]), cast(date, fila["fecha"]))
        tramo = (
            _minutos(cast(time, fila["hora_inicio"])),
            _minutos(cast(time, fila["hora_fin"])),
        )
        por_lab_dia.setdefault(clave, []).append((cast(str, fila["origen"]), tramo))

    resultado: list[Json] = []
    for lab in labs:
        ocupados = 0
        por_origen = dict.fromkeys(ORIGENES, 0)
        for (lab_id, dia), tramos in por_lab_dia.items():
            if lab_id != lab["id"]:
                continue
            ventana = ventanas.get(dia, [])
            ocupados += _largo(_union(_recortar([t for _, t in tramos], ventana)))
            for origen, tramo in tramos:
                if origen in por_origen:
                    por_origen[origen] += _largo(_recortar([tramo], ventana))
        resultado.append(
            {
                "ambiente_id": lab["id"],
                "codigo": lab["codigo"],
                "horas_disponibles": _horas(disponibles),
                "horas_ocupadas": _horas(ocupados),
                "por_origen": {o: _horas(m) for o, m in por_origen.items()},
                "porcentaje": _porcentaje(ocupados, disponibles),
            }
        )
    return resultado


def _segundos_operativa(
    cambios: list[tuple[str | None, str, datetime]],
    actual: str,
    inicio: datetime,
    fin: datetime,
) -> tuple[float, float]:
    """(operative seconds, counted seconds) of one PC in [inicio, fin)."""
    previos = [c for c in cambios if c[2] <= inicio]
    if previos:
        estado: str | None = previos[-1][1]
    elif cambios:
        estado = cambios[0][0]  # None before its alta: the PC did not exist yet
    else:
        estado = actual
    operativa = contada = 0.0
    desde = inicio
    for _anterior, nuevo, en in [c for c in cambios if inicio < c[2] < fin] + [
        (None, "", fin)
    ]:
        tramo = (en - desde).total_seconds()
        if estado is not None and estado != "baja":
            contada += tramo
            if estado == "operativa":
                operativa += tramo
        estado, desde = nuevo, en
    return operativa, contada


def _operatividad(db: Session, rango: Rango, labs: list[Json], ahora: datetime) -> list[Json]:
    inicio = datetime.combine(rango.desde, time(), LA_PAZ)
    fin = min(datetime.combine(rango.hasta + timedelta(days=1), time(), LA_PAZ), ahora)
    ids = [cast(int, lab["id"]) for lab in labs]
    pcs = list(db.execute(_PCS, {"labs": ids}).mappings())
    cambios: dict[int, list[tuple[str | None, str, datetime]]] = {}
    pc_ids = [cast(int, p["id"]) for p in pcs]
    for fila in db.execute(_HISTORIAL, {"pcs": pc_ids, "fin": fin}).mappings():
        cambios.setdefault(cast(int, fila["pc_id"]), []).append(
            (
                cast(str | None, fila["estado_anterior"]),
                cast(str, fila["estado_nuevo"]),
                cast(datetime, fila["en"]),
            )
        )
    resultado: list[Json] = []
    for lab in labs:
        operativa = contada = 0.0
        cuantas = 0
        for pc in pcs:
            if pc["ambiente_id"] != lab["id"]:
                continue
            op, cont = (
                _segundos_operativa(
                    cambios.get(cast(int, pc["id"]), []),
                    cast(str, pc["estado"]),
                    inicio,
                    fin,
                )
                if fin > inicio
                else (0.0, 0.0)
            )
            if cont > 0:
                cuantas += 1
            operativa += op
            contada += cont
        resultado.append(
            {
                "ambiente_id": lab["id"],
                "codigo": lab["codigo"],
                "pcs": cuantas,
                "porcentaje": _porcentaje(operativa, contada),
            }
        )
    return resultado


def _lista(db: Session, sql: TextClause, rango: Rango) -> list[Json]:
    filas: list[Json] = []
    params = {"desde": rango.desde, "hasta": rango.hasta}
    for fila in db.execute(sql, params).mappings():
        item = dict(fila)
        item["fecha"] = cast(date, item["fecha"]).isoformat()
        item["hora_inicio"] = _hhmm(cast(object, item["hora_inicio"]))
        item["hora_fin"] = _hhmm(cast(object, item["hora_fin"]))
        filas.append(item)
    return filas


def _tickets(db: Session, rango: Rango) -> Json:
    params = {"desde": rango.desde, "hasta": rango.hasta}
    por_tipo: list[Json] = []
    for fila in db.execute(_TICKETS, params).mappings():
        total, resueltos = cast(int, fila["total"]), cast(int, fila["resueltos"])
        por_tipo.append(
            {
                "tipo": fila["tipo"],
                "total": total,
                "resueltos": resueltos,
                "pendientes": total - resueltos,
            }
        )
    total = sum(cast(int, t["total"]) for t in por_tipo)
    resueltos = sum(cast(int, t["resueltos"]) for t in por_tipo)
    fallas = [
        {"nombre": f["nombre"], "total": f["total"]}
        for f in db.execute(_FALLAS, params).mappings()
    ]
    return {
        "total": total,
        "resueltos": resueltos,
        "pendientes": total - resueltos,
        "por_tipo": por_tipo,
        "top_fallas": fallas,
    }


def _escalaciones(db: Session, rango: Rango) -> Json:
    params = {"desde": rango.desde, "hasta": rango.hasta}
    fila = db.execute(_ESCALADAS, params).mappings().one()
    devueltas = cast(int, db.execute(_DEVUELTAS, params).scalar_one())
    return {
        "total": cast(int, fila["total"]) + devueltas,
        "resueltas": cast(int, fila["resueltas"]),
        "devueltas": devueltas,
    }


def generar(db: Session, rango: Rango, ahora: datetime | None = None) -> Json:
    """The whole report for `rango` (JSON-ready)."""
    momento = ahora or datetime.now(UTC)
    labs = [dict(r) for r in db.execute(_LABS).mappings()]
    return {
        "semana": rango.semana,
        "desde": rango.desde.isoformat(),
        "hasta": rango.hasta.isoformat(),
        "generado_en": momento.isoformat(),
        "ocupacion": _ocupacion(db, rango, labs),
        "operatividad": _operatividad(db, rango, labs, momento),
        "cesiones": _lista(db, _CESIONES, rango),
        "reubicaciones": _lista(db, _REUBICACIONES, rango),
        "tickets": _tickets(db, rango),
        "escalaciones": _escalaciones(db, rango),
    }

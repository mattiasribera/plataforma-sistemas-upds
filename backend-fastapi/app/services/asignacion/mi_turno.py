"""Mi turno: the working home of an auxiliar or encargado, as read queries.

Built on the existing SQL: fn_turnos_del_dia (turnos of the day: own one with the
Saturday plan included unless an approved suplencia covers it, plus the ones the
requester covers; `turnos`, `turno_activo`, see app.services.suplencias) and
fn_horario_del_dia (that date's hours), fn_turno_horario_de (turno
of the clock when the requester has none), fn_ocupaciones (class now and next)
and the same tables the board and baja screens read, plus every
open loan of horarios.prestamos (prestamos_abiertos, all labs, for the next shift).

Per laboratory (tipo laboratorio, not dado de baja):
- clase_actual / proxima_clase: today's occupation covering now (highest
  prioridad, like fn_estado_ambientes) and the first one starting later today;
- pcs_no_operativas: inactiva or mantenimiento. PCs de baja are gone for good
  and are left out so the block does not grow forever;
- bajas_pendientes, objetos_en_custodia (with `vencido` after 90 days, as G2);
- apertura / cierre_lab: today's apertura_lab / cierre_lab ticket of the turno
  (the first one of its lote), or null; `checklist` counts its answers (A2).
"""

from datetime import time
from typing import Any, cast

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services import prestamos, suplencias
from app.services.asignacion.sql import rows
from app.services.asignacion.tablero import DIAS_CUSTODIA

_NOMBRES_TURNO = {"M": "Mañana", "MD": "Mediodía", "T": "Tarde", "N": "Noche"}

_LP = "America/La_Paz"

_YO = text(
    f"""
    with l as (select (now() at time zone '{_LP}') as t)
    select p.id, p.nombre_completo, p.rol, l.t::date as fecha,
           to_char(l.t, 'HH24:MI') as hora, l.t::time as ahora,
           horarios.fn_turno_horario_de(now()) as turno_reloj
      from horarios.perfiles p, l
     where p.id = horarios.fn_usuario_actual()
    """
)

_HORARIO = text(
    f"""
    select to_char(h.hora_inicio, 'HH24:MI') as hora_inicio,
           to_char(h.hora_fin, 'HH24:MI') as hora_fin,
           (now() at time zone '{_LP}')::time >= h.hora_inicio
             and (now() at time zone '{_LP}')::time < h.hora_fin as en_horario
      from horarios.fn_horario_del_dia(:turno, cast(:fecha as date)) h
    """
)

_CIERRE = text(
    """
    select r.id, r.estado
      from horarios.reportes_turno r
     where r.fecha = cast(:fecha as date) and r.turno = :turno
       and r.auxiliar_id = horarios.fn_usuario_actual()
     order by r.id desc
     limit 1
    """
)


def _clase(filtro: str, orden: str) -> str:
    return f"""
      (select json_build_object(
                'titulo', o.titulo, 'detalle', o.detalle, 'origen', o.origen,
                'hora_inicio', to_char(o.hora_inicio, 'HH24:MI'),
                'hora_fin', to_char(o.hora_fin, 'HH24:MI'))
         from oc o
        where o.ambiente_id = am.id and {filtro}
        order by {orden}
        limit 1)"""


def _ticket_lab(tipo: str) -> str:
    return f"""
      (select json_build_object(
                'atencion_id', a.id,
                'hora', to_char(a.creado_en at time zone '{_LP}', 'HH24:MI'),
                'autor', au.nombre_completo,
                'checklist', (
                  select json_build_object(
                           'id', c.id,
                           'ok', count(*) filter (where r.ok),
                           'problemas', count(*) filter (where not r.ok))
                    from horarios.lab_checklists c
                    join horarios.lab_checklist_respuestas r on r.checklist_id = c.id
                   where c.atencion_id = a.id or (a.lote is not null and c.lote = a.lote)
                   group by c.id
                   limit 1))
         from horarios.atenciones a
         left join horarios.perfiles au on au.id = a.auxiliar_id
        where a.ambiente_id = am.id and a.tipo = '{tipo}' and a.turno = :turno
          and (a.creado_en at time zone '{_LP}')::date = l.hoy
        order by a.id
        limit 1)"""


_LABS = text(
    f"""
    with l as (select (now() at time zone '{_LP}')::date as hoy,
                      (now() at time zone '{_LP}')::time as hora),
         oc as (select * from horarios.fn_ocupaciones(
                  (select hoy from l), (select hoy from l)))
    select am.id, am.codigo, am.nombre, am.color, am.estado,
           {_clase("o.hora_inicio <= l.hora and o.hora_fin > l.hora", "o.prioridad desc")}
             as clase_actual,
           {_clase("o.hora_inicio > l.hora", "o.hora_inicio, o.prioridad desc")}
             as proxima_clase,
           coalesce((select json_agg(json_build_object(
                              'id', p.id, 'etiqueta', p.etiqueta, 'estado', p.estado)
                              order by p.orden, p.etiqueta)
                       from horarios.ambiente_pcs p
                      where p.ambiente_id = am.id
                        and p.estado in ('inactiva', 'mantenimiento')), '[]'::json)
             as pcs_no_operativas,
           coalesce((select json_agg(json_build_object(
                              'id', s.id, 'pc_id', p.id, 'etiqueta', p.etiqueta,
                              'motivo', s.motivo, 'solicitado_en', s.solicitado_en)
                              order by s.solicitado_en)
                       from horarios.solicitudes_baja s
                       join horarios.ambiente_pcs p on p.id = s.pc_id
                      where p.ambiente_id = am.id and s.estado = 'pendiente'),
                    '[]'::json) as bajas_pendientes,
           coalesce((select json_agg(json_build_object(
                              'id', o.id, 'nombre', o.nombre,
                              'encontrado_en', o.encontrado_en,
                              'vencido', l.hoy - (o.encontrado_en at time zone '{_LP}')::date
                                           > {DIAS_CUSTODIA})
                              order by o.encontrado_en desc)
                       from horarios.objetos_perdidos o
                      where o.ambiente_id = am.id and o.estado = 'en_custodia'),
                    '[]'::json) as objetos_en_custodia,
           {_ticket_lab("apertura_lab")} as apertura,
           {_ticket_lab("cierre_lab")} as cierre_lab
      from horarios.ambientes am, l
     where am.tipo = 'laboratorio' and am.estado <> 'baja'
     order by am.orden, am.codigo
    """
)


def mi_turno(db: Session, ver_turno: str | None = None) -> dict[str, Any] | None:
    """Turnos of the day and the lab blocks; None when the requester has no perfil.

    `ver_turno` views another of the requester's turnos of the day (the switch of
    a double shift); a turno that is not theirs is ignored.
    """
    yo = db.execute(_YO).mappings().one_or_none()
    if yo is None:
        return None
    perfil_id, fecha = cast(object, yo["id"]), cast(object, yo["fecha"])
    turnos = suplencias.turnos_de(db, perfil_id, fecha)
    activo = suplencias.activo_ahora(db, turnos, cast(time, yo["ahora"]))
    elegido = ver_turno if any(t.turno == ver_turno for t in turnos) else activo
    turno = None
    if elegido:
        horario = (
            db.execute(_HORARIO, {"turno": elegido, "fecha": yo["fecha"]})
            .mappings()
            .one_or_none()
        )
        de_hoy = next(t for t in turnos if t.turno == elegido)
        turno = {
            "codigo": elegido,
            "nombre": _NOMBRES_TURNO.get(elegido, elegido),
            "origen": de_hoy.origen,
            "titular": de_hoy.titular,
            **(dict(horario) if horario else {}),
        }
    # Without a turno of its own (encargado, jefe) the clock's turno is used.
    referencia = elegido or yo["turno_reloj"]
    cierre = (
        db.execute(_CIERRE, {"fecha": yo["fecha"], "turno": referencia})
        .mappings()
        .one_or_none()
    )
    labs = rows(db, _LABS, {"turno": referencia})
    return {
        "fecha": yo["fecha"],
        "hora": yo["hora"],
        "perfil": {
            "id": yo["id"],
            "nombre_completo": yo["nombre_completo"],
            "rol": yo["rol"],
        },
        "turno": turno,
        "turnos": [
            {"nombre": _NOMBRES_TURNO.get(t.turno, t.turno), **suplencias.como_json(t)}
            for t in turnos
        ],
        "turno_activo": activo,
        "turno_referencia": referencia,
        "cierre": dict(cierre) if cierre else None,
        "labs": [dict(b) for b in labs],
        "prestamos_abiertos": prestamos.abiertos(db),
    }

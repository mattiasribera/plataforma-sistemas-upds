"""PDF of the weekly lab report (reportlab, A4 portrait, 1-2 pages).

Reuses the institutional header, table style and footer of the actas PDF
(`actas_pdf`), and honours its `COMPRIMIR` flag so tests can search the text.
Bars are plain reportlab drawings (no chart library). Print colors are fixed on
purpose (paper, not the UI theme).
"""

import io
from collections.abc import Callable
from datetime import date, datetime
from html import escape
from typing import cast

from reportlab.graphics.shapes import Drawing, Rect
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from reportlab.platypus.flowables import Flowable

from app.services import actas_pdf

Json = dict[str, object]

TITULO = "Reporte semanal de laboratorios"
MAX_FILAS_LISTA = 20
TIPOS_TICKET = {
    "docente": "Atención a docente",
    "programas": "Programas",
    "preventivo": "Preventivo",
    "correctivo": "Correctivo",
    "personal": "Personal",
    "cambio_estado": "Cambio de estado",
    "apertura_lab": "Apertura de laboratorio",
    "cierre_lab": "Cierre de laboratorio",
}

_TINTA = colors.HexColor("#1F2A44")
_BARRA = colors.HexColor("#2F5DA8")
_FONDO_BARRA = colors.HexColor("#E8ECF3")
_ESTILOS = getSampleStyleSheet()
_NORMAL = ParagraphStyle(
    "rs", parent=_ESTILOS["Normal"], fontSize=9, leading=11.5, textColor=_TINTA
)
_PEQUENO = ParagraphStyle(
    "rs-pequeno", parent=_NORMAL, fontSize=7.5, leading=9.5, textColor=colors.HexColor("#5B6475")
)
_TITULO = ParagraphStyle(
    "rs-titulo", parent=_NORMAL, fontSize=15, leading=19, fontName="Helvetica-Bold"
)
_SECCION = ParagraphStyle(
    "rs-seccion",
    parent=_NORMAL,
    fontSize=10.5,
    leading=13,
    fontName="Helvetica-Bold",
    spaceBefore=9,
    spaceAfter=3,
)
ANCHO_BARRA = 120.0


def nombre_archivo(semana: str) -> str:
    return f"reporte-semanal-{semana}.pdf"


def _fecha(valor: object) -> str:
    return date.fromisoformat(str(valor)).strftime("%d/%m/%Y")


def _num(valor: object) -> str:
    return f"{cast(float, valor):.1f}".replace(".", ",")


def _pct(valor: object) -> str:
    return "—" if valor is None else f"{_num(valor)} %"


def _barra(porcentaje: object) -> Drawing:
    """A horizontal bar of `porcentaje` (0-100) on a light track."""
    dibujo = Drawing(ANCHO_BARRA, 9)
    pista = Rect(0, 1, ANCHO_BARRA, 7)
    pista.fillColor, pista.strokeColor = _FONDO_BARRA, None
    dibujo.add(pista)
    if porcentaje is not None:
        largo = ANCHO_BARRA * max(0.0, min(cast(float, porcentaje), 100.0)) / 100
        if largo > 0:
            barra = Rect(0, 1, largo, 7)
            barra.fillColor, barra.strokeColor = _BARRA, None
            dibujo.add(barra)
    return dibujo


def _tabla_con_barras(
    cabecera: list[str], filas: list[list[str]], barras: list[Drawing], anchos: list[float]
) -> Table:
    datos: list[list[object]] = [
        [Paragraph(f"<b>{escape(c)}</b>", _PEQUENO) for c in cabecera]
    ]
    for fila, barra in zip(filas, barras, strict=True):
        celdas: list[object] = [Paragraph(escape(v), _NORMAL) for v in fila]
        celdas.append(barra)
        datos.append(celdas)
    tabla = Table(datos, colWidths=anchos, repeatRows=1)
    tabla.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E8ECF3")),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#B8BFCC")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 1), (-1, -1), 2),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 2),
            ]
        )
    )
    return tabla


def _ocupacion(reporte: Json) -> list[Flowable]:
    filas_json = cast(list[Json], reporte["ocupacion"])
    partes: list[Flowable] = [Paragraph("Ocupación por laboratorio", _SECCION)]
    if not filas_json:
        return [*partes, Paragraph("No hay laboratorios activos.", _PEQUENO)]
    filas: list[list[str]] = []
    for f in filas_json:
        origen = cast(dict[str, float], f["por_origen"])
        filas.append(
            [
                str(f["codigo"]),
                _num(origen["clase"]),
                _num(origen["cesion"]),
                _num(origen["reserva"]),
                _num(f["horas_ocupadas"]),
                _pct(f["porcentaje"]),
            ]
        )
    barras = [_barra(f["porcentaje"]) for f in filas_json]
    cabecera = ["Laboratorio", "Clases h", "Cesiones h", "Eventos h", "Ocupadas h", "%", ""]
    partes.append(
        _tabla_con_barras(cabecera, filas, barras, [70, 50, 55, 50, 58, 50, 166])
    )
    disponibles = filas_json[0]["horas_disponibles"]
    partes.append(
        Paragraph(
            f"Horas disponibles por laboratorio: {_num(disponibles)} h (unión de los"
            + " turnos M, MD, T y N de cada día, de lunes a sábado, sin feriados).",
            _PEQUENO,
        )
    )
    return partes


def _operatividad(reporte: Json) -> list[Flowable]:
    filas_json = cast(list[Json], reporte["operatividad"])
    partes: list[Flowable] = [Paragraph("Operatividad de PCs", _SECCION)]
    if not filas_json:
        return [*partes, Paragraph("No hay laboratorios activos.", _PEQUENO)]
    filas = [[str(f["codigo"]), str(f["pcs"]), _pct(f["porcentaje"])] for f in filas_json]
    barras = [_barra(f["porcentaje"]) for f in filas_json]
    partes.append(
        _tabla_con_barras(
            ["Laboratorio", "PCs", "% del tiempo operativa", ""],
            filas,
            barras,
            [70, 50, 110, 269],
        )
    )
    partes.append(
        Paragraph(
            "Tiempo de cada PC en estado operativa sobre el tiempo del rango (hasta ahora);"
            + " las PCs de baja no cuentan.",
            _PEQUENO,
        )
    )
    return partes


def _tickets(reporte: Json) -> list[Flowable]:
    t = cast(Json, reporte["tickets"])
    e = cast(Json, reporte["escalaciones"])
    partes: list[Flowable] = [
        Paragraph("Tickets de laboratorio", _SECCION),
        Paragraph(
            f"Total: <b>{t['total']}</b> · resueltos: {t['resueltos']} · pendientes:"
            + f" {t['pendientes']}",
            _NORMAL,
        ),
    ]
    por_tipo = cast(list[Json], t["por_tipo"])
    if por_tipo:
        filas = [
            [
                TIPOS_TICKET.get(str(x["tipo"]), str(x["tipo"])),
                str(x["total"]),
                str(x["resueltos"]),
                str(x["pendientes"]),
            ]
            for x in por_tipo
        ]
        partes += [
            Spacer(1, 4),
            actas_pdf.tabla(
                ["Tipo", "Total", "Resueltos", "Pendientes"], filas, [200, 90, 100, 109]
            ),
        ]
    fallas = cast(list[Json], t["top_fallas"])
    if fallas:
        texto = ", ".join(f"{escape(str(f['nombre']))} ({f['total']})" for f in fallas)
        partes.append(Paragraph(f"Fallas más frecuentes: {texto}", _NORMAL))
    partes += [
        Paragraph("Escalados a Soporte", _SECCION),
        Paragraph(
            f"Escalados: <b>{e['total']}</b> · resueltos por Soporte: {e['resueltas']} ·"
            + f" devueltos al laboratorio: {e['devueltas']}",
            _NORMAL,
        ),
    ]
    return partes


def _lista(
    titulo: str,
    vacio: str,
    filas_json: list[Json],
    cabecera: list[str],
    fila: Callable[[Json], list[str]],
    anchos: list[float],
) -> list[Flowable]:
    partes: list[Flowable] = [Paragraph(titulo, _SECCION)]
    if not filas_json:
        return [*partes, Paragraph(vacio, _PEQUENO)]
    visibles = filas_json[:MAX_FILAS_LISTA]
    partes.append(actas_pdf.tabla(cabecera, [fila(f) for f in visibles], anchos))
    if len(filas_json) > MAX_FILAS_LISTA:
        resto = len(filas_json) - MAX_FILAS_LISTA
        partes.append(Paragraph(f"… y {resto} más (consulta el detalle en la app).", _PEQUENO))
    return partes


def _franja(f: Json) -> str:
    return f"{_fecha(f['fecha'])} {f['hora_inicio']}–{f['hora_fin']}"


def generar(reporte: Json) -> bytes:
    """The PDF bytes of `reporte` (as built by `reporte_semanal.generar`)."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=48,
        rightMargin=48,
        topMargin=36,
        bottomMargin=44,
        title=f"{TITULO} {reporte['semana']}",
        author=actas_pdf.INSTITUCION,
        pageCompression=1 if actas_pdf.COMPRIMIR else 0,
    )
    partes: list[Flowable] = [
        actas_pdf.cabecera_institucional(),
        Spacer(1, 10),
        Paragraph(escape(TITULO), _TITULO),
        Paragraph(
            f"<b>Semana {escape(str(reporte['semana']))}</b> · del"
            + f" {_fecha(reporte['desde'])} al {_fecha(reporte['hasta'])}",
            _NORMAL,
        ),
    ]
    partes += _ocupacion(reporte)
    partes += _operatividad(reporte)
    partes += _tickets(reporte)
    partes += _lista(
        "Cesiones",
        "No hubo cesiones en el rango.",
        cast(list[Json], reporte["cesiones"]),
        ["Fecha y hora", "Lab.", "Materia", "Cede", "Recibe"],
        lambda f: [
            _franja(f),
            str(f["laboratorio"] or "—"),
            str(f["materia"]),
            str(f["docente"]),
            str(f["receptor"]),
        ],
        [100, 50, 125, 112, 112],
    )
    partes += _lista(
        "Reubicaciones",
        "No hubo reubicaciones en el rango.",
        cast(list[Json], reporte["reubicaciones"]),
        ["Fecha y hora", "Materia", "De", "A", "Motivo"],
        lambda f: [
            _franja(f),
            str(f["materia"]),
            str(f["origen"] or "—"),
            str(f["destino"] or f["aula_destino"] or "Sin laboratorio"),
            str(f["motivo"]),
        ],
        [100, 125, 50, 60, 164],
    )
    generado = datetime.now(actas_pdf.LA_PAZ).strftime("%d/%m/%Y %H:%M")
    pie = actas_pdf.pie_de_pagina(None, generado)
    doc.build(partes, onFirstPage=pie, onLaterPages=pie)
    return buf.getvalue()

"""PDF of an acta (reportlab, A4 portrait): entrega or devolución.

Institutional header (UPDS wordmark + Departamento de Sistemas), the title of
the tipo, the acta data, the assets and insumos tables, observaciones and the
two signature lines. The stored signature belongs to the person of the receptor
fields: in an entrega it is drawn above "Recibí conforme" (who receives); in a
devolución that person returns the equipment, so the labels swap ("Entregué
conforme" = funcionario, "Recibí conforme" = the Sistemas emisor) and the
signature goes above "Entregué conforme". A borrador carries a BORRADOR
watermark, an anulada acta an ANULADA watermark and the motivo. Print colors are
fixed here on purpose (paper, not the UI theme).
"""

import io
from datetime import datetime
from html import escape
from pathlib import Path
from typing import cast
from zoneinfo import ZoneInfo

from PIL import Image as PilImage
from PIL import UnidentifiedImageError
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import (
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus.flowables import Flowable

from app.services.asignacion import fotos

# Tests turn it off to search the text operators in the raw bytes.
COMPRIMIR = True

LA_PAZ = ZoneInfo("America/La_Paz")
LOGO = Path(__file__).resolve().parent / "recursos" / "logotipo-upds.png"
INSTITUCION = "Universidad Privada Domingo Savio — UPDS"
DEPARTAMENTO = "Departamento de Sistemas"

_TINTA = colors.HexColor("#1F2A44")
_SUAVE = colors.HexColor("#5B6475")
_LINEA = colors.HexColor("#B8BFCC")
_CABECERA = colors.HexColor("#E8ECF3")
_MARCA_AGUA = colors.Color(0.75, 0.1, 0.1, alpha=0.12)

TIPOS_ACTIVO = {
    "pc": "PC",
    "laptop": "Laptop",
    "impresora": "Impresora",
    "multifuncional": "Multifuncional",
    "proyector": "Proyector",
    "monitor": "Monitor",
    "red": "Equipo de red",
    "ups": "UPS",
    "otro": "Otro",
}

_ESTILOS = getSampleStyleSheet()
_NORMAL = ParagraphStyle("acta", parent=_ESTILOS["Normal"], fontSize=9.5, leading=12, textColor=_TINTA)
_PEQUENO = ParagraphStyle("acta-pequeno", parent=_NORMAL, fontSize=8, leading=10, textColor=_SUAVE)
_TITULO = ParagraphStyle("acta-titulo", parent=_NORMAL, fontSize=16, leading=20, fontName="Helvetica-Bold")
_SECCION = ParagraphStyle(
    "acta-seccion", parent=_NORMAL, fontSize=10.5, leading=14, fontName="Helvetica-Bold", spaceBefore=8
)
_FIRMA = ParagraphStyle("acta-firma", parent=_NORMAL, alignment=TA_CENTER, fontSize=9, leading=11)

TITULOS = {
    "entrega": "ACTA DE ENTREGA DE ACTIVOS E INSUMOS",
    "devolucion": "ACTA DE DEVOLUCIÓN / RETIRO DE EQUIPO",
}
ESTADOS_DESTINO = {"en_deposito": "En depósito", "baja": "Baja"}


def _es_devolucion(acta: dict[str, object]) -> bool:
    return acta.get("tipo") == "devolucion"


def cantidad_con_unidad(cantidad: int, unidad: str) -> str:
    """Same wording as horarios.fn_insumo_unidad: "1 unidad", "2 metros"."""
    if abs(cantidad) == 1:
        palabra = unidad
    elif unidad == "unidad":
        palabra = "unidades"
    else:
        palabra = f"{unidad}s"
    return f"{cantidad} {palabra}"


def _texto(valor: object) -> str:
    return escape("" if valor is None else str(valor))


def _fecha(valor: object) -> str:
    if not isinstance(valor, datetime):
        return ""
    return valor.astimezone(LA_PAZ).strftime("%d/%m/%Y %H:%M")


def nombre_archivo(acta: dict[str, object]) -> str:
    numero = acta.get("numero")
    return f"{numero}.pdf" if numero else f"borrador-acta-{acta['id']}.pdf"


def _imagen(ruta: Path, ancho: float, alto: float) -> Image | None:
    """The image flattened on white (PNG in memory), scaled to fit the box."""
    try:
        with PilImage.open(ruta) as img:
            rgba = img.convert("RGBA")
            fondo = PilImage.new("RGB", rgba.size, (255, 255, 255))
            fondo.paste(rgba, mask=rgba.getchannel("A"))
            buf = io.BytesIO()
            fondo.save(buf, "PNG")
            w, h = rgba.size
    except (OSError, UnidentifiedImageError, ValueError):
        return None
    escala = min(ancho / w, alto / h)
    _ = buf.seek(0)
    return Image(buf, width=w * escala, height=h * escala)


def _cabecera_institucional() -> Table:
    textos = [
        Paragraph(f"<b>{escape(INSTITUCION)}</b>", _NORMAL),
        Paragraph(escape(DEPARTAMENTO), _PEQUENO),
    ]
    logo = _imagen(LOGO, 90, 26) if LOGO.is_file() else None
    celdas: list[object] = [logo, textos] if logo is not None else [textos]
    tabla = Table([celdas], colWidths=[100, None] if logo is not None else [None])
    tabla.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LINEBELOW", (0, 0), (-1, -1), 0.8, _LINEA),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LEFTPADDING", (0, 0), (0, 0), 0),
            ]
        )
    )
    return tabla


def _tabla(cabecera: list[str], filas: list[list[str]], anchos: list[float]) -> Table:
    datos: list[list[Paragraph]] = [[Paragraph(f"<b>{escape(c)}</b>", _PEQUENO) for c in cabecera]]
    datos += [[Paragraph(_texto(v), _NORMAL) for v in fila] for fila in filas]
    tabla = Table(datos, colWidths=anchos, repeatRows=1)
    tabla.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), _CABECERA),
                ("GRID", (0, 0), (-1, -1), 0.5, _LINEA),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    return tabla


def _datos(acta: dict[str, object]) -> Table:
    ruta = cast(list[str], acta.get("ruta_area") or [])
    receptor = _texto(acta["receptor_nombre"])
    if acta.get("receptor_ci"):
        receptor += f" · CI {_texto(acta['receptor_ci'])}"
    if acta.get("receptor_cargo"):
        receptor += f" · {_texto(acta['receptor_cargo'])}"
    fecha = acta.get("emitida_en") or acta.get("created_at")
    area = escape(" › ".join(ruta) or str(acta["area_nombre"]))
    if _es_devolucion(acta):
        filas: list[tuple[str, str]] = [
            ("Fecha", _fecha(fecha)),
            ("Área de destino", area),
            ("Devuelve", receptor),
            ("Recibe (Sistemas)", _texto(acta.get("emisor_nombre"))),
        ]
    else:
        filas = [
            ("Fecha", _fecha(fecha)),
            ("Área receptora", area),
            ("Receptor", receptor),
            ("Entrega", _texto(acta.get("emisor_nombre"))),
        ]
    if acta.get("ubicacion_destino"):
        filas.insert(2, ("Ubicación destino", _texto(acta["ubicacion_destino"])))
    datos = [[Paragraph(f"<b>{escape(k)}</b>", _PEQUENO), Paragraph(v, _NORMAL)] for k, v in filas]
    tabla = Table(datos, colWidths=[110, None])
    tabla.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (0, -1), 0)]))
    return tabla


def _firmas(acta: dict[str, object], firma: Image | None) -> Table:
    espacio: Flowable = firma if firma is not None else Spacer(1, 50)
    persona = _texto(acta["receptor_nombre"])
    if acta.get("receptor_ci"):
        persona += f"<br/>CI {_texto(acta['receptor_ci'])}"
    emisor = _texto(acta.get("emisor_nombre"))
    if _es_devolucion(acta):
        # The funcionario returns (left, with the stored signature); Sistemas receives
        arriba: list[object] = [espacio, "", Spacer(1, 50)]
        izquierda = f"<b>Entregué conforme</b><br/>{persona}"
        derecha = f"<b>Recibí conforme</b><br/>{emisor}<br/>Sistemas"
    else:
        arriba = [Spacer(1, 50), "", espacio]
        izquierda = f"<b>Entregué conforme</b><br/>{emisor}"
        derecha = f"<b>Recibí conforme</b><br/>{persona}"
    datos: list[list[object]] = [
        arriba,
        [Paragraph(izquierda, _FIRMA), "", Paragraph(derecha, _FIRMA)],
    ]
    tabla = Table(datos, colWidths=[200, 50, 200], rowHeights=[60, None], hAlign="CENTER")
    tabla.setStyle(
        TableStyle(
            [
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, 0), "BOTTOM"),
                ("VALIGN", (0, 1), (-1, 1), "TOP"),
                ("LINEABOVE", (0, 1), (0, 1), 0.8, _TINTA),
                ("LINEABOVE", (2, 1), (2, 1), 0.8, _TINTA),
            ]
        )
    )
    return tabla


def _pagina(marca: str | None, generado: str):
    def dibujar(canvas: Canvas, doc: SimpleDocTemplate) -> None:
        canvas.saveState()
        if marca:
            canvas.setFillColor(_MARCA_AGUA)
            canvas.setFont("Helvetica-Bold", 96)
            canvas.translate(A4[0] / 2, A4[1] / 2)
            canvas.rotate(45)
            canvas.drawCentredString(0, -30, marca)
            canvas.rotate(-45)
            canvas.translate(-A4[0] / 2, -A4[1] / 2)
        canvas.setFillColor(_SUAVE)
        canvas.setFont("Helvetica", 7.5)
        canvas.drawString(doc.leftMargin, 24, f"Generado el {generado}")
        canvas.drawRightString(A4[0] - doc.rightMargin, 24, f"Página {canvas.getPageNumber()}")
        canvas.restoreState()

    return dibujar


def generar(acta: dict[str, object], firma_path: str | None, carpeta: str) -> bytes:
    """The PDF bytes of `acta` (as returned by `services.actas.obtener`)."""
    estado = acta["estado"]
    marca = {"borrador": "BORRADOR", "anulada": "ANULADA"}.get(str(estado))
    numero = acta.get("numero")
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=48,
        rightMargin=48,
        topMargin=40,
        bottomMargin=48,
        title=f"{TITULOS['devolucion' if _es_devolucion(acta) else 'entrega']} {numero or 'borrador'}",
        author=INSTITUCION,
        pageCompression=1 if COMPRIMIR else 0,
    )
    partes: list[Flowable] = [_cabecera_institucional(), Spacer(1, 14)]
    devolucion = _es_devolucion(acta)
    titulo = TITULOS["devolucion" if devolucion else "entrega"]
    subtitulo = f"N.º {escape(str(numero))}" if numero else "Borrador (sin número)"
    partes += [Paragraph(escape(titulo), _TITULO), Paragraph(f"<b>{subtitulo}</b>", _NORMAL), Spacer(1, 6)]
    if estado == "anulada":
        partes.append(
            Paragraph(
                f"<b>ANULADA</b> el {_fecha(acta.get('anulada_en'))} por "
                + f"{_texto(acta.get('anulada_por_nombre'))}. Motivo: {_texto(acta.get('motivo_anulacion'))}",
                _NORMAL,
            )
        )
        partes.append(Spacer(1, 6))
    partes.append(_datos(acta))

    items = cast(list[dict[str, object]], acta.get("items") or [])
    equipos = [i for i in items if i.get("activo_id") is not None]
    consumibles = [i for i in items if i.get("insumo_id") is not None]
    if equipos:
        partes.append(Paragraph("Activos devueltos" if devolucion else "Activos entregados", _SECCION))
        filas = [
            [
                str(i.get("codigo_activo") or ""),
                TIPOS_ACTIVO.get(str(i.get("activo_tipo")), str(i.get("activo_tipo") or "")),
                " ".join(str(x) for x in (i.get("marca"), i.get("modelo")) if x),
                str(i.get("numero_serie") or "—"),
            ]
            for i in equipos
        ]
        if devolucion:
            for fila, i in zip(filas, equipos, strict=True):
                destino = str(i.get("estado_destino") or "")
                fila.append(ESTADOS_DESTINO.get(destino, destino or "—"))
            cabecera = ["Código", "Tipo", "Marca / modelo", "Serie", "Estado destino"]
            partes.append(_tabla(cabecera, filas, [80, 70, 145, 114, 90]))
        else:
            partes.append(_tabla(["Código", "Tipo", "Marca / modelo", "Serie"], filas, [90, 80, 175, 154]))
    if consumibles:
        partes.append(Paragraph("Insumos entregados", _SECCION))
        filas = [
            [
                str(i.get("insumo_codigo") or ""),
                str(i.get("insumo_nombre") or ""),
                cantidad_con_unidad(cast(int, i["cantidad"]), str(i.get("unidad") or "unidad")),
            ]
            for i in consumibles
        ]
        partes.append(_tabla(["Código", "Nombre", "Cantidad"], filas, [90, 289, 120]))
    if not items:
        partes += [Spacer(1, 8), Paragraph("Sin líneas todavía.", _PEQUENO)]
    if acta.get("observaciones"):
        partes += [Paragraph("Observaciones", _SECCION), Paragraph(_texto(acta["observaciones"]), _NORMAL)]

    firma = None
    if firma_path:
        # 503 rather than a signed acta printed without its signature.
        ruta = fotos.existente(firma_path, carpeta)
        if ruta is not None:
            firma = _imagen(ruta, 170, 56)
    partes += [Spacer(1, 40), _firmas(acta, firma)]

    generado = datetime.now(LA_PAZ).strftime("%d/%m/%Y %H:%M")
    pie = _pagina(marca, generado)
    doc.build(partes, onFirstPage=pie, onLaterPages=pie)
    return buf.getvalue()


# Shared with the other institutional PDFs (weekly lab report): same header, tables and footer
cabecera_institucional = _cabecera_institucional
tabla = _tabla
pie_de_pagina = _pagina

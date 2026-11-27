"""PDF of an acta (GET /actas/{id}/pdf, reportlab).

The tests build the PDF without page compression (`actas_pdf.COMPRIMIR`) so
the text operators can be searched in the raw bytes.
"""

import io
from collections.abc import Iterator

import pytest
from PIL import Image

from app.models.usuario import Usuario
from app.services import actas_pdf
from tests.actas_util import URL, EntornoActas, activo
from tests.activos_util import auth, client, cuerpo, entero
from tests.insumos_util import insumo, movimiento


@pytest.fixture
def entorno(monkeypatch: pytest.MonkeyPatch) -> Iterator[EntornoActas]:
    monkeypatch.setattr(actas_pdf, "COMPRIMIR", False)
    e = EntornoActas()
    yield e
    e.limpiar()


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", (120, 40), (20, 20, 20, 255)).save(buf, "PNG")
    return buf.getvalue()


def _pdf(usuario: Usuario, acta_id: int) -> tuple[bytes, str]:
    r = client.get(f"{URL}/{acta_id}/pdf", headers=auth(usuario))
    assert r.status_code == 200, r.text
    assert r.headers["content-type"] == "application/pdf"
    return r.content, r.headers["content-disposition"]


def test_pdf_of_a_draft_an_emitted_and_an_annulled_acta(entorno: EntornoActas) -> None:
    jefe = entorno.usuario("Jefe")
    h = auth(jefe)
    area = entorno.area("Contabilidad")
    pc = activo(area, "PDF1", marca="Dell", modelo="Optiplex 3080", numero_serie="SN-PDF1")
    ins = insumo("PDF1")
    _ = movimiento(None, ins, "entrada", 5)
    body = {
        "area_id": area,
        "receptor_nombre": "Ana Quispe",
        "receptor_ci": "4455667",
        "receptor_cargo": "Contadora",
        "observaciones": "Equipo nuevo",
        "items": [{"activo_id": pc}, {"insumo_id": ins, "cantidad": 2}],
    }
    r = client.post(URL, json=body, headers=h)
    assert r.status_code == 201, r.text
    acta_id = entero(cuerpo(r)["id"])

    pdf, disposicion = _pdf(jefe, acta_id)
    assert pdf.startswith(b"%PDF")
    assert disposicion == f'inline; filename="borrador-acta-{acta_id}.pdf"'
    for texto in (b"BORRADOR", b"Ana Quispe", b"4455667", b"ZZACT-PDF1", b"SN-PDF1", b"ZZINS-PDF1",
                  b"2 unidades", b"Optiplex 3080", b"Equipo nuevo"):
        assert texto in pdf, texto
    imagenes = pdf.count(b"/Subtype /Image")

    r = client.post(f"{URL}/{acta_id}/emitir", headers=h)
    assert r.status_code == 200, r.text
    numero = str(cuerpo(r)["numero"])
    r = client.post(
        f"{URL}/{acta_id}/firma",
        data={"tipo": "dibujada"},
        files={"archivo": ("firma.png", _png(), "image/png")},
        headers=h,
    )
    assert r.status_code == 200, r.text
    pdf, disposicion = _pdf(jefe, acta_id)
    assert disposicion == f'inline; filename="{numero}.pdf"'
    assert numero.encode() in pdf
    assert b"BORRADOR" not in pdf
    assert pdf.count(b"/Subtype /Image") == imagenes + 1  # the signature

    r = client.post(f"{URL}/{acta_id}/anular", json={"motivo": "Receptor equivocado"}, headers=h)
    assert r.status_code == 200, r.text
    pdf, _disposicion = _pdf(jefe, acta_id)
    assert b"ANULADA" in pdf
    assert b"Receptor equivocado" in pdf


def test_pdf_permissions_and_missing(entorno: EntornoActas) -> None:
    area = entorno.area("Caja")
    r = client.post(URL, json={"area_id": area, "receptor_nombre": "Ana Quispe"}, headers=auth(entorno.usuario("Tecnico")))
    assert r.status_code == 201, r.text
    acta_id = cuerpo(r)["id"]
    assert client.get(f"{URL}/{acta_id}/pdf", headers=auth(entorno.usuario("Encargado"))).status_code == 403
    assert client.get(f"{URL}/999999999/pdf", headers=auth(entorno.usuario("Tecnico"))).status_code == 404

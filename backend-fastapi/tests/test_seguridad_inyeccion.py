"""Injection through exported files.

A name that starts with `=` (e.g. a profile or Google account named
`=HYPERLINK(...)`) is exported to XLSX as literal text, never as a formula, so
opening the schedule export in Excel cannot run or link anything. The text
itself is kept unchanged.
"""

import io
from uuid import uuid4

from openpyxl import load_workbook
from sqlalchemy import text

from app.db.base import SessionLocal
from tests import test_asignacion_operacion as operacion

API, client, _auth = operacion.API, operacion.client, operacion._auth
make_usuario = operacion.make_usuario


def test_xlsx_export_writes_formula_like_names_as_text(make_usuario) -> None:
    aux = make_usuario("Auxiliar")
    # The account name (Google profile or set by an admin) becomes the perfil name.
    nombre = f'=HYPERLINK("https://example.invalid/{uuid4().hex[:8]}","x")'
    with SessionLocal() as db:
        db.execute(
            text('update "Usuarios" set "DisplayName" = :n where "Id" = :id'),
            {"n": nombre, "id": aux.id},
        )
        db.commit()
    operacion._perfil_id(aux)

    r = client.get(
        f"{API}/horarios/export.xlsx", params={"tipo": "semanal"}, headers=_auth(aux)
    )
    assert r.status_code == 200, r.text
    hoja = load_workbook(io.BytesIO(r.content)).active
    assert hoja is not None
    celdas = [c for fila in hoja.iter_rows() for c in fila if c.value == nombre]
    assert len(celdas) == 1
    assert celdas[0].data_type == "s"

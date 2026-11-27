"""Tests S4 contra postgres-dev real. Filas marcadas TEST-S4, con limpieza."""

import os
from datetime import UTC, datetime

from fastapi.testclient import TestClient

from app.main import app
from app.services.csv_import import detectar_encoding, parse_csv
from app.services.horarios import LA_PAZ

UID_ADMIN = 1
UID_JEFE = 8
MARK = "TEST-S4-"

client = TestClient(app)


EMAILS = {
    1: "rodrigo.saavedra@demo.upds.test",
    8: "julio.mamani@demo.upds.test",
}
_tokens: dict[int, str] = {}


def h(uid: int) -> dict[str, str]:
    if uid not in _tokens:
        r = client.post(
            "/api/auth/login",
            json={"email": EMAILS[uid], "password": os.environ["SEED_PASSWORD"]},
        )
        assert r.status_code == 200, r.text
        _tokens[uid] = r.json()["token"]
    return {"Authorization": f"Bearer {_tokens[uid]}"}


def _csv_linea(
    num: int,
    fecha: str,
    area: str,
    solicitante: str,
    medio: str,
    categoria: str,
    descripcion: str,
    solucion: str,
) -> str:
    return f"{num};{fecha};{area};{solicitante};{medio};{categoria};{descripcion};{solucion}"


HEADER = "id;fecha;area;solicitante;medio;categoria;descripcion;solucion;obs;enlace"


def _limpiar():
    todas = client.get("/api/atenciones", headers=h(UID_JEFE)).json()
    for a in todas:
        if a["descripcion"].startswith(MARK):
            client.delete(f"/api/atenciones/{a['id']}", headers=h(UID_ADMIN))


def test_detectar_encoding():
    assert detectar_encoding(b"\xef\xbb\xbfhola") == "utf-8-sig"
    assert detectar_encoding(b"\xff\xfeh\x00") == "utf-16-le"
    assert detectar_encoding("ñandú".encode("latin-1")) == "latin-1"
    assert detectar_encoding("ñandú".encode()) == "utf-8"


def test_parse_puro_sin_db():
    contenido = "\n".join(
        [
            HEADER,
            _csv_linea(
                1,
                "18/09/2026",
                "Biblioteca",
                "ADM",
                "Interno",
                "impresion",
                f"{MARK}x",
                "Fix",
            ),
            _csv_linea(2, "mala", "X", "ZZZ", "Paloma", "Rara", f"{MARK}y", "Fix"),
            "corta",
            "no-num;18/09/2026;A;ADM;Interno;Otros;D;S",
            _csv_linea(
                3, "18/09/2026", "", "ADM", "Interno", "Otros", f"{MARK}z", "Fix"
            ),
        ]
    ).encode("latin-1")
    filas, errores = parse_csv(contenido)
    assert len(filas) == 2
    assert filas[0].categoria == "Impresión"
    assert filas[1].categoria == "Otros"
    assert filas[1].medio == "Interno"
    assert filas[1].usuario_solicitante == "ADM"
    assert filas[1].fecha == datetime.now(UTC).astimezone(LA_PAZ).date()
    # categoría rara + fila corta + N no numérico + campos faltantes, en orden de línea
    assert errores == [
        "Línea 3: categoría inválida 'Rara', se usará 'Otros'",
        "Línea 4: faltan columnas (se esperan al menos 8, hay 1)",
        "Línea 5: N 'no-num' no es un número entero",
        "Línea 6: faltan campos obligatorios",
    ]


def test_parse_respeta_comillas_con_punto_y_coma():
    contenido = (
        HEADER
        + '\n"7";18/09/2026;"Biblioteca";ADM;Interno;Otros;"No abre; da error";'
        + '"Se dijo ""reinicia""";"obs; larga";N/A\n'
    ).encode("utf-8")
    filas, errores = parse_csv(contenido)
    assert errores == []
    assert len(filas) == 1
    assert filas[0].area == "Biblioteca"
    assert filas[0].descripcion == "No abre; da error"
    assert filas[0].solucion == 'Se dijo "reinicia"'
    assert filas[0].observaciones == "obs; larga"
    assert filas[0].enlace is None


def test_parse_utf8_sin_bom_conserva_tildes():
    contenido = (
        HEADER
        + "\n"
        + _csv_linea(1, "", "Área Ñ", "ADM", "Interno", "Otros", "ñandú", "Solución")
    ).encode("utf-8")
    filas, errores = parse_csv(contenido)
    assert errores == []
    assert filas[0].area == "Área Ñ"
    assert filas[0].descripcion == "ñandú"
    assert filas[0].solucion == "Solución"


def test_parse_latin1_si_no_es_utf8_valido():
    contenido = (
        HEADER
        + "\n"
        + _csv_linea(1, "", "Área", "ADM", "Interno", "Otros", "ñandú", "Solución")
    ).encode("latin-1")
    filas, _ = parse_csv(contenido)
    assert filas[0].area == "Área"
    assert filas[0].descripcion == "ñandú"


def test_parse_utf16_con_bom():
    contenido = (
        HEADER
        + "\r\n"
        + _csv_linea(1, "", "Área", "ADM", "Interno", "Otros", "ñandú", "S")
    ).encode("utf-16")
    filas, errores = parse_csv(contenido)
    assert errores == []
    assert filas[0].descripcion == "ñandú"


def test_parse_ignora_lineas_en_blanco_sin_reportarlas():
    contenido = (
        HEADER
        + "\n\n"
        + _csv_linea(1, "", "A", "ADM", "Interno", "Otros", "D", "S")
        + "\n\n"
    ).encode("utf-8")
    filas, errores = parse_csv(contenido)
    assert len(filas) == 1
    assert errores == []


def test_import_latin1_con_tildes():
    area = client.get("/api/jerarquia/areas", headers=h(UID_ADMIN)).json()[0][
        "nombre"
    ]
    contenido = "\n".join(
        [
            HEADER,
            _csv_linea(
                1,
                "18/09/2026",
                area,
                "DOC",
                "WhatsApp",
                "Software",
                f"{MARK}ñandú",
                "Solución tú",
            ),
            _csv_linea(
                2,
                "18/09/2026",
                "Inexistente Zzz",
                "ADM",
                "Interno",
                "Otros",
                f"{MARK}b",
                "S",
            ),
        ]
    ).encode("latin-1")
    try:
        r = client.post(
            "/api/atenciones/import-csv",
            files={"file": ("carga.csv", contenido, "text/csv")},
            headers=h(UID_ADMIN),
        )
        assert r.status_code == 200, r.text
        assert r.json()["registros_insertados"] == 2
        todas = client.get("/api/atenciones", headers=h(UID_JEFE)).json()
        reales = [a for a in todas if a["descripcion"].startswith(MARK)]
        con_area = next(a for a in reales if a["area_solicitante"] == area)
        assert con_area["area_id"] is not None  # jerarquía resuelta
        sin_area = next(a for a in reales if a["area_solicitante"] == "Inexistente Zzz")
        assert sin_area["area_id"] is None  # legacy sin FK, igual se inserta
        assert "ñandú" in con_area["descripcion"]
    finally:
        _limpiar()
    resto = client.get("/api/atenciones", headers=h(UID_JEFE)).json()
    assert not [a for a in resto if a["descripcion"].startswith(MARK)]


def test_import_todo_malo_400():
    contenido = "\n".join(
        [
            HEADER,
            _csv_linea(1, "18/09/2026", "", "ADM", "Interno", "Otros", f"{MARK}z", "S"),
        ]
    ).encode()
    r = client.post(
        "/api/atenciones/import-csv",
        files={"file": ("todo.csv", contenido, "text/csv")},
        headers=h(UID_ADMIN),
    )
    assert r.status_code == 400


def test_import_archivo_invalido():
    assert (
        client.post(
            "/api/atenciones/import-csv",
            files={"file": ("x.txt", b"a;b", "text/plain")},
            headers=h(UID_ADMIN),
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/atenciones/import-csv",
            files={"file": ("vacio.csv", b"", "text/csv")},
            headers=h(UID_ADMIN),
        ).status_code
        == 400
    )


def test_import_rechaza_archivo_grande_413():
    grande = (HEADER + "\n").encode() + b"x" * (2 * 1024 * 1024 + 1)
    r = client.post(
        "/api/atenciones/import-csv",
        files={"file": ("grande.csv", grande, "text/csv")},
        headers=h(UID_ADMIN),
    )
    assert r.status_code == 413, r.text

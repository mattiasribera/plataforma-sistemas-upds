"""CSV import of office assets (POST /activos/importar, GET /activos/plantilla).

- UTF-8 with or without BOM, `;` or `,` detected from the header;
- `dry_run=true` validates every row (row number + Spanish message) and
  writes nothing;
- a real run is all-or-nothing: any row error -> 422 and no asset; else every
  row is inserted in one transaction with history origen `importacion`;
- duplicates (inside the file or against the DB) are row errors, no upsert;
- área by Areas.Codigo or exact Nombre.
"""

from collections.abc import Iterator
from typing import cast

import pytest

from tests.activos_util import (
    PREFIX,
    URL,
    Entorno,
    auth,
    client,
    cuerpo,
    filas,
    valor,
)

CABECERA = (
    "codigo_activo;tipo;marca;modelo;numero_serie;area;responsable;ubicacion;"
    + "estado;fecha_compra;garantia_hasta;ip;mac;notas"
)


@pytest.fixture
def entorno() -> Iterator[Entorno]:
    e = Entorno()
    yield e
    e.limpiar()


def _area_codigo(area_id: int) -> str:
    return str(valor('select "Codigo" from "Areas" where "Id" = :i', {"i": area_id}))


def _subir(
    entorno: Entorno, contenido: str, *, dry_run: bool, bom: bool = False, role: str = "Tecnico"
) -> tuple[int, dict[str, object]]:
    datos = (b"\xef\xbb\xbf" if bom else b"") + contenido.encode("utf-8")
    r = client.post(
        f"{URL}/importar",
        params={"dry_run": str(dry_run).lower()},
        files={"archivo": ("activos.csv", datos, "text/csv")},
        headers=auth(entorno.usuario(role)),
    )
    return r.status_code, cuerpo(r)


def _reporte(body: dict[str, object]) -> dict[str, object]:
    if "reporte" in body:
        return cast(dict[str, object], body["reporte"])
    detalle = cast(dict[str, object], body["detail"])
    return cast(dict[str, object], detalle["reporte"])


def _filas(reporte: dict[str, object]) -> list[dict[str, object]]:
    return cast(list[dict[str, object]], reporte["filas"])


def _importados() -> int:
    return cast(
        int,
        valor(
            "select count(*) from horarios.activos where codigo_activo like :p || 'I%'",
            {"p": PREFIX},
        ),
    )


def test_dry_run_reports_row_errors_without_writing(entorno: Entorno) -> None:
    area = entorno.area("Contabilidad")
    codigo = _area_codigo(area)
    nombre = f"Contabilidad {entorno.tag}"
    contenido = "\n".join(
        [
            CABECERA,
            f"{PREFIX}I1;pc;HP;ProDesk;SN-ZZ-I1;{codigo};Ana;Of. 1;operativo;2024-01-10;2027-01-10;10.0.0.5;aa:bb:cc:dd:ee:01;",
            f"{PREFIX}I2;nevera;;;;{nombre};;;;;;;;",
            f"{PREFIX}I1;pc;;;;{codigo};;;;;;;;",
            f"{PREFIX}I3;pc;;;SN-ZZ-I1;zz-no-existe;;;perdido;10/01/2025;01/01/2025;999.1.1.1;zz;",
            "",
        ]
    )
    status, body = _subir(entorno, contenido, dry_run=True)
    assert status == 200, body
    reporte = _reporte(body)
    assert (reporte["total"], reporte["validas"], reporte["con_errores"]) == (4, 1, 3)
    filas_ = _filas(reporte)
    assert [f["fila"] for f in filas_] == [2, 3, 4, 5]
    assert filas_[0]["errores"] == []
    assert "tipo" in " ".join(cast(list[str], filas_[1]["errores"])).lower()
    assert any("repetido" in e for e in cast(list[str], filas_[2]["errores"]))
    errores = " | ".join(cast(list[str], filas_[3]["errores"])).lower()
    for parte in ("área", "estado", "garantía", "ip", "mac", "serie"):
        assert parte in errores, errores
    assert _importados() == 0


def test_real_run_is_all_or_nothing(entorno: Entorno) -> None:
    area = entorno.area("Caja")
    codigo = _area_codigo(area)
    malo = "\n".join(
        [CABECERA, f"{PREFIX}I1;pc;;;;{codigo};;;;;;;;", f"{PREFIX}I2;pc;;;;-;;;;;;;;"]
    )
    status, body = _subir(entorno, malo, dry_run=False)
    assert status == 422, body
    assert _reporte(body)["con_errores"] == 1
    assert _importados() == 0


def test_valid_import_with_bom_and_commas(entorno: Entorno) -> None:
    area = entorno.area("Archivo")
    nombre = f"Archivo {entorno.tag}"
    contenido = "\n".join(
        [
            CABECERA.replace(";", ","),
            f"{PREFIX}I1,laptop,Dell,Latitude,SN-ZZ-L1,{nombre},Luis,,en_deposito,,,,,Caja 3",
            f"{PREFIX}I2,UPS,APC,,,{nombre},,,,,,,,",
        ]
    )
    status, body = _subir(entorno, contenido, dry_run=False, bom=True)
    assert status == 201, body
    assert _reporte(body)["importados"] == 2
    creados = filas(
        """
        select a.codigo_activo, a.tipo, a.estado, a.area_id, a.notas, h.origen, h.usuario_id
          from horarios.activos a
          join horarios.activos_historial h on h.activo_id = a.id and h.campo = 'alta'
         where a.codigo_activo like :p || 'I%' order by a.codigo_activo
        """,
        {"p": PREFIX},
    )
    assert [(c["codigo_activo"], c["tipo"], c["estado"]) for c in creados] == [
        (f"{PREFIX}I1", "laptop", "en_deposito"),
        (f"{PREFIX}I2", "ups", "operativo"),
    ]
    assert {c["area_id"] for c in creados} == {area}
    assert {c["origen"] for c in creados} == {"importacion"}
    assert creados[0]["notas"] == "Caja 3"
    assert all(c["usuario_id"] is not None for c in creados)
    # Importing the same file again: duplicates against the DB, nothing written
    status, body = _subir(entorno, contenido, dry_run=True)
    assert status == 200 and _reporte(body)["con_errores"] == 2


def test_header_and_file_errors(entorno: Entorno) -> None:
    status, body = _subir(entorno, "codigo;tipo\nX;pc", dry_run=True)
    assert status == 422, body
    assert "area" in str(body["detail"])
    status, body = _subir(entorno, CABECERA + "\n", dry_run=True)
    assert status == 422, body
    r = client.post(
        f"{URL}/importar",
        params={"dry_run": "true"},
        files={"archivo": ("a.csv", "código;tipo\n".encode("latin-1") + b"\xff\xfe", "text/csv")},
        headers=auth(entorno.usuario("Jefe")),
    )
    assert r.status_code == 422, r.text


def test_import_permissions_and_template(entorno: Entorno) -> None:
    status, _ = _subir(entorno, CABECERA, dry_run=True, role="Encargado")
    assert status == 403
    r = client.get(f"{URL}/plantilla", headers=auth(entorno.usuario("Tecnico")))
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    assert r.content.startswith(b"\xef\xbb\xbf")
    assert r.content.decode("utf-8-sig").splitlines()[0] == CABECERA
    assert client.get(f"{URL}/plantilla", headers=auth(entorno.usuario("Auxiliar"))).status_code == 403

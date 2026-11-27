"""Security of uploaded files (photos, signatures, CSV imports).

- A photo is decoded only when its content is JPEG, PNG or WebP (phone JPEGs
  with an MPO extension included), whatever content type the client declares:
  other Pillow decoders (GIF, BMP, TIFF, PPM, ...) are never reached.
- A decompression bomb (a tiny file that decodes to more pixels than Pillow's
  MAX_IMAGE_PIXELS) is rejected before decoding, instead of only warning and
  allocating hundreds of MB per request.
- Every rejected upload leaves no row and no file behind.
- Stored photos are served with `X-Content-Type-Options: nosniff`.
- The asset CSV import refuses files over 2 MB (413) before reading them.
"""

import io
from pathlib import Path

import pytest
from PIL import Image
from sqlalchemy import text

from app.db.base import SessionLocal
from tests import activos_util
from tests import test_asignacion_operacion as operacion

API, client = operacion.API, operacion.client
_auth, PREFIX = operacion._auth, operacion.PREFIX
# Fixtures reused from the lost-objects tests (test lab, users, data dir).
lab, make_usuario, fotos_dir = operacion.lab, operacion.make_usuario, operacion.fotos_dir


def _imagen(formato: str, modo: str, size: tuple[int, int], **kwargs: object) -> bytes:
    buf = io.BytesIO()
    Image.new(modo, size, 0).save(buf, formato, **kwargs)
    return buf.getvalue()


def _mpo() -> bytes:
    """A multi-picture JPEG, as many phone cameras save their photos."""
    buf = io.BytesIO()
    primera = Image.new("RGB", (64, 48), (200, 30, 30))
    segunda = Image.new("RGB", (64, 48), (30, 30, 200))
    primera.save(buf, "MPO", save_all=True, append_images=[segunda])
    return buf.getvalue()


def _subir(lab: dict, nombre: str, contenido: bytes, tipo: str):
    return client.post(
        f"{API}/objetos-perdidos",
        data={"nombre": f"{PREFIX}Sec", "ambiente_id": str(lab["id"])},
        files={"foto": (nombre, contenido, tipo)},
        headers=_auth(lab["aux"]),
    )


def _objetos() -> int:
    with SessionLocal() as db:
        return db.execute(
            text("select count(*) from horarios.objetos_perdidos where nombre = :n"),
            {"n": f"{PREFIX}Sec"},
        ).scalar_one()


def _archivos(carpeta: Path) -> set[Path]:
    return set(carpeta.rglob("*")) if carpeta.exists() else set()


@pytest.mark.parametrize(
    ("nombre", "contenido"),
    [
        ("x.png", _imagen("GIF", "P", (8, 8))),
        ("x.png", _imagen("BMP", "RGB", (8, 8))),
        ("x.png", _imagen("TIFF", "RGB", (8, 8))),
        ("x.png", _imagen("PPM", "RGB", (8, 8))),
    ],
    ids=["gif", "bmp", "tiff", "ppm"],
)
def test_photo_in_another_format_is_rejected_whatever_its_content_type(
    lab, fotos_dir: Path, nombre: str, contenido: bytes
) -> None:
    antes, archivos = _objetos(), _archivos(fotos_dir)
    r = _subir(lab, nombre, contenido, "image/png")
    assert r.status_code == 422, r.text
    assert _objetos() == antes
    assert _archivos(fotos_dir) == archivos


def test_decompression_bomb_is_rejected_before_decoding(lab, fotos_dir: Path) -> None:
    # 90 million pixels (over Pillow's MAX_IMAGE_PIXELS) in an ~11 KB PNG.
    bomba = _imagen("PNG", "1", (10_000, 9_000))
    assert len(bomba) < 64 * 1024
    antes, archivos = _objetos(), _archivos(fotos_dir)
    r = _subir(lab, "bomba.png", bomba, "image/png")
    assert r.status_code == 422, r.text
    assert _objetos() == antes
    assert _archivos(fotos_dir) == archivos


@pytest.mark.parametrize(
    ("nombre", "tipo", "contenido", "tamano"),
    [
        ("phone.jpg", "image/jpeg", _mpo(), (64, 48)),
        ("big.jpg", "image/jpeg", _imagen("JPEG", "RGB", (4000, 3000)), (4000, 3000)),
        ("firma.png", "image/png", _imagen("PNG", "RGBA", (600, 200)), (600, 200)),
        ("foto.webp", "image/webp", _imagen("WEBP", "RGB", (64, 48)), (64, 48)),
    ],
    ids=["phone-mpo-jpeg", "12mp-jpeg", "signature-png", "webp"],
)
def test_legitimate_photos_are_stored_and_served_with_nosniff(
    lab, fotos_dir: Path, nombre: str, tipo: str, contenido: bytes, tamano: tuple[int, int]
) -> None:
    r = _subir(lab, nombre, contenido, tipo)
    assert r.status_code == 201, r.text
    obj = r.json()
    assert (fotos_dir / obj["foto_path"]).is_file()

    r = client.get(
        f"{API}/objetos-perdidos/{obj['id']}/fotos/objeto", headers=_auth(lab["aux"])
    )
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/webp"
    assert r.headers["x-content-type-options"] == "nosniff"
    with Image.open(io.BytesIO(r.content)) as img:
        assert (img.format, img.size) == ("WEBP", tamano)

    url = f"{API}/objetos-perdidos/{obj['id']}"
    assert client.delete(url, headers=_auth(lab["enc"])).status_code == 204


@pytest.fixture
def entorno_activos():
    e = activos_util.Entorno()
    yield e
    e.limpiar()


def _activos_importados() -> int:
    return activos_util.entero(
        activos_util.valor(
            "select count(*) from horarios.activos where codigo_activo like :p",
            {"p": f"{activos_util.PREFIX}BIG%"},
        )
    )


def test_asset_import_over_2_mb_is_rejected_and_writes_nothing(entorno_activos) -> None:
    area = entorno_activos.area("Big")
    codigo = activos_util.valor('select "Codigo" from "Areas" where "Id" = :i', {"i": area})
    cabecera = (
        "codigo_activo;tipo;marca;modelo;numero_serie;area;responsable;ubicacion;"
        + "estado;fecha_compra;garantia_hasta;ip;mac;notas"
    )
    fila = f"{activos_util.PREFIX}BIG1;pc;;;;{codigo};;;;;;;;"
    # A valid file padded with blank lines (skipped by the parser) past 2 MB.
    contenido = (f"{cabecera}\n{fila}\n" + "\n" * (2 * 1024 * 1024)).encode()
    r = activos_util.client.post(
        f"{activos_util.URL}/importar",
        params={"dry_run": "false"},
        files={"archivo": ("activos.csv", contenido, "text/csv")},
        headers=activos_util.auth(entorno_activos.usuario("Tecnico")),
    )
    assert r.status_code == 413, r.text
    assert _activos_importados() == 0

"""The API keeps working when the file storage (the NAS in prod) is down.

Photos, signatures and other files live under ASIGNACION_DATA_DIR, a CIFS share
in production. When that share is unreachable only the file features fail, with
a 503 and a clear message; everything else answers normally, and files work
again as soon as the storage is back, without restarting the API.

An "unavailable" storage is simulated with a data dir whose parent is a regular
file (every filesystem call on it fails), and a hung one by making the storage
probe block.
"""

import threading
import time
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import text

from app.core.config import settings
from app.db.base import SessionLocal
from app.services.asignacion import fotos
from tests import actas_util, activos_util
from tests import test_asignacion_operacion as operacion
from tests.actas_util import EntornoActas

API, client = operacion.API, operacion.client
_auth, _registrar = operacion._auth, operacion._registrar
# Fixtures reused from the lost-objects tests (test lab, users and cleanup).
lab = operacion.lab
make_usuario = operacion.make_usuario

MENSAJE = "El almacenamiento de archivos no está disponible"


@pytest.fixture(autouse=True)
def _sonda_sin_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every request re-checks the storage (no cached verdict between steps)."""
    monkeypatch.setattr(fotos, "SONDA_TTL_OK", 0.0)
    monkeypatch.setattr(fotos, "SONDA_TTL_ERROR", 0.0)


def _caido(tmp_path: Path) -> Path:
    bloqueo = tmp_path / "nas"
    bloqueo.write_text("not a directory")
    return bloqueo / "asignacion"


def _usar(monkeypatch: pytest.MonkeyPatch, carpeta: Path) -> None:
    monkeypatch.setattr(settings, "ASIGNACION_DATA_DIR", str(carpeta))


def _objetos(nombre_like: str) -> int:
    with SessionLocal() as db:
        return db.execute(
            text("select count(*) from horarios.objetos_perdidos where nombre like :n"),
            {"n": nombre_like},
        ).scalar_one()


def test_upload_fails_with_503_and_other_endpoints_work(
    lab, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _usar(monkeypatch, _caido(tmp_path))
    antes = _objetos("ZZOP-%")

    r = _registrar(lab, lab["aux"])
    assert r.status_code == 503, r.text
    assert r.json()["detail"]["message"].startswith(MENSAJE)
    assert _objetos("ZZOP-%") == antes

    # Everything that does not need files keeps answering.
    assert client.get("/api/auth/config").status_code == 200
    lista = client.get(f"{API}/objetos-perdidos", headers=_auth(lab["aux"]))
    assert lista.status_code == 200


def test_reading_a_photo_fails_with_503_and_deleting_the_record_still_works(
    lab, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sano = tmp_path / "sano"
    sano.mkdir()
    _usar(monkeypatch, sano)
    r = _registrar(lab, lab["aux"])
    assert r.status_code == 201, r.text
    obj = r.json()

    _usar(monkeypatch, _caido(tmp_path))
    foto = client.get(
        f"{API}/objetos-perdidos/{obj['id']}/fotos/objeto", headers=_auth(lab["aux"])
    )
    assert foto.status_code == 503
    assert foto.json()["detail"]["message"].startswith(MENSAJE)

    # The row goes away even though its file cannot be removed right now.
    borrar = client.delete(
        f"{API}/objetos-perdidos/{obj['id']}", headers=_auth(lab["enc"])
    )
    assert borrar.status_code == 204
    with SessionLocal() as db:
        quedan = db.execute(
            text("select count(*) from horarios.objetos_perdidos where id = :id"),
            {"id": obj["id"]},
        ).scalar_one()
    assert quedan == 0


def test_files_work_again_when_the_storage_comes_back(
    lab, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    carpeta = _caido(tmp_path)
    _usar(monkeypatch, carpeta)
    assert _registrar(lab, lab["aux"]).status_code == 503

    # The share is mounted again: same path, no restart.
    carpeta.parent.unlink()
    carpeta.mkdir(parents=True)
    r = _registrar(lab, lab["aux"])
    assert r.status_code == 201, r.text
    assert (carpeta / "objetos-perdidos" / r.json()["foto_path"]).is_file()


def test_a_hung_storage_answers_503_quickly_without_piling_up_probes(
    lab, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sano = tmp_path / "colgado"
    sano.mkdir()
    _usar(monkeypatch, sano)
    liberar = threading.Event()
    llamadas: list[str] = []

    def colgada(ruta: str) -> None:
        llamadas.append(ruta)
        liberar.wait(10)

    monkeypatch.setattr(fotos, "SONDA_TIMEOUT", 0.3)
    monkeypatch.setattr(fotos, "_comprobar_carpeta", colgada)
    try:
        for _ in range(3):
            inicio = time.monotonic()
            r = _registrar(lab, lab["aux"])
            assert r.status_code == 503, r.text
            assert time.monotonic() - inicio < 3
        # One probe in flight at a time, however many requests arrive.
        assert len(llamadas) == 1
    finally:
        liberar.set()


@pytest.fixture
def entorno_actas() -> Iterator[EntornoActas]:
    e = EntornoActas()
    yield e
    e.limpiar()


def test_signed_acta_pdf_is_503_while_unsigned_ones_still_print(
    entorno_actas: EntornoActas, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sano = tmp_path / "sano"
    sano.mkdir()
    _usar(monkeypatch, sano)
    jefe = entorno_actas.usuario("Jefe")
    h = activos_util.auth(jefe)
    area = entorno_actas.area("Contabilidad")
    actas = []
    for codigo in ("NAS1", "NAS2"):
        pc = actas_util.activo(area, codigo)
        body = {"area_id": area, "receptor_nombre": "Ana", "items": [{"activo_id": pc}]}
        r = client.post(actas_util.URL, json=body, headers=h)
        assert r.status_code == 201, r.text
        actas.append(activos_util.entero(activos_util.cuerpo(r)["id"]))
    firmada, sin_firma = actas
    assert (
        client.post(f"{actas_util.URL}/{firmada}/emitir", headers=h).status_code == 200
    )
    r = client.post(
        f"{actas_util.URL}/{firmada}/firma",
        data={"tipo": "dibujada"},
        files={"archivo": ("firma.png", operacion._png(), "image/png")},
        headers=h,
    )
    assert r.status_code == 200, r.text

    _usar(monkeypatch, _caido(tmp_path))
    r = client.get(f"{actas_util.URL}/{firmada}/pdf", headers=h)
    assert r.status_code == 503
    assert r.json()["detail"]["message"].startswith(MENSAJE)
    r = client.get(f"{actas_util.URL}/{sin_firma}/pdf", headers=h)
    assert r.status_code == 200, r.text
    assert r.content.startswith(b"%PDF")

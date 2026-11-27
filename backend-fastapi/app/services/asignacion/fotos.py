"""Photos on disk (replace the Supabase Storage buckets `reportes-turno` and
`objetos-perdidos`).

Same approach as Soporte's `data/aux_reportes`: JPG/PNG/WEBP up to 5 MB, decoded
with Pillow and re-encoded as WebP (drops metadata, rejects non-images), stored
under `<ASIGNACION_DATA_DIR>/<bucket>/[<prefix>/]YYYY-MM/<uuid>.webp`. The DB
keeps the path relative to the bucket folder; file names are generated here,
never taken from the client.

In production the data dir is a CIFS share (the NAS) that can be down or hung.
Every file operation first asks `exigir_disponible`, a bounded probe of the data
dir run in a background thread: when the storage does not answer in time, or
answers with an error, the request gets a 503 instead of crashing or hanging,
and the rest of the API is unaffected. The probe re-checks every few seconds,
so files work again as soon as the share is back, without a restart.
"""

import contextlib
import errno
import io
import logging
import os
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from fastapi import HTTPException
from fastapi.responses import FileResponse
from PIL import Image, UnidentifiedImageError

from app.core.config import settings
from app.services.asignacion.sql import error_detail, not_found

MAX_BYTES = 5 * 1024 * 1024
TIPOS = ("image/jpeg", "image/png", "image/webp")
_FORMATOS = ("JPEG", "PNG", "WEBP")
_MAX_PIXELES = Image.MAX_IMAGE_PIXELS or 89_478_485
_WEBP_CALIDAD = 80
_DEFAULT_DIR = Path(__file__).resolve().parents[3] / "data" / "asignacion"
CARPETA = "reportes-turno"
CARPETA_OBJETOS = "objetos-perdidos"

logger = logging.getLogger(__name__)

NO_DISPONIBLE = (
    "El almacenamiento de archivos no está disponible. "
    "Intenta de nuevo en unos minutos."
)
# Seconds a request waits for the storage probe, and how long a verdict is
# reused before probing again (short, so a recovered share is noticed quickly).
SONDA_TIMEOUT = 2.0
SONDA_TTL_OK = 5.0
SONDA_TTL_ERROR = 5.0


class AlmacenamientoNoDisponible(HTTPException):
    def __init__(self) -> None:
        super().__init__(503, error_detail(NO_DISPONIBLE, None))


def _raiz() -> Path:
    return (
        Path(settings.ASIGNACION_DATA_DIR)
        if settings.ASIGNACION_DATA_DIR
        else _DEFAULT_DIR
    )


def _comprobar_carpeta(ruta: str) -> None:
    """Touch the data dir; raises OSError when the storage is unusable.

    A missing dir is fine (it is created on the first upload, as before).
    """
    with contextlib.suppress(FileNotFoundError):
        os.stat(ruta)


@dataclass
class _Sonda:
    hecha: threading.Event = field(default_factory=threading.Event)
    ok: bool = False


_lock = threading.Lock()
_veredictos: dict[str, tuple[bool, float]] = {}
_en_curso: dict[str, _Sonda] = {}


def _sondear(ruta: str, sonda: _Sonda) -> None:
    try:
        _comprobar_carpeta(ruta)
        sonda.ok = True
    except OSError as exc:
        logger.warning("File storage %s unavailable: %s", ruta, exc)
    except Exception:
        logger.exception("File storage probe of %s failed", ruta)
    finally:
        ttl = SONDA_TTL_OK if sonda.ok else SONDA_TTL_ERROR
        with _lock:
            _veredictos[ruta] = (sonda.ok, time.monotonic() + ttl)
            _en_curso.pop(ruta, None)
        sonda.hecha.set()


def disponible() -> bool:
    """Whether the data dir answers, waiting at most SONDA_TIMEOUT seconds.

    At most one probe per data dir runs at a time (a daemon thread, so a probe
    stuck on a hung share never blocks requests or the shutdown); concurrent
    requests wait on that same probe instead of starting new ones.
    """
    ruta = str(_raiz())
    with _lock:
        veredicto = _veredictos.get(ruta)
        if veredicto is not None and time.monotonic() < veredicto[1]:
            return veredicto[0]
        sonda = _en_curso.get(ruta)
        if sonda is None:
            sonda = _en_curso[ruta] = _Sonda()
            threading.Thread(
                target=_sondear, args=(ruta, sonda), daemon=True, name="sonda-archivos"
            ).start()
    if not sonda.hecha.wait(SONDA_TIMEOUT):
        logger.warning("File storage %s did not answer in %ss", ruta, SONDA_TIMEOUT)
        _marcar_caido()
        return False
    return sonda.ok


def _marcar_caido() -> None:
    """Remember a failed file operation so the next requests fail fast."""
    with _lock:
        _veredictos[str(_raiz())] = (False, time.monotonic() + SONDA_TTL_ERROR)


def exigir_disponible() -> None:
    """503 (user-safe message) when the file storage is down or hung."""
    if not disponible():
        raise AlmacenamientoNoDisponible()


def _es_fallo_de_almacenamiento(exc: OSError) -> bool:
    return exc.errno not in (errno.ENOENT, errno.EEXIST)


def base_dir(carpeta: str = CARPETA) -> Path:
    return (_raiz() / carpeta).resolve()


def resolve(relative: str, carpeta: str = CARPETA) -> Path | None:
    """Absolute path of a stored photo, or None if it would escape the folder."""
    base = base_dir(carpeta)
    path = (base / relative).resolve()
    return path if path.is_relative_to(base) and path != base else None


def guardar(
    content_type: str | None,
    contenido: bytes,
    carpeta: str = CARPETA,
    prefijo: str | None = None,
) -> str:
    """Validate and store one photo; returns its path relative to `carpeta`."""
    if (content_type or "").lower() not in TIPOS:
        raise HTTPException(
            415, error_detail("La foto debe ser JPG, PNG o WEBP.", None)
        )
    if not contenido:
        raise HTTPException(422, error_detail("La foto está vacía.", None))
    if len(contenido) > MAX_BYTES:
        raise HTTPException(413, error_detail("La foto supera los 5 MB.", None))
    try:
        # Only these decoders run, whatever type the client declared (phone
        # MPO photos open through the JPEG one).
        with Image.open(io.BytesIO(contenido), formats=_FORMATOS) as img:
            # Pillow only warns between MAX_IMAGE_PIXELS and twice that: refuse
            # the bomb here, before decoding hundreds of MB.
            ancho, alto = img.size
            if ancho * alto > _MAX_PIXELES:
                raise Image.DecompressionBombError(f"{ancho}x{alto}")
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGB")
            buf = io.BytesIO()
            img.save(buf, "WEBP", quality=_WEBP_CALIDAD)
    except (
        UnidentifiedImageError,
        Image.DecompressionBombError,
        OSError,
        SyntaxError,
        ValueError,
    ):
        raise HTTPException(
            422, error_detail("La foto no es una imagen válida.", None)
        ) from None
    relativo = f"{datetime.now(UTC):%Y-%m}/{uuid.uuid4().hex}.webp"
    if prefijo:
        relativo = f"{prefijo}/{relativo}"
    exigir_disponible()
    try:
        destino = base_dir(carpeta) / relativo
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_bytes(buf.getvalue())
    except OSError as exc:
        logger.warning("Could not store %s/%s: %s", carpeta, relativo, exc)
        _marcar_caido()
        raise AlmacenamientoNoDisponible() from None
    return relativo


def borrar(relativos: list[str | None], carpeta: str = CARPETA) -> None:
    """Remove stored photos; unknown or unsafe paths are ignored.

    Callers run this after their database change is committed, so a storage
    outage only leaves orphan files behind (logged), never fails the request.
    """
    pendientes = [r for r in relativos if r]
    if not pendientes:
        return
    if not disponible():
        logger.warning(
            "File storage unavailable; %d file(s) left in %s: %s",
            len(pendientes),
            carpeta,
            pendientes,
        )
        return
    for relativo in pendientes:
        try:
            path = resolve(relativo, carpeta)
            if path is not None:
                path.unlink(missing_ok=True)
        except OSError as exc:
            logger.warning("Could not remove %s/%s: %s", carpeta, relativo, exc)
            if _es_fallo_de_almacenamiento(exc):
                _marcar_caido()


def existente(relativo: str | None, carpeta: str = CARPETA) -> Path | None:
    """Absolute path of a stored file that exists, else None.

    503 when the storage is unavailable (never a misleading 404).
    """
    if not relativo:
        return None
    exigir_disponible()
    try:
        path = resolve(relativo, carpeta)
        return path if path is not None and path.is_file() else None
    except OSError as exc:
        if not _es_fallo_de_almacenamiento(exc):
            return None
        logger.warning("Could not read %s/%s: %s", carpeta, relativo, exc)
        _marcar_caido()
        raise AlmacenamientoNoDisponible() from None


_MEDIA_TYPES = {
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
}


def servir(relativo: str | None, carpeta: str = CARPETA) -> FileResponse:
    """Private (no-store) response with a stored photo; 404 if it is missing."""
    path = existente(relativo, carpeta)
    if path is None:
        raise not_found()
    return FileResponse(
        path,
        media_type=_MEDIA_TYPES.get(path.suffix.lower(), "application/octet-stream"),
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )

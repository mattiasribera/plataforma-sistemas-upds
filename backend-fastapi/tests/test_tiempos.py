"""Request timing: `Server-Timing` header plus one log line per request."""

import logging
import re

import pytest
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient

from app.core import tiempos
from app.core.tiempos import LOGGER, TiemposMiddleware
from app.main import app as app_real

SERVER_TIMING = re.compile(r"^app;dur=\d+(\.\d)?$")


def _app() -> FastAPI:
    mini = FastAPI()
    mini.add_middleware(TiemposMiddleware)

    @mini.get("/x")
    def x():
        return {"ok": True}

    @mini.get("/stream")
    def stream():
        return StreamingResponse(iter([b"a", b"b", b"c"]), media_type="text/plain")

    @mini.get("/boom")
    def boom():
        raise RuntimeError("boom")

    return mini


def _registros(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [r for r in caplog.records if r.name == LOGGER]


def test_response_carries_server_timing():
    r = TestClient(_app()).get("/x")
    assert r.status_code == 200
    assert SERVER_TIMING.match(r.headers["server-timing"])


def test_streaming_response_still_works_and_is_timed():
    r = TestClient(_app()).get("/stream")
    assert r.text == "abc"
    assert SERVER_TIMING.match(r.headers["server-timing"])


def test_one_log_record_without_query_string(caplog: pytest.LogCaptureFixture):
    caplog.set_level(logging.INFO, logger=LOGGER)
    TestClient(_app()).get("/x?secret=1")
    registros = _registros(caplog)
    assert len(registros) == 1
    mensaje = registros[0].getMessage()
    assert registros[0].levelno == logging.INFO
    assert re.search(r"GET /x 200 \d+\.\d ms", mensaje)
    assert "secret" not in mensaje
    assert "?" not in mensaje


def test_slow_request_logs_warning(
    caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(tiempos, "UMBRAL_LENTO_MS", 0)
    caplog.set_level(logging.INFO, logger=LOGGER)
    TestClient(_app()).get("/x")
    registros = _registros(caplog)
    assert len(registros) == 1
    assert registros[0].levelno == logging.WARNING


def test_failing_request_logs_500(caplog: pytest.LogCaptureFixture):
    caplog.set_level(logging.INFO, logger=LOGGER)
    r = TestClient(_app(), raise_server_exceptions=False).get("/boom")
    assert r.status_code == 500
    registros = _registros(caplog)
    assert len(registros) == 1
    assert re.search(r"GET /boom 500 \d+\.\d ms", registros[0].getMessage())


def test_real_app_health_carries_server_timing():
    r = TestClient(app_real).get("/health")
    assert r.status_code == 200
    assert SERVER_TIMING.match(r.headers["server-timing"])

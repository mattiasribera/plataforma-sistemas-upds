"""Rate limiting: login brute force lockout and the per-IP API request cap.

Every test enables the limiter explicitly (the suite runs with it off, see
conftest) and starts from empty counters, keyed by its own client IP.
"""

import os

import pytest
from fastapi.testclient import TestClient

from app.core import rate_limit
from app.core.config import settings
from app.main import app

client = TestClient(app)
EMAIL = "rodrigo.saavedra@demo.upds.test"


@pytest.fixture(autouse=True)
def limitador(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "LOGIN_MAX_FAILURES", 3)
    monkeypatch.setattr(settings, "LOGIN_IP_MAX_FAILURES", 5)
    monkeypatch.setattr(settings, "RATE_LIMIT_API_PER_MINUTE", 1000)
    rate_limit.reset()
    yield
    rate_limit.reset()


def _ip(ip: str) -> dict[str, str]:
    return {"CF-Connecting-IP": ip}


def _login(password: str, ip: str, email: str = EMAIL):
    return client.post(
        "/api/auth/login", json={"email": email, "password": password}, headers=_ip(ip)
    )


def test_bloquea_el_correo_tras_varios_fallos_desde_la_misma_ip():
    for _ in range(3):
        assert _login("mala", "203.0.113.1").status_code == 401
    r = _login(os.environ["SEED_PASSWORD"], "203.0.113.1")
    assert r.status_code == 429
    assert "Demasiados intentos" in r.json()["detail"]
    assert int(r.headers["Retry-After"]) > 0


def test_el_bloqueo_de_un_correo_no_afecta_a_otra_ip():
    for _ in range(3):
        _login("mala", "203.0.113.2")
    assert _login(os.environ["SEED_PASSWORD"], "203.0.113.3").status_code == 200


def test_un_login_correcto_limpia_los_fallos_del_correo():
    for _ in range(2):
        _login("mala", "203.0.113.4")
    assert _login(os.environ["SEED_PASSWORD"], "203.0.113.4").status_code == 200
    for _ in range(2):
        assert _login("mala", "203.0.113.4").status_code == 401
    assert _login(os.environ["SEED_PASSWORD"], "203.0.113.4").status_code == 200


def test_bloquea_la_ip_que_prueba_muchos_correos():
    for i in range(5):
        assert (
            _login("mala", "203.0.113.5", email=f"nadie{i}@upds.edu.bo").status_code
            == 401
        )
    assert _login(os.environ["SEED_PASSWORD"], "203.0.113.5").status_code == 429


def test_el_cambio_de_password_cuenta_como_intento():
    token = _login(os.environ["SEED_PASSWORD"], "203.0.113.6").json()["token"]
    h = {"Authorization": f"Bearer {token}", **_ip("203.0.113.6")}
    body = {"actual": "mala", "nueva": "otra-clave-larga"}
    for _ in range(3):
        assert (
            client.post("/api/auth/password", json=body, headers=h).status_code == 401
        )
    assert client.post("/api/auth/password", json=body, headers=h).status_code == 429


def test_tope_de_pedidos_por_ip(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_API_PER_MINUTE", 3)
    for _ in range(3):
        assert (
            client.get("/api/auth/config", headers=_ip("203.0.113.7")).status_code
            == 200
        )
    r = client.get("/api/auth/config", headers=_ip("203.0.113.7"))
    assert r.status_code == 429
    assert int(r.headers["Retry-After"]) > 0
    # another client is unaffected
    assert client.get("/api/auth/config", headers=_ip("203.0.113.8")).status_code == 200


def test_health_queda_fuera_del_tope(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_API_PER_MINUTE", 1)
    for _ in range(3):
        assert client.get("/health", headers=_ip("203.0.113.9")).status_code == 200


def test_desactivado_no_limita(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", False)
    for _ in range(5):
        _login("mala", "203.0.113.10")
    assert _login(os.environ["SEED_PASSWORD"], "203.0.113.10").status_code == 200


def test_sin_header_de_cloudflare_usa_la_ip_de_la_conexion():
    for _ in range(3):
        client.post("/api/auth/login", json={"email": EMAIL, "password": "mala"})
    r = client.post(
        "/api/auth/login",
        json={"email": EMAIL, "password": os.environ["SEED_PASSWORD"]},
    )
    assert r.status_code == 429


def test_ventana_deslizante_libera_al_vencer():
    ventana = rate_limit.SlidingWindow()
    reloj = [100.0]
    ventana.now = lambda: reloj[0]
    assert ventana.hit("k", limit=2, window=60)
    assert ventana.hit("k", limit=2, window=60)
    assert not ventana.hit("k", limit=2, window=60)
    assert ventana.retry_after("k", window=60) == 60
    reloj[0] += 61
    assert ventana.hit("k", limit=2, window=60)


def test_intentos_simultaneos_no_pasan_el_limite():
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(max_workers=10) as pool:
        codigos = list(
            pool.map(lambda _: _login("mala", "203.0.113.11").status_code, range(10))
        )
    assert codigos.count(401) == 3
    assert codigos.count(429) == 7


def test_una_ip_bloqueada_no_guarda_correos_nuevos():
    for i in range(5):
        _login("mala", "203.0.113.12", email=f"nadie{i}@upds.edu.bo")
    antes = len(rate_limit._fallos._hits)
    for i in range(20):
        r = _login("mala", "203.0.113.12", email=f"{'x' * 5000}{i}@upds.edu.bo")
        assert r.status_code == 429
    assert len(rate_limit._fallos._hits) == antes


def test_bloqueado_igual_valida_la_password_nueva_primero():
    token = _login(os.environ["SEED_PASSWORD"], "203.0.113.13").json()["token"]
    h = {"Authorization": f"Bearer {token}", **_ip("203.0.113.13")}
    for _ in range(3):
        client.post(
            "/api/auth/password",
            json={"actual": "mala", "nueva": "otra-clave-larga"},
            headers=h,
        )
    r = client.post(
        "/api/auth/password", json={"actual": "mala", "nueva": "x"}, headers=h
    )
    assert r.status_code == 400


def test_ip_confiable_no_bloquea_a_todos_pero_si_a_la_cuenta(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(
        settings, "RATE_LIMIT_TRUSTED_IPS", "198.51.100.1, 198.51.100.2"
    )
    monkeypatch.setattr(settings, "RATE_LIMIT_API_PER_MINUTE", 2)
    campus = "198.51.100.1"
    for i in range(8):
        assert _login("mala", campus, email=f"nadie{i}@upds.edu.bo").status_code == 401
    assert _login(os.environ["SEED_PASSWORD"], campus).status_code == 200
    for _ in range(3):
        assert _login("mala", campus).status_code == 401
    assert _login(os.environ["SEED_PASSWORD"], campus).status_code == 429
    # nor does the per-minute API cap apply to it
    for _ in range(4):
        assert client.get("/api/auth/config", headers=_ip(campus)).status_code == 200

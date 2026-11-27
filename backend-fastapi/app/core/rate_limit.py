"""In-memory rate limiting: login brute force lockout and a per-IP API request cap.

The API runs as a single uvicorn process, so process memory is enough; the
counters reset on restart, which is acceptable for throttling. Limits come from
`settings` at call time so they can be tuned (or switched off) without code.

Client IP: production sits behind Cloudflare (tunnel -> nginx -> API), and the
Cloudflare edge always overwrites `CF-Connecting-IP` with the real client
address, so a client cannot spoof it. `X-Forwarded-For` is ignored on purpose:
its first hop is client-controlled. This trust holds only while the API is
reachable solely through that path (the prod api service publishes no ports);
exposing the API or nginx directly would let anyone pick their own key.
"""

import hashlib
import math
import threading
import time
from collections import deque
from collections.abc import Awaitable, Callable

from fastapi import HTTPException, Request
from starlette.responses import JSONResponse, Response

from app.core.config import settings

LOGIN_WINDOW_SECONDS = 15 * 60
API_WINDOW_SECONDS = 60
# Keys idle longer than the longest window are dropped once the table grows past this.
MAX_KEYS = 50_000

MUCHOS_INTENTOS = "Demasiados intentos fallidos. Vuelve a intentarlo en {minutos} min."
MUCHOS_PEDIDOS = "Demasiadas solicitudes. Espera un momento y vuelve a intentarlo."


class SlidingWindow:
    """Timestamps per key within a sliding window; thread-safe."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()
        self.now: Callable[[], float] = time.monotonic

    def _count(self, key: str, window: float, now: float) -> int:
        """Hits of `key` inside the window; never creates an entry (reads stay free)."""
        hits = self._hits.get(key)
        if hits is None:
            return 0
        while hits and hits[0] <= now - window:
            hits.popleft()
        if not hits:
            del self._hits[key]
            return 0
        return len(hits)

    def _gc(self, now: float) -> None:
        if len(self._hits) <= MAX_KEYS:
            return
        horizon = now - LOGIN_WINDOW_SECONDS
        for key in [k for k, v in self._hits.items() if not v or v[-1] <= horizon]:
            del self._hits[key]

    def hit(self, key: str, limit: int, window: float) -> bool:
        """Record one hit; False (not recorded) once `limit` is reached."""
        return self.reserve(((key, limit),), window) is None

    def reserve(self, keys: tuple[tuple[str, int], ...], window: float) -> str | None:
        """Atomically record one hit on every key, or none if any is at its limit.

        Returns the first key at its limit (nothing recorded), else None. Check
        and record share one lock, so concurrent requests cannot all slip past.
        """
        with self._lock:
            now = self.now()
            for key, limit in keys:
                if self._count(key, window, now) >= limit:
                    return key
            self._gc(now)
            for key, _ in keys:
                self._hits.setdefault(key, deque()).append(now)
            return None

    def refund(self, *keys: str) -> None:
        """Undo the latest hit of each key (a reserved attempt that did not fail)."""
        with self._lock:
            for key in keys:
                hits = self._hits.get(key)
                if hits:
                    hits.pop()
                if not hits:
                    self._hits.pop(key, None)

    def retry_after(self, key: str, window: float) -> int:
        """Whole seconds until the oldest hit leaves the window (at least 1)."""
        with self._lock:
            hits = self._hits.get(key)
            if not hits:
                return 1
            return max(1, math.ceil(hits[0] + window - self.now()))

    def clear(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


_fallos = SlidingWindow()
_pedidos = SlidingWindow()


def reset() -> None:
    """Forget every counter (tests)."""
    _fallos.reset()
    _pedidos.reset()


def client_ip(request: Request) -> str:
    cf = request.headers.get("cf-connecting-ip", "").strip()
    if cf:
        return cf
    return request.client.host if request.client else "desconocido"


def _confiable(ip: str) -> bool:
    return ip in settings.rate_limit_trusted_ips


def _claves(ip: str, email: str) -> tuple[str, str]:
    """IP key and account-from-this-IP key; the email is hashed so its size never matters."""
    cuenta = hashlib.sha256(email.strip().lower().encode()).hexdigest()[:32]
    return f"ip:{ip}", f"cuenta:{ip}:{cuenta}"


def _demasiados(retry: int) -> HTTPException:
    return HTTPException(
        status_code=429,
        detail=MUCHOS_INTENTOS.format(minutos=max(1, math.ceil(retry / 60))),
        headers={"Retry-After": str(retry)},
    )


class Intento:
    """One reserved password attempt: it counts as failed unless released.

    Reserve before checking the password, then call `ok()` on success or
    `cancel()` when the attempt ended without a wrong password (e.g. 403).
    """

    def __init__(self, claves: tuple[str | None, str] | None) -> None:
        self._claves = claves

    def ok(self) -> None:
        """Correct password: refund the IP hit and clear the account's failures."""
        if self._claves:
            por_ip, por_cuenta = self._claves
            if por_ip:
                _fallos.refund(por_ip)
            _fallos.clear(por_cuenta)
            self._claves = None

    def cancel(self) -> None:
        if self._claves:
            _fallos.refund(*(k for k in self._claves if k))
            self._claves = None


def reservar_intento(request: Request, email: str) -> Intento:
    """Count a password attempt up front, or raise 429 when the limit is reached.

    Limits, over 15 minutes: failures per account from one IP, and failures per
    IP across accounts. The IP is checked first. The account key includes the IP,
    so nobody outside a network can lock someone else's account.

    A trusted IP (a shared campus egress) skips the IP-wide cap, so one person
    there cannot lock everyone out; each account keeps its own limit.
    """
    if not settings.RATE_LIMIT_ENABLED:
        return Intento(None)
    ip = client_ip(request)
    por_ip, por_cuenta = _claves(ip, email)
    limites = [(por_cuenta, settings.LOGIN_MAX_FAILURES)]
    if not _confiable(ip):
        limites.insert(0, (por_ip, settings.LOGIN_IP_MAX_FAILURES))
    bloqueada = _fallos.reserve(tuple(limites), LOGIN_WINDOW_SECONDS)
    if bloqueada:
        raise _demasiados(_fallos.retry_after(bloqueada, LOGIN_WINDOW_SECONDS))
    return Intento((None if _confiable(ip) else por_ip, por_cuenta))


Siguiente = Callable[[Request], Awaitable[Response]]


async def api_rate_limit(request: Request, call_next: Siguiente) -> Response:
    """Cap requests per client IP on /api (health, websockets and trusted IPs excluded)."""
    if not settings.RATE_LIMIT_ENABLED or not request.url.path.startswith("/api"):
        return await call_next(request)
    ip = client_ip(request)
    if _confiable(ip):
        return await call_next(request)
    key = f"api:{ip}"
    if not _pedidos.hit(key, settings.RATE_LIMIT_API_PER_MINUTE, API_WINDOW_SECONDS):
        retry = _pedidos.retry_after(key, API_WINDOW_SECONDS)
        return JSONResponse(
            {"detail": MUCHOS_PEDIDOS},
            status_code=429,
            headers={"Retry-After": str(retry)},
        )
    return await call_next(request)


def limitar_demo(request: Request) -> None:
    """Cap demo sign-ins (`POST /api/auth/demo`) per client IP per minute, or raise 429."""
    if not settings.RATE_LIMIT_ENABLED:
        return
    key = f"demo:{client_ip(request)}"
    if not _pedidos.hit(key, settings.DEMO_LOGIN_PER_MINUTE, API_WINDOW_SECONDS):
        retry = _pedidos.retry_after(key, API_WINDOW_SECONDS)
        raise HTTPException(
            status_code=429, detail=MUCHOS_PEDIDOS, headers={"Retry-After": str(retry)}
        )

"""Shared helpers of the office assets tests (test_activos*.py, migration 0050).

Every test builds its own users, sector and áreas and removes them (with the
assets, history, tickets, expirations and warnings they produced) at teardown.
Assets created by the tests carry the `ZZACT-` code prefix.
"""

import os
from datetime import UTC, datetime
from typing import cast
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.base import SessionLocal
from app.main import app
from app.models.usuario import Usuario
from app.services.tokens import crear_token

API = "/api/asignacion"
URL = f"{API}/activos"
DOMAIN = "test-activos.local"
PREFIX = "ZZACT-"
VENC_PREFIX = "zzact-venc-"


def _cliente() -> httpx.Client:
    # Typed as its httpx base (starlette annotates TestClient with httpx._types).
    return TestClient(app)


client = _cliente()


def auth(usuario: Usuario) -> dict[str, str]:
    token = crear_token(
        usuario.id,
        usuario.display_name,
        usuario.role,
        usuario.email,
        os.environ["JWT_SECRET"],
    )
    return {"Authorization": f"Bearer {token}"}


class Entorno:
    """Users, a sector with áreas, and the cleanup of everything they touched."""

    def __init__(self) -> None:
        self.usuarios: list[int] = []
        self.sector: int | None = None
        self.tag: str = uuid4().hex[:8]

    def usuario(self, role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Activos {role} {uuid4().hex[:4]}",
                role=role,
                can_view_dashboard=False,
                activo=True,
                created_at=now,
                updated_at=now,
            )
            db.add(usuario)
            db.commit()
            db.refresh(usuario)
            db.expunge(usuario)
        self.usuarios.append(usuario.id)
        return usuario

    def area(self, nombre: str) -> int:
        """An active área (inside this test's own sector); returns Areas.Id."""
        with SessionLocal() as db:
            if self.sector is None:
                self.sector = cast(
                    int,
                    db.execute(
                        text(
                            'insert into "GruposPadres" ("Nombre", "Codigo", "Orden")'
                            + ' values (:n, :c, 998) returning "Id"'
                        ),
                        {"n": f"ZZACT sector {self.tag}", "c": f"zzact-{self.tag}"},
                    ).scalar_one(),
                )
            area_id = cast(
                int,
                db.execute(
                    text(
                        """
                        insert into "Areas" ("GrupoPadreId", "Nombre", "Codigo",
                                             "Activo", "Criticidad")
                        values (:gp, :n, :c, true, 2) returning "Id"
                        """
                    ),
                    {
                        "gp": self.sector,
                        "n": f"{nombre} {self.tag}",
                        "c": f"zzact-{nombre.lower().replace(' ', '-')}-{self.tag}",
                    },
                ).scalar_one(),
            )
            db.commit()
        return area_id

    def limpiar(self) -> None:
        uids = self.usuarios or [-1]
        with SessionLocal() as db:
            activos = cast(
                list[int],
                list(
                    db.execute(
                        text(
                            """
                            select id from horarios.activos
                             where codigo_activo like :p || '%'
                                or area_id in (select "Id" from "Areas"
                                                where "GrupoPadreId" = :gp)
                            """
                        ),
                        {"p": PREFIX, "gp": self.sector or -1},
                    ).scalars()
                ),
            ) or [-1]
            vencs = cast(
                list[int],
                list(
                    db.execute(
                        text(
                            """
                            select id from horarios.vencimientos
                             where nombre like :p || '%' or activo_id = any(:a)
                            """
                        ),
                        {"p": VENC_PREFIX, "a": activos},
                    ).scalars()
                ),
            ) or [-1]
            pasos: list[tuple[str, dict[str, object]]] = [
                (
                    'delete from "Atenciones" where "ActivoId" = any(:a) or "UsuarioId" = any(:u)',
                    {"a": activos, "u": uids},
                ),
                (
                    "delete from horarios.avisos where tipo = 'vencimiento' and enlace = any(:e)",
                    {"e": [f"/vencimientos?id={v}" for v in vencs]},
                ),
                ("delete from horarios.vencimientos where id = any(:v)", {"v": vencs}),
                (
                    """
                    delete from horarios.auditoria_catalogos
                     where tabla = 'vencimientos' and registro = any(:r)
                    """,
                    {"r": [str(v) for v in vencs]},
                ),
                ("delete from horarios.activos where id = any(:a)", {"a": activos}),
                ('delete from "AuditoriaCambios" where "UsuarioId" = any(:u)', {"u": uids}),
                ('delete from "Areas" where "GrupoPadreId" = :gp', {"gp": self.sector or -1}),
                ('delete from "GruposPadres" where "Id" = :gp', {"gp": self.sector or -1}),
                ("delete from horarios.permisos_usuario where usuario_id = any(:u)", {"u": uids}),
                ("delete from horarios.perfiles where usuario_id = any(:u)", {"u": uids}),
                ('delete from "Usuarios" where "Id" = any(:u)', {"u": uids}),
            ]
            for sql, params in pasos:
                _ = db.execute(text(sql), params)
            db.commit()


def filas(sql: str, params: dict[str, object] | None = None) -> list[dict[str, object]]:
    """Rows of a read query as plain dicts."""
    with SessionLocal() as db:
        return [dict(f) for f in db.execute(text(sql), params or {}).mappings()]


def valor(sql: str, params: dict[str, object] | None = None) -> object:
    """First column of the first row (None when there is no row)."""
    with SessionLocal() as db:
        return cast(object, db.execute(text(sql), params or {}).scalar())


def ejecutar_como(
    usuario_id: int | None, sql: str, params: dict[str, object] | None = None
) -> object:
    """Run `sql` in one committed transaction bound to `usuario_id`
    (app.usuario_id, like AsignacionDb); returns the first column of a
    RETURNING row, or None."""
    with SessionLocal() as db:
        if usuario_id is not None:
            _ = db.execute(
                text("select set_config('app.usuario_id', :u, true)"),
                {"u": str(usuario_id)},
            )
        resultado = db.execute(text(sql), params or {})
        primero = cast(object, resultado.scalar()) if "returning" in sql.lower() else None
        db.commit()
        return primero


def entero(dato: object) -> int:
    assert isinstance(dato, int), dato
    return dato


def cuerpo(respuesta: httpx.Response) -> dict[str, object]:
    return cast(dict[str, object], respuesta.json())


def lista(respuesta: httpx.Response) -> list[dict[str, object]]:
    return cast(list[dict[str, object]], respuesta.json())

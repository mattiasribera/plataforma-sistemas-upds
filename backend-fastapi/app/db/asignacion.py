"""DB session for the asignacion module, bound to the requesting user.

The ported Postgres functions (`horarios.fn_usuario_actual()` and everything
built on it: fn_rol_actual, fn_puede_editar, ...) read the transaction-local
setting `app.usuario_id`, the replacement for Supabase's `auth.uid()`.

`set_config(..., true)` is the function form of `SET LOCAL`: it dies with the
transaction. A commit in the middle of a request would therefore drop it, so
the setting is re-applied on every transaction the session begins (SQLAlchemy
`after_begin` event), not only once.
"""

from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends
from sqlalchemy import Connection, event, text
from sqlalchemy.orm import Session, SessionTransaction

from app.core.errors import forbidden
from app.core.security import CurrentUser
from app.core.ver_como import ver_como_de
from app.db.session import get_db
from app.services.asignacion_perfiles import map_role, perfil_id_de, sync_perfil

_SET_USUARIO = text(
    "select set_config('app.usuario_id', :usuario_id, true),"
    " set_config('app.rol_override', :rol_override, true)"
)
_INFO_KEY = "asignacion_usuario_id"
_INFO_ROL = "asignacion_rol_override"


def _apply(conn: Connection, usuario_id: int, rol_override: str | None) -> None:
    params = {"usuario_id": str(usuario_id), "rol_override": rol_override or ""}
    conn.execute(_SET_USUARIO, params)


def _on_begin(session: Session, _tx: SessionTransaction, conn: Connection) -> None:
    usuario_id = session.info.get(_INFO_KEY)
    if usuario_id is not None:
        _apply(conn, usuario_id, session.info.get(_INFO_ROL))


def bind_usuario_context(
    db: Session, usuario_id: int, rol_override: str | None = None
) -> None:
    """Make every transaction of `db` run as `usuario_id` (now and after commits).

    `rol_override` (a perfiles rol) is the QA "Ver como" role: the SQL resolver
    honours it only for an active developer (migration 0066).
    """
    already_bound = _INFO_KEY in db.info
    db.info[_INFO_KEY] = usuario_id
    db.info[_INFO_ROL] = rol_override
    if not already_bound:
        event.listen(db, "after_begin", _on_begin)
    if db.in_transaction():
        _apply(db.connection(), usuario_id, rol_override)


def get_asignacion_db(
    user: CurrentUser, db: Annotated[Session, Depends(get_db)]
) -> Iterator[Session]:
    simulado = ver_como_de(user)
    if simulado is None:
        # The perfil sync is committed before binding the context (see sync_perfil).
        # A perfil already in sync is not written, so there is nothing to commit:
        # bind_usuario_context then applies the context to the open read transaction.
        _, wrote = sync_perfil(db, user)
        if wrote:
            db.commit()
    elif perfil_id_de(db, user.id) is None:
        # QA mode is read-only: the perfil cannot be created now.
        raise forbidden("Modo QA: abre la app una vez sin el modo QA.")
    bind_usuario_context(db, user.id, map_role(simulado) if simulado else None)
    yield db


AsignacionDb = Annotated[Session, Depends(get_asignacion_db)]

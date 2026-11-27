"""Per-screen permissions: module levels per role with per-user overrides.

Levels are ordered sin_acceso < ver < editar. The effective level of a user in
a module is their override (`horarios.permisos_usuario`) when there is one,
otherwise the role default (`horarios.permisos_rol`, plus the `dashboard`
layer for Usuarios.CanViewDashboard), always capped by the module's
`nivel_maximo`. A developer (Usuarios.EsDeveloper, migration 0064) gets every
module at its `nivel_maximo` instead. The rule lives in SQL (`horarios.fn_nivel_de`, migration
0042) so the API and the `fn_puede_*` SQL predicates never disagree.

The role is taken from Usuarios.Role (mapped to perfiles.rol), so Soporte
routes work for users that never opened the asignacion app.
"""

from typing import Literal

from fastapi import Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.errors import forbidden
from app.core.security import CurrentUser
from app.core.ver_como import es_developer_real, ver_como_de
from app.db.session import DbSession
from app.models.usuario import Usuario
from app.services.asignacion.sql import FORBIDDEN_MESSAGE, error_detail
from app.services.asignacion_perfiles import map_role

Nivel = Literal["sin_acceso", "ver", "editar"]
NIVELES: tuple[Nivel, ...] = ("sin_acceso", "ver", "editar")

_MAPA = text(
    """
    select m.codigo, horarios.fn_nivel_de(:rol, :uid, m.codigo) as nivel
      from horarios.modulos m
     order by m.orden
    """
)
_BASE = text(
    """
    select m.codigo, horarios.fn_nivel_defecto(:rol, :uid, m.codigo) as nivel
      from horarios.modulos m
     order by m.orden
    """
)
_BASE_ROLES = text(
    """
    select r.rol, m.codigo, horarios.fn_nivel_defecto(r.rol, null, m.codigo) as nivel
      from unnest(cast(:roles as text[])) as r(rol)
      cross join horarios.modulos m
     order by m.orden
    """
)
_NIVEL = text("select horarios.fn_nivel_de(:rol, :uid, :modulo)")
_EXCEPCIONES = text(
    """
    select m.codigo
      from horarios.permisos_usuario pu
      join horarios.modulos m on m.codigo = pu.modulo
     where pu.usuario_id = :uid
       and horarios.fn_nivel_de(:rol, :uid, m.codigo) <> 'sin_acceso'
     order by m.orden
    """
)
_PUEDE_SESION = text("select horarios.fn_puede(:modulo, :nivel)")


def rango(nivel: str) -> int:
    """Position of a level in sin_acceso < ver < editar (unknown = sin_acceso)."""
    return NIVELES.index(nivel) if nivel in NIVELES else 0


def rol_de(user: Usuario) -> str | None:
    """perfiles.rol for the user; None when inactive (no access at all)."""
    return map_role(user.role) if user.activo else None


def _uid(user: Usuario) -> int | None:
    """The user id the resolver gets. Left out in QA "Ver como" mode, so only the
    simulated role counts: no developer flag, no per-user exceptions and no
    CanViewDashboard layer (same as horarios.fn_nivel_modulo, migration 0066)."""
    return None if ver_como_de(user) else user.id


def permisos_de(db: Session, user: Usuario) -> dict[str, Nivel]:
    """Effective level of `user` in every module, in menu order."""
    rows = db.execute(_MAPA, {"rol": rol_de(user), "uid": _uid(user)}).all()
    return {r.codigo: r.nivel for r in rows}


ROLES_VISTA: tuple[str, ...] = ("admin", "encargado", "tecnico", "auxiliar", "decano")


def permisos_roles_de(db: Session, user: Usuario) -> dict[str, dict[str, Nivel]]:
    """For a developer, the default levels of every role (no user, no exceptions,
    no dashboard layer): the frontend's UI-only "Ver como" builds its sidebar
    from them. Empty for everyone else."""
    if not es_developer_real(user) or rol_de(user) is None:
        return {}
    rows = db.execute(_BASE_ROLES, {"roles": list(ROLES_VISTA)}).all()
    roles: dict[str, dict[str, Nivel]] = {rol: {} for rol in ROLES_VISTA}
    for r in rows:
        roles[r.rol][r.codigo] = r.nivel
    return roles


def permisos_base_de(db: Session, user: Usuario) -> dict[str, Nivel]:
    """For a developer, the level their role alone gives in every module: no
    developer flag, no per-user exceptions and no CanViewDashboard layer (uid is
    left out on purpose), so the sidebar's plain view is exactly a plain
    colleague's. Empty for everyone else. In QA mode, the simulated role's."""
    if ver_como_de(user):
        return permisos_de(db, user)
    if not es_developer_real(user) or rol_de(user) is None:
        return {}
    rows = db.execute(_BASE, {"rol": rol_de(user), "uid": None}).all()
    return {r.codigo: r.nivel for r in rows}


def excepciones_de(db: Session, user: Usuario) -> list[str]:
    """Modules `user` reaches through a per-user exception (the sidebar shows them
    even outside the role focus), in menu order."""
    if rol_de(user) is None or ver_como_de(user):
        return []
    return list(db.execute(_EXCEPCIONES, {"rol": rol_de(user), "uid": user.id}).scalars())


def nivel_de(db: Session, user: Usuario, modulo: str) -> Nivel:
    params = {"rol": rol_de(user), "uid": _uid(user), "modulo": modulo}
    return db.execute(_NIVEL, params).scalar_one()


def puede(db: Session, user: Usuario, modulo: str, nivel: Nivel = "ver") -> bool:
    """Whether `user` has at least `nivel` in `modulo` (`sin_acceso` asks for ver)."""
    return rango(nivel_de(db, user, modulo)) >= max(rango(nivel), 1)


def denegar(request_path: str) -> HTTPException:
    """403 in the error shape of the area the route belongs to."""
    if request_path.startswith("/api/asignacion"):
        return HTTPException(403, error_detail(FORBIDDEN_MESSAGE, "42501"))
    return forbidden("Sin permiso para esta pantalla")


def exigir(
    db: Session, user: Usuario, modulo: str, nivel: Nivel, path: str = ""
) -> None:
    if not puede(db, user, modulo, nivel):
        raise denegar(path)


def puede_sesion(db: Session, modulo: str, nivel: Nivel) -> bool:
    """Whether the asignacion session user reaches `nivel` in `modulo`.

    `db` must be the AsignacionDb session, bound to the requesting user, so the
    check runs the same SQL as the fn_puede_* helpers.
    """
    return bool(db.execute(_PUEDE_SESION, {"modulo": modulo, "nivel": nivel}).scalar())


def require_nivel(db: Session, modulo: str, nivel: Nivel, *otros: str) -> None:
    """403 (asignacion error shape) unless the session user reaches `nivel`
    in `modulo` or in any of `otros` (an action offered by several screens).
    """
    if not any(puede_sesion(db, m, nivel) for m in (modulo, *otros)):
        raise HTTPException(403, error_detail(FORBIDDEN_MESSAGE, "42501"))


def require_modulo(modulo: str, nivel: Nivel = "ver"):
    """Route dependency: 403 unless the user has at least `nivel` in `modulo`.

    Usage: `@router.post(..., dependencies=[require_modulo("guias", "editar")])`.
    """

    def _dependencia(request: Request, user: CurrentUser, db: DbSession) -> None:
        exigir(db, user, modulo, nivel, request.url.path)

    return Depends(_dependencia)

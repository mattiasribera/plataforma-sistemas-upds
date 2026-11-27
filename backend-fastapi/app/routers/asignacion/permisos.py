"""Per-screen permission matrix (modules, role defaults, per-user overrides).

- GET  /permisos/modulos: modules with their cap plus the default level of
  every rol (incl. the `dashboard` layer of Usuarios.CanViewDashboard);
- GET  /permisos/usuarios/{usuario_id}: the user's default, overrides and
  effective level per module;
- PUT  /permisos/usuarios/{usuario_id}: set or clear overrides
  (`{"permisos": {"modulo": "ver" | "editar" | "sin_acceso" | null}}`, null =
  back to the role default). Each change is written to the Soporte audit trail
  (AuditoriaCambios, entidad `permisos`).

Reading needs `usuarios` ver. Writing needs `usuarios` editar AND the Jefe
role (or an active developer, `actua_como_jefe`): module levels are themselves granted here, so a per-user `usuarios`
override must never let anyone else hand out access. A user cannot change
their own `usuarios` level, so an admin cannot lock themselves out of this
screen.
"""

from datetime import datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.security import CurrentUser, actua_como_jefe
from app.db.session import DbSession
from app.models.usuario import Usuario
from app.services import auditoria
from app.services.asignacion.sql import FORBIDDEN_MESSAGE, error_detail
from app.services.demo import exigir_no_demo
from app.services.permisos import Nivel, permisos_de, rango, require_modulo, rol_de

router = APIRouter(prefix="/permisos", tags=["asignacion-permisos"])


class ModuloOut(BaseModel):
    codigo: str
    etiqueta: str
    nivel_maximo: Nivel


class MatrizOut(BaseModel):
    modulos: list[ModuloOut]
    # rol (perfiles.rol, plus `dashboard`) -> modulo -> nivel
    roles: dict[str, dict[str, Nivel]]


class ExcepcionOut(BaseModel):
    nivel: Nivel
    updated_by: int | None
    updated_at: datetime


class PermisosUsuarioOut(BaseModel):
    usuario_id: int
    role: str
    rol: str | None
    defecto: dict[str, Nivel]
    excepciones: dict[str, ExcepcionOut]
    efectivo: dict[str, Nivel]
    # Developer (migration 0064): `efectivo` is full whatever the exceptions say.
    es_developer: bool = False


class PermisosUsuarioIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    permisos: dict[str, Nivel | None]


_MODULOS = text(
    "select codigo, etiqueta, nivel_maximo from horarios.modulos order by orden"
)
_ROLES = text("select rol, modulo, nivel from horarios.permisos_rol")
_DEFECTO = text(
    """
    select m.codigo, horarios.fn_nivel_defecto(:rol, :uid, m.codigo) as nivel
      from horarios.modulos m
     order by m.orden
    """
)
_EXCEPCIONES = text(
    """
    select modulo, nivel, updated_by, updated_at
      from horarios.permisos_usuario
     where usuario_id = :uid
    """
)
_UPSERT = text(
    """
    insert into horarios.permisos_usuario (usuario_id, modulo, nivel, updated_by)
    values (:uid, :modulo, :nivel, :por)
    on conflict (usuario_id, modulo) do update
       set nivel = excluded.nivel, updated_by = excluded.updated_by,
           updated_at = now()
    """
)
_BORRAR = text(
    "delete from horarios.permisos_usuario where usuario_id = :uid and modulo = :modulo"
)


def _invalido(message: str) -> HTTPException:
    return HTTPException(422, error_detail(message, None))


def _usuario(db: Session, usuario_id: int) -> Usuario:
    target = db.get(Usuario, usuario_id)
    if target is None:
        raise HTTPException(404, error_detail("Usuario no encontrado.", None))
    return target


def _permisos_usuario(db: Session, target: Usuario) -> PermisosUsuarioOut:
    params = {"rol": rol_de(target), "uid": target.id}
    defecto = {r.codigo: r.nivel for r in db.execute(_DEFECTO, params)}
    excepciones = {
        r.modulo: ExcepcionOut(
            nivel=r.nivel, updated_by=r.updated_by, updated_at=r.updated_at
        )
        for r in db.execute(_EXCEPCIONES, {"uid": target.id})
    }
    return PermisosUsuarioOut(
        usuario_id=target.id,
        role=target.role,
        rol=rol_de(target),
        defecto=defecto,
        excepciones=excepciones,
        efectivo=permisos_de(db, target),
        es_developer=target.es_developer,
    )


@router.get(
    "/modulos",
    response_model=MatrizOut,
    dependencies=[require_modulo("usuarios", "ver")],
)
def matriz(db: DbSession) -> MatrizOut:
    roles: dict[str, dict[str, Nivel]] = {}
    for r in db.execute(_ROLES):
        roles.setdefault(r.rol, {})[r.modulo] = r.nivel
    modulos = [ModuloOut(**dict(r)) for r in db.execute(_MODULOS).mappings()]
    return MatrizOut(modulos=modulos, roles=roles)


@router.get(
    "/usuarios/{usuario_id}",
    response_model=PermisosUsuarioOut,
    dependencies=[require_modulo("usuarios", "ver")],
)
def permisos_usuario(usuario_id: int, db: DbSession) -> PermisosUsuarioOut:
    return _permisos_usuario(db, _usuario(db, usuario_id))


@router.put(
    "/usuarios/{usuario_id}",
    response_model=PermisosUsuarioOut,
    dependencies=[require_modulo("usuarios", "editar")],
)
def guardar_permisos(
    usuario_id: int, dto: PermisosUsuarioIn, user: CurrentUser, db: DbSession
) -> PermisosUsuarioOut:
    if not actua_como_jefe(user):
        raise HTTPException(403, error_detail(FORBIDDEN_MESSAGE, "42501"))
    target = _usuario(db, usuario_id)
    exigir_no_demo(target.email, lambda m: HTTPException(403, error_detail(m, "42501")))
    maximos = {r.codigo: r.nivel_maximo for r in db.execute(_MODULOS)}
    for modulo, nivel in dto.permisos.items():
        if modulo not in maximos:
            raise _invalido(f"Módulo desconocido: {modulo}.")
        if nivel is not None and rango(nivel) > rango(maximos[modulo]):
            raise _invalido(f"{modulo} admite como máximo '{maximos[modulo]}'.")
        if target.id == user.id and modulo == "usuarios":
            raise _invalido("No puede cambiar su propio acceso a Usuarios.")
        # A developer may do anything except lower a Jefe's usuarios level: overrides
        # never reach a developer (0064), so the Jefe could not undo it. Only a real
        # Jefe may lower another Jefe's access.
        if (
            modulo == "usuarios"
            and nivel is not None
            and rango(nivel) < rango("editar")
            and target.role == "Jefe"
            and user.role != "Jefe"
        ):
            raise HTTPException(
                403,
                error_detail(
                    "Solo un Jefe puede quitarle a otro Jefe el acceso a Usuarios.",
                    "42501",
                ),
            )

    antes = {r.modulo: r.nivel for r in db.execute(_EXCEPCIONES, {"uid": target.id})}
    cambios: list[str] = []
    for modulo, nivel in dto.permisos.items():
        if antes.get(modulo) == nivel:
            continue
        if nivel is None:
            db.execute(_BORRAR, {"uid": target.id, "modulo": modulo})
        else:
            db.execute(
                _UPSERT,
                {"uid": target.id, "modulo": modulo, "nivel": nivel, "por": user.id},
            )
        cambios.append(
            f"{modulo}: {antes.get(modulo) or 'por rol'} -> {nivel or 'por rol'}"
        )
    if cambios:
        detalle = f"{target.email}: " + "; ".join(cambios)
        auditoria.registrar(db, user, "editar", "permisos", target.id, detalle)
    db.commit()
    return _permisos_usuario(db, target)

"""Link Soporte users (`Usuarios`) to asignacion perfiles (`horarios.perfiles`).

`Usuarios` is the single source of truth: every authenticated asignacion request
re-syncs the perfil's rol, activo, nombre and correo from it. The sync reads the
linked perfil first and writes only when it is missing or differs.
"""

from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.ver_como import role_real
from app.models.usuario import Usuario

# Usuarios.Role -> perfiles.rol, one rol per Soporte role (Tecnico got its own
# `tecnico` rol in migration 0023). Unknown roles get the least privileged rol.
ROLE_MAP: dict[str, str] = {
    "Jefe": "admin",
    "Encargado": "encargado",
    "Auxiliar": "auxiliar",
    "Decano": "decano",
    "Invitado": "invitado",
    "Tecnico": "tecnico",
}
DEFAULT_ROL = "invitado"
# perfiles.rol -> Usuarios.Role (exact inverse of ROLE_MAP), used when the
# asignacion screen changes a rol.
ROL_TO_ROLE: dict[str, str] = {rol: role for role, rol in ROLE_MAP.items()}
# perfiles_textos_check: nombre_completo is 1..120 chars after trim.
NOMBRE_MAX = 120


def map_role(role: str) -> str:
    return ROLE_MAP.get(role, DEFAULT_ROL)


_LINK_BY_CORREO = text(
    """
    update horarios.perfiles
       set usuario_id = :usuario_id
     where usuario_id is null
       and lower(correo) = lower(:correo)
       and not exists (
             select 1 from horarios.perfiles where usuario_id = :usuario_id
           )
    """
)

# Only touches the row when something changed, so a read-only request does not
# bump actualizado_en on every call.
_UPSERT = text(
    """
    insert into horarios.perfiles (usuario_id, nombre_completo, correo, rol, activo)
    values (:usuario_id, :nombre, :correo, :rol, :activo)
    on conflict (usuario_id) do update
       set nombre_completo = excluded.nombre_completo,
           correo = excluded.correo,
           rol = excluded.rol,
           activo = excluded.activo
     where (perfiles.nombre_completo, perfiles.correo, perfiles.rol, perfiles.activo)
           is distinct from
           (excluded.nombre_completo, excluded.correo, excluded.rol, excluded.activo)
    returning id
    """
)

_SELECT_ID = text("select id from horarios.perfiles where usuario_id = :usuario_id")

_SELECT_SYNCED = text(
    """
    select id, nombre_completo, correo, rol, activo
      from horarios.perfiles
     where usuario_id = :usuario_id
    """
)


def perfil_id_de(db: Session, usuario_id: int) -> UUID | None:
    """The perfil linked to `usuario_id`, read only (no sync)."""
    return db.execute(_SELECT_ID, {"usuario_id": usuario_id}).scalar()


def _sync_params(usuario: Usuario) -> dict[str, object]:
    nombre = (usuario.display_name or "").strip()[:NOMBRE_MAX] or usuario.email
    return {
        "usuario_id": usuario.id,
        "nombre": nombre,
        "correo": usuario.email,
        # Never the QA "Ver como" role: only the stored one is ever written.
        "rol": map_role(role_real(usuario)),
        "activo": bool(usuario.activo),
    }


def sync_perfil(db: Session, usuario: Usuario) -> tuple[UUID, bool]:
    """Create or re-sync the perfil of `usuario`; return `(perfil_id, wrote)`.

    One SELECT of the linked perfil decides: when it exists and already matches
    Usuarios, nothing is written (`wrote` is False, the caller needs no commit).
    Otherwise the link-by-correo + upsert below run as before.

    Must run BEFORE the request's `app.usuario_id` context is set: the perfiles
    trigger `fn_trg_proteger_admin` forbids an admin from demoting themself, and
    that guard keys on `fn_usuario_actual()`. Without the context the sync is not
    "self", so a role change made in Usuarios always wins. The caller commits.
    """
    params = _sync_params(usuario)
    actual = db.execute(_SELECT_SYNCED, params).one_or_none()
    if actual is not None and (
        actual.nombre_completo,
        actual.correo,
        actual.rol,
        actual.activo,
    ) == (params["nombre"], params["correo"], params["rol"], params["activo"]):
        return actual.id, False
    # A perfil imported without a link (same correo) is adopted, not duplicated.
    db.execute(_LINK_BY_CORREO, params)
    perfil_id = db.execute(_UPSERT, params).scalar()
    if perfil_id is None:
        perfil_id = db.execute(_SELECT_ID, params).scalar_one()
    return perfil_id, True


def ensure_perfil(db: Session, usuario: Usuario) -> UUID:
    """Create or re-sync the perfil of `usuario` and return its id (see sync_perfil)."""
    return sync_perfil(db, usuario)[0]

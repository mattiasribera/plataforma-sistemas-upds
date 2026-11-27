"""User management of the asignacion app (old Supabase `perfiles` screen).

Soporte `Usuarios` is the single identity source, so create, rol, activo,
nombre and password are written there through the same functions as
`/api/usuarios`; the perfil is then re-synced with `ensure_perfil`. Only the
asignacion-only fields (turno_habitual, sabado_rotativo) are written to
`horarios.perfiles` directly.

Why a thin endpoint instead of calling `/api/usuarios` from Angular: the screen
needs perfil ids and asignacion fields next to the identity (and the correo,
which `/api/usuarios` does not return), and the rol <-> Role translation
belongs on the server, in one place with ROLE_MAP.

Every write is audited through `services/auditoria_usuarios.py` (entidad
`usuario`, one row per request, never the password).

Permission: per actor, from `services/politica_usuarios.py`. The Jefe (module
`usuarios` editar) keeps full management, like the old `fn_es_admin` screen;
an Encargado (module `equipo` editar) manages encargados, auxiliares and
invitados within the rules table; an Auxiliar gets the team list read-only.
The list is filtered by those rules and every write checks them again, so the
screen is only a convenience. This replaces the Encargado's former
`/equipo/cuentas` endpoints.
"""

import logging
from typing import Any, get_args
from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.core.security import CurrentUser
from app.db.asignacion import AsignacionDb
from app.models.usuario import Usuario
from app.routers.usuarios import (
    aplicar_activo,
    aplicar_nombre,
    aplicar_password,
    aplicar_rol,
    buscar_usuario,
    crear,
)
from app.schemas.asignacion_usuarios import (
    AlcanceOut,
    PasswordIn,
    RolNuevo,
    UsuarioAsignacionCreateIn,
    UsuarioAsignacionOut,
    UsuarioAsignacionUpdateIn,
)
from app.schemas.usuario import UsuarioCreateIn
from app.services import auditoria_usuarios
from app.services import politica_usuarios as politica
from app.services.asignacion.sql import (
    FORBIDDEN_MESSAGE,
    error_detail,
    not_found,
    writing,
)
from app.services.asignacion_perfiles import ROL_TO_ROLE, ensure_perfil, map_role
from app.services.demo import exigir_no_demo
from app.services.google_auth import desvincular
from app.services.permisos import nivel_de

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/usuarios")

_SELECT = """
    select p.id, p.usuario_id, p.nombre_completo, p.correo, p.rol, u."Role" as role,
           p.activo, p.turno_habitual, p.sabado_rotativo, u."GoogleEmail" as google_email,
           u."Especialidad" as especialidad, false as sin_cuenta,
           horarios.fn_nivel_de(
             case when p.rol = 'invitado' then 'auxiliar' else p.rol end,
             p.usuario_id, 'usuarios') as nivel_usuarios_objetivo,
           horarios.fn_nivel_de(
             case when p.rol = 'invitado' then 'auxiliar' else p.rol end,
             p.usuario_id, 'equipo') as nivel_equipo_objetivo
      from horarios.perfiles p
      join "Usuarios" u on u."Id" = p.usuario_id
"""
# Imported team perfiles whose person has no account yet (they get one on the
# first Google sign-in): listed read-only so the team list is complete.
_SIN_CUENTA = """
    select p.id, null::integer, p.nombre_completo, p.correo, p.rol, null,
           p.activo, p.turno_habitual, p.sabado_rotativo, null, null, true, null, null
      from horarios.perfiles p
     where p.usuario_id is null and p.activo and p.rol in ('auxiliar', 'encargado')
"""
_LIST = text(_SELECT + " union all " + _SIN_CUENTA + " order by nombre_completo, id")
_ONE = text(_SELECT + " where p.id = :id")
_USUARIO_DE_PERFIL = text(
    "select usuario_id from horarios.perfiles where id = :id and usuario_id is not null"
)
# Levels of an account ranked by its potential role (politica.rol_potencial),
# active or not: the scope it has, or gets back when promoted or re-activated.
_NIVELES_OBJETIVO = text(
    """
    select horarios.fn_nivel_de(:rol, :uid, 'usuarios') as usuarios,
           horarios.fn_nivel_de(:rol, :uid, 'equipo') as equipo
    """
)
# What the read-only team list never receives (politica.ve_contacto).
_SIN_CONTACTO = {"correo": None, "google_email": None, "especialidad": None}
_PERFIL_CAMPOS = ("turno_habitual", "sabado_rotativo")
_ETIQUETAS_PERFIL = {
    "turno_habitual": "turno habitual",
    "sabado_rotativo": "sábado rotativo",
}


def _sync_all(db: Session) -> None:
    """Give every Soporte user an up-to-date perfil, so new users show up here.

    One savepoint per user: a single bad row (e.g. a correo already taken by
    another perfil) is logged and skipped instead of hiding the whole list.
    """
    for usuario in db.scalars(select(Usuario)).all():
        try:
            with db.begin_nested():
                ensure_perfil(db, usuario)
        except DBAPIError:
            logger.warning("perfil sync skipped for usuario %s", usuario.id)


def _prohibido(message: str = FORBIDDEN_MESSAGE) -> HTTPException:
    return HTTPException(403, error_detail(message, "42501"))


def _alcance(db: Session, user: Usuario) -> politica.Alcance:
    return politica.alcance_de(
        user.role, nivel_de(db, user, "usuarios"), nivel_de(db, user, "equipo")
    )


def _alcance_que_lista(db: Session, user: Usuario) -> politica.Alcance:
    alcance = _alcance(db, user)
    if not politica.puede_listar(alcance):
        raise _prohibido()
    return alcance


def _protegido(
    alcance: politica.Alcance,
    actor: Usuario,
    target_role: str,
    nivel_usuarios: str,
    nivel_equipo: str,
) -> bool:
    potencial = politica.rol_potencial(target_role)
    objetivo = politica.alcance_de(potencial, nivel_usuarios, nivel_equipo)
    return politica.protegido(alcance, actor.role, objetivo, potencial)


def _con_acciones(
    row: dict[str, Any], alcance: politica.Alcance, actor: Usuario
) -> dict[str, Any]:
    """The row plus what `actor` may do with it (sin_cuenta: nothing)."""
    if row["sin_cuenta"]:
        row["role"] = ROL_TO_ROLE[row["rol"]]
        return row
    role = row["role"]
    propio = row["usuario_id"] == actor.id
    if _protegido(
        alcance,
        actor,
        role,
        row["nivel_usuarios_objetivo"],
        row["nivel_equipo_objetivo"],
    ):
        return row
    row["editable"] = politica.puede_editar(alcance, role, propio)
    row["puede_desactivar"] = not propio and politica.puede_cambiar_activo(
        alcance, role, False, propio
    )
    row["roles_permitidos"] = [
        map_role(r)
        for r in politica.roles_destino(alcance, role, propio, row["activo"])
        if not politica.da_jefe_sin_serlo(actor.role, r)
    ]
    row["puede_cambiar_password"] = row["editable"]
    if politica.jefe_protegido(actor.role, role):
        row["puede_desactivar"] = False
        row["roles_permitidos"] = []
        row["puede_cambiar_password"] = False
    return row


def _perfil_row(
    db: Session, perfil_id: UUID, user: Usuario | None = None
) -> dict[str, Any]:
    row = db.execute(_ONE, {"id": perfil_id}).mappings().one_or_none()
    if row is None:
        raise not_found()
    if user is None:
        return dict(row)
    return _con_acciones(dict(row), _alcance(db, user), user)


def _usuario_de(db: Session, perfil_id: UUID) -> Usuario:
    usuario_id = db.execute(_USUARIO_DE_PERFIL, {"id": perfil_id}).scalar()
    if usuario_id is None:
        raise not_found()
    return buscar_usuario(db, usuario_id)


def _objetivo(
    db: Session, alcance: politica.Alcance, user: Usuario, perfil_id: UUID
) -> Usuario:
    """The account behind `perfil_id`, if the actor may write to it at all.

    Checked before anything is read or written: an account the actor cannot see
    (or an unknown id) is 404 either way, so ids cannot be probed; a visible
    account the actor can neither edit nor reject, or one that ranks above a
    non-ADMIN actor (politica.protegido), is 403.
    """
    try:
        target = _usuario_de(db, perfil_id)
    except HTTPException as exc:
        raise not_found() from exc
    if not politica.puede_listar(alcance) or not politica.ve_rol(alcance, target.role):
        raise not_found()
    propio = target.id == user.id
    niveles = db.execute(
        _NIVELES_OBJETIVO,
        {"rol": map_role(politica.rol_potencial(target.role)), "uid": target.id},
    ).one()
    if _protegido(alcance, user, target.role, niveles.usuarios, niveles.equipo):
        raise _prohibido("No puedes cambiar una cuenta con más permisos que la tuya.")
    if not (
        politica.puede_editar(alcance, target.role, propio)
        or politica.puede_cambiar_activo(alcance, target.role, False, propio)
    ):
        raise _prohibido()
    return target


@router.get("", response_model=list[UsuarioAsignacionOut])
def listar(db: AsignacionDb, user: CurrentUser) -> list[dict[str, Any]]:
    alcance = _alcance_que_lista(db, user)
    with writing(db):
        _sync_all(db)
    filas = (
        _con_acciones(dict(r), alcance, user)
        for r in db.execute(_LIST).mappings().all()
    )
    visibles = [f for f in filas if politica.ve_rol(alcance, f["role"])]
    if not politica.ve_contacto(alcance):
        for fila in visibles:
            fila.update(_SIN_CONTACTO)
    return visibles


@router.get("/alcance", response_model=AlcanceOut)
def alcance(db: AsignacionDb, user: CurrentUser) -> AlcanceOut:
    """What the actor may do on the screen (403 when they cannot even list)."""
    actual = _alcance_que_lista(db, user)
    return AlcanceOut(
        alcance=actual.value,
        roles_creables=[
            r
            for r in get_args(RolNuevo)
            if politica.puede_crear(actual, ROL_TO_ROLE[r])
            and not politica.da_jefe_sin_serlo(user.role, ROL_TO_ROLE[r])
        ],
        puede_desvincular_google=politica.puede_desvincular_google(actual),
    )


@router.post("", response_model=UsuarioAsignacionOut, status_code=201)
def crear_usuario(
    dto: UsuarioAsignacionCreateIn, db: AsignacionDb, user: CurrentUser
) -> dict[str, Any]:
    if not politica.puede_crear(_alcance(db, user), ROL_TO_ROLE[dto.rol]):
        raise _prohibido("Solo puedes crear cuentas de auxiliar.")
    if politica.da_jefe_sin_serlo(user.role, ROL_TO_ROLE[dto.rol]):
        raise _prohibido(politica.SOLO_JEFE_DA_JEFE)
    with writing(db):
        nuevo = crear(
            db,
            UsuarioCreateIn(
                email=dto.correo,
                display_name=dto.nombre_completo,
                role=ROL_TO_ROLE[dto.rol],
                password=dto.password,
                activo=True,
            ),
        )
        perfil_id = ensure_perfil(db, nuevo)
        auditoria_usuarios.registrar_alta(db, user, nuevo)
    return _perfil_row(db, perfil_id, user)


def _exigir_cambios(
    alcance: politica.Alcance,
    user: Usuario,
    target: Usuario,
    dto: UsuarioAsignacionUpdateIn,
) -> None:
    """403 unless the actor may make every change `dto` asks for on `target`.

    Edits after an allowed role change are judged on the resulting role, so an
    Encargado can promote an invitado and set its turno in one request.
    """
    propio = target.id == user.id
    role = target.role
    if politica.jefe_protegido(user.role, role) and (
        (dto.rol is not None and ROL_TO_ROLE[dto.rol] != role)
        or (dto.activo is False and target.activo)
    ):
        raise _prohibido(politica.SOLO_JEFE_DEGRADA)
    if dto.rol is not None and ROL_TO_ROLE[dto.rol] != role:
        if politica.da_jefe_sin_serlo(user.role, ROL_TO_ROLE[dto.rol]):
            raise _prohibido(politica.SOLO_JEFE_DA_JEFE)
        if not politica.puede_cambiar_rol(
            alcance, role, ROL_TO_ROLE[dto.rol], propio, target.activo
        ):
            raise _prohibido("No puedes asignar ese rol.")
        role = ROL_TO_ROLE[dto.rol]
    cambia_activo = dto.activo is not None and dto.activo != target.activo
    if cambia_activo and not politica.puede_cambiar_activo(
        alcance, role, bool(dto.activo), propio
    ):
        raise _prohibido()
    datos = dto.model_fields_set - {"rol", "activo"}
    if datos and not politica.puede_editar(alcance, role, propio):
        raise _prohibido()


@router.patch("/{perfil_id}", response_model=UsuarioAsignacionOut)
def actualizar(
    perfil_id: UUID,
    dto: UsuarioAsignacionUpdateIn,
    db: AsignacionDb,
    user: CurrentUser,
) -> dict[str, Any]:
    alcance = _alcance(db, user)
    target = _objetivo(db, alcance, user, perfil_id)
    exigir_no_demo(target.email, _prohibido)
    cambios = dto.model_fields_set
    _exigir_cambios(alcance, user, target, dto)
    antes = auditoria_usuarios.foto(target)
    perfil_antes = _perfil_row(db, perfil_id)
    with writing(db):
        # Only a real change is written: aplicar_rol refuses any self rol
        # change, so an admin saving their own row with the same rol must pass.
        if dto.rol is not None and ROL_TO_ROLE[dto.rol] != target.role:
            aplicar_rol(user.id, target, ROL_TO_ROLE[dto.rol])
        if dto.activo is not None and dto.activo != target.activo:
            aplicar_activo(user.id, target, dto.activo)
        if dto.nombre_completo is not None:
            aplicar_nombre(target, dto.nombre_completo)
        db.flush()
        ensure_perfil(db, target)
        valores = {c: getattr(dto, c) for c in _PERFIL_CAMPOS if c in cambios}
        if valores:
            asignaciones = ", ".join(f"{c} = :{c}" for c in valores)
            db.execute(
                text(f"update horarios.perfiles set {asignaciones} where id = :id"),
                {**valores, "id": perfil_id},
            )
        extra = auditoria_usuarios.describir(
            {c: perfil_antes[c] for c in valores},
            valores,
            _ETIQUETAS_PERFIL,
        )
        _ = auditoria_usuarios.registrar_cambios(db, user, target, antes, extra)
    return _perfil_row(db, perfil_id, user)


@router.post("/{perfil_id}/password", status_code=204)
def cambiar_password(
    perfil_id: UUID, dto: PasswordIn, db: AsignacionDb, user: CurrentUser
) -> None:
    alcance = _alcance(db, user)
    target = _objetivo(db, alcance, user, perfil_id)
    exigir_no_demo(target.email, _prohibido)
    if not politica.puede_editar(alcance, target.role, target.id == user.id):
        raise _prohibido()
    if politica.jefe_protegido(user.role, target.role):
        raise _prohibido(politica.SOLO_JEFE_DEGRADA)
    with writing(db):
        aplicar_password(target, dto.password)
        auditoria_usuarios.registrar_password(db, user, target)


@router.delete("/{perfil_id}/google", response_model=UsuarioAsignacionOut)
def desvincular_google(
    perfil_id: UUID, db: AsignacionDb, user: CurrentUser
) -> dict[str, Any]:
    """Unlink the user's Google account (admin only, audited; sessions stay valid)."""
    alcance = _alcance(db, user)
    target = _objetivo(db, alcance, user, perfil_id)
    exigir_no_demo(target.email, _prohibido)
    if not politica.puede_desvincular_google(alcance):
        raise _prohibido()
    with writing(db):
        desvincular(db, user, target)
    return _perfil_row(db, perfil_id, user)

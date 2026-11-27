"""Who may see and change which accounts on the users screen.

One rule set for every actor of `/api/asignacion/usuarios`. `alcance_de` turns
the actor's Soporte role and module levels into a scope, checked in this order:

- `usuarios` editar (the Jefe, or a per-user override) -> ADMIN: everyone and
  every change, as before (the self-protection of `routers/usuarios.py` still
  refuses a self role change or self deactivation);
- `equipo` editar (the Encargado's default, or a per-user override) ->
  ENCARGADO: sees encargados, auxiliares and invitados; creates auxiliares;
  moves Invitado -> Auxiliar and Auxiliar <-> Encargado; rejects an invitado
  (deactivates it); edits name, activo, password and turno of encargados and
  auxiliares; never their own account and never any other role;
- `usuarios` ver (a per-user override) -> LECTOR: everyone, read-only;
- role Encargado or Auxiliar -> EQUIPO: encargados and auxiliares, read-only,
  name, role and turno only (`ve_contacto`);
- anyone else (Tecnico, Decano, Invitado) -> NINGUNO: no access.

On top of the per-role rules, a non-ADMIN actor never changes an account that
ranks above them (`protegido`), so a password reset cannot be used to log in as
someone with more power. Rank, low to high:

    NINGUNO < EQUIPO < ENCARGADO by role (role Encargado)
            < ENCARGADO by override (`equipo` editar on another role) < LECTOR < ADMIN

The target is ranked by its potential scope: an Invitado is judged as the
Auxiliar it may become (`rol_potencial`), because per-user overrides are ignored
only while the rol is invitado and a promotion would switch them on. Inactive
accounts are ranked like active ones (re-activating would restore their power).

A rejected invitado stays rejected: only ADMIN promotes an inactive Invitado or
re-activates one.

Roles are Soporte roles (`Usuarios.Role`). Pure functions, no database, so
every cell of the rules table is unit tested (tests/test_politica_usuarios.py).
"""

from enum import StrEnum

JEFE = "Jefe"
ENCARGADO = "Encargado"
AUXILIAR = "Auxiliar"
INVITADO = "Invitado"
# Every Soporte role (Decano and Invitado exist for the asignacion module).
ROLES = ("Tecnico", JEFE, AUXILIAR, ENCARGADO, "Decano", INVITADO)

_EQUIPO = frozenset({ENCARGADO, AUXILIAR})
_VISIBLES_ENCARGADO = _EQUIPO | {INVITADO}
_TRANSICIONES_ENCARGADO = frozenset(
    {(INVITADO, AUXILIAR), (AUXILIAR, ENCARGADO), (ENCARGADO, AUXILIAR)}
)


class Alcance(StrEnum):
    ADMIN = "admin"
    ENCARGADO = "encargado"
    LECTOR = "lector"
    EQUIPO = "equipo"
    NINGUNO = "ninguno"


def alcance_de(role: str, nivel_usuarios: str, nivel_equipo: str) -> Alcance:
    if nivel_usuarios == "editar":
        return Alcance.ADMIN
    if nivel_equipo == "editar":
        return Alcance.ENCARGADO
    if nivel_usuarios == "ver":
        return Alcance.LECTOR
    if role in _EQUIPO:
        return Alcance.EQUIPO
    return Alcance.NINGUNO


def puede_listar(alcance: Alcance) -> bool:
    return alcance is not Alcance.NINGUNO


def ve_rol(alcance: Alcance, role: str) -> bool:
    if alcance in (Alcance.ADMIN, Alcance.LECTOR):
        return True
    if alcance is Alcance.ENCARGADO:
        return role in _VISIBLES_ENCARGADO
    if alcance is Alcance.EQUIPO:
        return role in _EQUIPO
    return False


def ve_contacto(alcance: Alcance) -> bool:
    """Whether rows carry correo, Google email and especialidad.

    The read-only team list (EQUIPO, the auxiliares) shows name, role and turno only
    (product decision 2026-10-26).
    """
    return alcance not in (Alcance.EQUIPO, Alcance.NINGUNO)


def puede_crear(alcance: Alcance, role: str) -> bool:
    if alcance is Alcance.ADMIN:
        return True
    return alcance is Alcance.ENCARGADO and role == AUXILIAR


def puede_cambiar_rol(
    alcance: Alcance, desde: str, hacia: str, propio: bool, activo: bool = True
) -> bool:
    if alcance is Alcance.ADMIN:
        return True
    if desde == INVITADO and not activo:
        # A rejected invitado: undoing the rejection is the Jefe's call.
        return False
    return (
        alcance is Alcance.ENCARGADO
        and not propio
        and (desde, hacia) in _TRANSICIONES_ENCARGADO
    )


def roles_destino(
    alcance: Alcance, desde: str, propio: bool, activo: bool = True
) -> tuple[str, ...]:
    """Roles the actor may give an account that has `desde` (self: none)."""
    if propio:
        return ()
    return tuple(
        r
        for r in ROLES
        if r != desde and puede_cambiar_rol(alcance, desde, r, propio, activo)
    )


def puede_editar(alcance: Alcance, role: str, propio: bool) -> bool:
    """Name, password, activo (both ways) and turno fields of an account."""
    if alcance is Alcance.ADMIN:
        return True
    return alcance is Alcance.ENCARGADO and not propio and role in _EQUIPO


def puede_cambiar_activo(
    alcance: Alcance, role: str, activo: bool, propio: bool
) -> bool:
    if puede_editar(alcance, role, propio):
        return True
    # Rejecting an invitado = deactivating it; re-enabling is the Jefe's call.
    return (
        alcance is Alcance.ENCARGADO and not propio and role == INVITADO and not activo
    )


def puede_desvincular_google(alcance: Alcance) -> bool:
    return alcance is Alcance.ADMIN


SOLO_JEFE_DEGRADA = "Solo un Jefe puede degradar, desactivar o cambiar la contraseña de otro Jefe."


def jefe_protegido(actor_role: str, objetivo_role: str) -> bool:
    """Whether the target's Jefe role, activo and password are out of the actor's reach.

    Taking a Jefe's role away, deactivating them or resetting their password (which
    hands over the account) is a Jefe's call: an ADMIN scope
    held any other way (a developer, a `usuarios` editar override) leaves it alone,
    because a Jefe could not undo it on a developer (migration 0064).
    """
    return objetivo_role == JEFE and actor_role != JEFE


SOLO_JEFE_DA_JEFE = "Solo un Jefe puede dar el rol Jefe."


def da_jefe_sin_serlo(actor_role: str, hacia: str) -> bool:
    """Whether the actor would give the Jefe role (new account or promotion)
    without being a Jefe: otherwise an ADMIN scope held another way (a developer,
    a `usuarios` editar override) could make a Jefe of its own and use it on
    any Jefe (`jefe_protegido`)."""
    return hacia == JEFE and actor_role != JEFE


def rol_potencial(role: str) -> str:
    """Role an account is ranked with: an Invitado as the Auxiliar it may become."""
    return AUXILIAR if role == INVITADO else role


_RANGO = {
    Alcance.NINGUNO: 0,
    Alcance.EQUIPO: 1,
    Alcance.ENCARGADO: 2,  # by role; +1 by override, see rango()
    Alcance.LECTOR: 4,
    Alcance.ADMIN: 5,
}


def rango(alcance: Alcance, role: str) -> int:
    """Rank of a scope held by an account with `role` (see the module docstring)."""
    if alcance is Alcance.ENCARGADO and role != ENCARGADO:
        return 3
    return _RANGO[alcance]


def protegido(
    actor: Alcance, actor_role: str, objetivo: Alcance, objetivo_role: str
) -> bool:
    """Whether a non-ADMIN actor must leave the target alone (it ranks higher).

    `objetivo` and `objetivo_role` are the target's potential scope and role
    (`rol_potencial`).
    """
    if actor is Alcance.ADMIN:
        return False
    return rango(objetivo, objetivo_role) > rango(actor, actor_role)

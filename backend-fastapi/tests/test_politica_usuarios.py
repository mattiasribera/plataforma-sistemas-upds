"""Per-actor rules of the users screen (`services/politica_usuarios.py`).

Pure unit tests (no database): one block per cell of the rules table
(odd/tasks/usuarios-unificados.md). The API tests in
`test_asignacion_usuarios.py` and `test_equipo_cuentas.py` check that every
endpoint applies these same rules.
"""

import pytest

from app.services.politica_usuarios import (
    ROLES,
    Alcance,
    alcance_de,
    protegido,
    puede_cambiar_activo,
    puede_cambiar_rol,
    puede_crear,
    puede_desvincular_google,
    puede_editar,
    puede_listar,
    rango,
    rol_potencial,
    roles_destino,
    ve_contacto,
    ve_rol,
)

A, E, AUX, NO = Alcance.ADMIN, Alcance.ENCARGADO, Alcance.EQUIPO, Alcance.NINGUNO
EQUIPO_ROLES = ("Encargado", "Auxiliar")
FUERA_DEL_EQUIPO = ("Jefe", "Tecnico", "Decano")

# --- alcance_de: role + module levels -> scope --------------------------------


@pytest.mark.parametrize(
    ("role", "usuarios", "equipo", "esperado"),
    [
        # Role defaults (migration 0042).
        ("Jefe", "editar", "editar", A),
        ("Encargado", "sin_acceso", "editar", E),
        ("Auxiliar", "sin_acceso", "sin_acceso", AUX),
        ("Tecnico", "sin_acceso", "sin_acceso", NO),
        ("Decano", "sin_acceso", "sin_acceso", NO),
        ("Invitado", "sin_acceso", "sin_acceso", NO),
        # Per-user overrides.
        ("Tecnico", "editar", "sin_acceso", A),
        ("Auxiliar", "sin_acceso", "editar", E),
        ("Decano", "ver", "sin_acceso", Alcance.LECTOR),
        ("Encargado", "ver", "editar", E),
        # An Encargado whose `equipo` editar was taken away keeps the read-only list.
        ("Encargado", "sin_acceso", "ver", AUX),
    ],
)
def test_alcance_de(role: str, usuarios: str, equipo: str, esperado: Alcance) -> None:
    assert alcance_de(role, usuarios, equipo) is esperado


def test_only_ninguno_cannot_list() -> None:
    assert [a for a in Alcance if not puede_listar(a)] == [NO]


# --- Sees ------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_admin_and_lector_see_everyone(role: str) -> None:
    assert ve_rol(A, role) and ve_rol(Alcance.LECTOR, role)


def test_encargado_sees_encargados_auxiliares_and_invitados() -> None:
    assert {r for r in ROLES if ve_rol(E, r)} == {"Encargado", "Auxiliar", "Invitado"}


def test_auxiliar_sees_encargados_and_auxiliares() -> None:
    assert {r for r in ROLES if ve_rol(AUX, r)} == set(EQUIPO_ROLES)


@pytest.mark.parametrize("role", ROLES)
def test_ninguno_sees_nobody(role: str) -> None:
    assert not ve_rol(NO, role)


# --- Create ----------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_create(role: str) -> None:
    assert puede_crear(A, role)
    assert puede_crear(E, role) is (role == "Auxiliar")
    assert not puede_crear(Alcance.LECTOR, role)
    assert not puede_crear(AUX, role)
    assert not puede_crear(NO, role)


# --- Change role -----------------------------------------------------------------


@pytest.mark.parametrize("desde", ROLES)
@pytest.mark.parametrize("hacia", ROLES)
def test_admin_changes_any_role_of_others(desde: str, hacia: str) -> None:
    assert puede_cambiar_rol(A, desde, hacia, propio=False)


ENCARGADO_TRANSICIONES = {
    ("Invitado", "Auxiliar"),
    ("Auxiliar", "Encargado"),
    ("Encargado", "Auxiliar"),
}


@pytest.mark.parametrize("desde", ROLES)
@pytest.mark.parametrize("hacia", ROLES)
def test_encargado_transitions(desde: str, hacia: str) -> None:
    permitido = (desde, hacia) in ENCARGADO_TRANSICIONES
    assert puede_cambiar_rol(E, desde, hacia, propio=False) is permitido
    assert not puede_cambiar_rol(E, desde, hacia, propio=True)


@pytest.mark.parametrize("alcance", [Alcance.LECTOR, AUX, NO])
def test_read_only_scopes_never_change_roles(alcance: Alcance) -> None:
    assert not any(
        puede_cambiar_rol(alcance, d, h, propio=False) for d in ROLES for h in ROLES
    )


def test_roles_destino() -> None:
    assert set(roles_destino(A, "Auxiliar", propio=False)) == set(ROLES) - {"Auxiliar"}
    # Self role changes are refused (aplicar_rol), so none is offered.
    assert roles_destino(A, "Jefe", propio=True) == ()
    assert roles_destino(E, "Invitado", propio=False) == ("Auxiliar",)
    assert roles_destino(E, "Auxiliar", propio=False) == ("Encargado",)
    assert roles_destino(E, "Encargado", propio=False) == ("Auxiliar",)
    assert roles_destino(E, "Encargado", propio=True) == ()
    assert roles_destino(E, "Tecnico", propio=False) == ()
    assert roles_destino(AUX, "Auxiliar", propio=False) == ()


# --- Edit data / activate-deactivate ---------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_admin_edits_everyone(role: str) -> None:
    assert puede_editar(A, role, propio=False)
    assert puede_cambiar_activo(A, role, activo=False, propio=False)
    assert puede_cambiar_activo(A, role, activo=True, propio=False)


@pytest.mark.parametrize("role", EQUIPO_ROLES)
def test_encargado_edits_encargados_and_auxiliares(role: str) -> None:
    assert puede_editar(E, role, propio=False)
    assert puede_cambiar_activo(E, role, activo=False, propio=False)
    assert puede_cambiar_activo(E, role, activo=True, propio=False)


@pytest.mark.parametrize("role", EQUIPO_ROLES)
def test_encargado_never_edits_own_account(role: str) -> None:
    assert not puede_editar(E, role, propio=True)
    assert not puede_cambiar_activo(E, role, activo=False, propio=True)


@pytest.mark.parametrize("role", FUERA_DEL_EQUIPO)
def test_encargado_never_touches_other_roles(role: str) -> None:
    assert not puede_editar(E, role, propio=False)
    assert not puede_cambiar_activo(E, role, activo=False, propio=False)
    assert not puede_cambiar_activo(E, role, activo=True, propio=False)


def test_encargado_rejects_an_invitado_but_does_not_edit_it() -> None:
    assert puede_cambiar_activo(E, "Invitado", activo=False, propio=False)
    assert not puede_cambiar_activo(E, "Invitado", activo=True, propio=False)
    assert not puede_editar(E, "Invitado", propio=False)


@pytest.mark.parametrize("alcance", [Alcance.LECTOR, AUX, NO])
@pytest.mark.parametrize("role", ROLES)
def test_read_only_scopes_never_edit(alcance: Alcance, role: str) -> None:
    assert not puede_editar(alcance, role, propio=False)
    assert not puede_cambiar_activo(alcance, role, activo=False, propio=False)
    assert not puede_cambiar_activo(alcance, role, activo=True, propio=False)


def test_only_admin_unlinks_google() -> None:
    assert [a for a in Alcance if puede_desvincular_google(a)] == [A]


# --- Inactive invitados (a rejection is the Jefe's to undo) ---------------------


def test_only_admin_promotes_an_inactive_invitado() -> None:
    assert puede_cambiar_rol(A, "Invitado", "Auxiliar", propio=False, activo=False)
    assert not puede_cambiar_rol(E, "Invitado", "Auxiliar", propio=False, activo=False)
    assert puede_cambiar_rol(E, "Invitado", "Auxiliar", propio=False, activo=True)
    # Deactivated team members still switch Auxiliar <-> Encargado.
    assert puede_cambiar_rol(E, "Auxiliar", "Encargado", propio=False, activo=False)
    assert roles_destino(E, "Invitado", propio=False, activo=False) == ()
    assert roles_destino(E, "Invitado", propio=False, activo=True) == ("Auxiliar",)


# --- Targets more powerful than the actor ----------------------------------------


def test_rank_order() -> None:
    orden = [
        rango(NO, "Tecnico"),
        rango(AUX, "Auxiliar"),
        rango(E, "Encargado"),  # Encargado by role
        rango(E, "Auxiliar"),  # Encargado by override (equipo editar)
        rango(Alcance.LECTOR, "Auxiliar"),
        rango(A, "Jefe"),
    ]
    assert orden == sorted(orden) and len(set(orden)) == len(orden)


def test_rol_potencial_judges_an_invitado_as_the_auxiliar_it_may_become() -> None:
    # Overrides are ignored while the rol is invitado; promotion would turn them on.
    assert rol_potencial("Invitado") == "Auxiliar"
    for role in ("Jefe", "Encargado", "Auxiliar", "Tecnico", "Decano"):
        assert rol_potencial(role) == role


@pytest.mark.parametrize(
    ("objetivo", "role_objetivo"),
    [(A, "Auxiliar"), (Alcance.LECTOR, "Encargado"), (E, "Auxiliar")],
)
def test_encargado_by_role_cannot_touch_higher_scoped_accounts(
    objetivo: Alcance, role_objetivo: str
) -> None:
    assert protegido(E, "Encargado", objetivo, role_objetivo)


@pytest.mark.parametrize(
    ("objetivo", "role_objetivo"),
    [(E, "Encargado"), (AUX, "Auxiliar"), (AUX, "Encargado"), (NO, "Invitado")],
)
def test_encargado_touches_accounts_up_to_its_own_rank(
    objetivo: Alcance, role_objetivo: str
) -> None:
    assert not protegido(E, "Encargado", objetivo, role_objetivo)


def test_encargado_by_override_reaches_other_override_holders_not_readers() -> None:
    assert not protegido(E, "Auxiliar", E, "Auxiliar")
    assert protegido(E, "Auxiliar", Alcance.LECTOR, "Auxiliar")
    assert protegido(E, "Auxiliar", A, "Encargado")


@pytest.mark.parametrize("objetivo", list(Alcance))
def test_admin_is_never_blocked_by_rank(objetivo: Alcance) -> None:
    assert not protegido(A, "Jefe", objetivo, "Auxiliar")


def test_contact_data_is_hidden_from_the_read_only_team_list() -> None:
    """EQUIPO (auxiliares) sees name, role and turno only: no correo, Google, especialidad."""
    assert [a for a in Alcance if not ve_contacto(a)] == [AUX, NO]

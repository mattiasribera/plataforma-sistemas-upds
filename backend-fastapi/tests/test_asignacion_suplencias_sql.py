"""Suplencias: the SQL rules of migration 0048 (odd/tasks/suplencias.md, S1).

A fixed future Tuesday (2030-01-08, no Saturday plan) and test perfiles with
their own turnos_programados keep every case deterministic. Shift hours are the
defaults (M 07-12, MD 12-16, T 14:30-18:30, N 18-22).
Everything is created here and deleted at teardown (perfiles cascade their
turnos, suplencias and avisos).
"""

from collections.abc import Callable, Iterator, Sequence
from datetime import UTC, datetime
from typing import cast
from uuid import uuid4
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.db.base import SessionLocal
from app.models.usuario import Usuario

DOMAIN = "test-suplencias-sql.local"
FECHA = "2030-01-08"
LA_PAZ = ZoneInfo("America/La_Paz")

HacerPerfil = Callable[..., str]


def _uno(db: Session, sql: str, **params: object) -> object:
    return cast(object, db.execute(text(sql), params).scalar())


def _todos(db: Session, sql: str, **params: object) -> list[str]:
    return [
        str(v)
        for v in cast(Sequence[object], db.execute(text(sql), params).scalars().all())
    ]


def _momento(hhmm: str) -> datetime:
    h, m = (int(x) for x in hhmm.split(":"))
    return datetime(2030, 1, 8, h, m, tzinfo=LA_PAZ)


@pytest.fixture
def perfil() -> Iterator[HacerPerfil]:
    """Factory: a Usuario + perfil with rol and (optional) own turno from 2029-12-01."""
    creados: list[int] = []

    def _make(rol: str, turno: str | None = None, activo: bool = True) -> str:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            usuario = Usuario(
                email=f"{uuid4().hex[:10]}@{DOMAIN}",
                display_name=f"Sup {rol} {uuid4().hex[:4]}",
                role=rol.capitalize(),
                activo=True,
                created_at=now,
                updated_at=now,
            )
            db.add(usuario)
            db.commit()
            perfil_id = str(
                cast(
                    object,
                    db.execute(
                        text(
                            "insert into horarios.perfiles"
                            + " (usuario_id, nombre_completo, correo, rol, activo)"
                            + " values (:u, :n, :c, :r, :a) returning id"
                        ),
                        {
                            "u": usuario.id,
                            "n": usuario.display_name,
                            "c": usuario.email,
                            "r": rol,
                            "a": activo,
                        },
                    ).scalar_one(),
                )
            )
            if turno:
                _ = db.execute(
                    text(
                        "insert into horarios.turnos_programados (perfil_id, turno, desde)"
                        + " values (cast(:p as uuid), :t, date '2029-12-01')"
                    ),
                    {"p": perfil_id, "t": turno},
                )
            db.commit()
            creados.append(usuario.id)
        return perfil_id

    yield _make

    with SessionLocal() as db:
        params = {"uids": creados or [-1]}
        perfiles = "select id from horarios.perfiles where usuario_id = any(:uids)"
        _ = db.execute(
            text(
                f"delete from horarios.suplencias where titular_id in ({perfiles})"
                + f" or suplente_id in ({perfiles})"
            ),
            params,
        )
        _ = db.execute(
            text("delete from horarios.perfiles where usuario_id = any(:uids)"), params
        )
        _ = db.execute(text('delete from "Usuarios" where "Id" = any(:uids)'), params)
        db.commit()


def _como(db: Session, perfil_id: str | None) -> None:
    """Act as the Usuario of `perfil_id` (the session context fn_usuario_actual reads)."""
    uid = (
        ""
        if perfil_id is None
        else str(
            cast(
                object,
                db.execute(
                    text(
                        "select usuario_id from horarios.perfiles where id = cast(:p as uuid)"
                    ),
                    {"p": perfil_id},
                ).scalar_one(),
            )
        )
    )
    _ = db.execute(text("select set_config('app.usuario_id', :u, false)"), {"u": uid})


def _cubrir(
    titular: str,
    suplente: str,
    turno: str,
    estado: str = "aprobada",
    como: str | None = None,
) -> int:
    with SessionLocal() as db:
        _como(db, como)
        nuevo = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.suplencias"
                    + " (fecha, turno, titular_id, suplente_id, motivo, estado)"
                    + " values (date '2030-01-08', :t, cast(:ti as uuid), cast(:su as uuid),"
                    + " 'Cita médica', :e) returning id"
                ),
                {"t": turno, "ti": titular, "su": suplente, "e": estado},
            ).scalar_one(),
        )
        db.commit()
    return nuevo


def _falla(titular: str, suplente: str, turno: str, contiene: str) -> None:
    with pytest.raises(DBAPIError) as info:
        _ = _cubrir(titular, suplente, turno)
    assert contiene in str(info.value)


def _turnos(perfil_id: str) -> set[str]:
    with SessionLocal() as db:
        return set(
            _todos(
                db,
                "select horarios.fn_turnos_del_dia(cast(:p as uuid), date '2030-01-08')",
                p=perfil_id,
            )
        )


def test_el_turno_cubierto_pasa_al_suplente(perfil: HacerPerfil) -> None:
    titular, suplente = perfil("auxiliar", "T"), perfil("auxiliar", "M")
    assert _turnos(titular) == {"T"}
    assert _turnos(suplente) == {"M"}
    _ = _cubrir(titular, suplente, "T")
    assert _turnos(titular) == set()
    assert _turnos(suplente) == {"M", "T"}
    with SessionLocal() as db:
        base = _uno(
            db,
            "select horarios.fn_turno_del_dia(cast(:p as uuid), date '2030-01-08')",
            p=titular,
        )
    assert base == "T"  # fn_turno_del_dia is unchanged


def test_una_pendiente_no_cambia_los_turnos(perfil: HacerPerfil) -> None:
    titular, suplente = perfil("auxiliar", "T"), perfil("auxiliar")
    _ = _cubrir(titular, suplente, "T", estado="pendiente")
    assert _turnos(titular) == {"T"}
    assert _turnos(suplente) == set()


@pytest.mark.parametrize(
    ("propio", "cubre"), [("MD", "T"), ("T", "MD"), ("T", "N"), ("N", "T")]
)
def test_doble_turno_que_se_cruza_se_rechaza(
    perfil: HacerPerfil, propio: str, cubre: str
) -> None:
    titular, suplente = perfil("auxiliar", cubre), perfil("auxiliar", propio)
    _falla(titular, suplente, cubre, "se cruza")


@pytest.mark.parametrize(("propio", "cubre"), [("M", "T"), ("T", "M"), ("M", "MD")])
def test_doble_turno_sin_cruce_se_permite(
    perfil: HacerPerfil, propio: str, cubre: str
) -> None:
    titular, suplente = perfil("auxiliar", cubre), perfil("auxiliar", propio)
    _ = _cubrir(titular, suplente, cubre)
    assert _turnos(suplente) == {propio, cubre}


def test_el_titular_debe_tener_ese_turno(perfil: HacerPerfil) -> None:
    titular, suplente = perfil("auxiliar", "M"), perfil("auxiliar")
    _falla(titular, suplente, "T", "no tiene el turno")


def test_suplente_auxiliar_o_encargado_activo(perfil: HacerPerfil) -> None:
    titular = perfil("auxiliar", "T")
    _falla(titular, perfil("tecnico"), "T", "auxiliar o encargado activo")
    _falla(
        titular, perfil("auxiliar", activo=False), "T", "auxiliar o encargado activo"
    )
    _ = _cubrir(titular, perfil("encargado"), "T")


def test_titular_y_suplente_distintos(perfil: HacerPerfil) -> None:
    titular = perfil("auxiliar", "T")
    _falla(titular, titular, "T", "otra persona")


def test_una_sola_aprobada_por_turno(perfil: HacerPerfil) -> None:
    titular = perfil("auxiliar", "T")
    _ = _cubrir(titular, perfil("auxiliar"), "T")
    _falla(titular, perfil("auxiliar"), "T", "suplencias_una_aprobada")


def test_el_suplente_no_cubre_dos_turnos_que_se_cruzan(perfil: HacerPerfil) -> None:
    suplente = perfil("auxiliar")
    _ = _cubrir(perfil("auxiliar", "T"), suplente, "T")
    _falla(perfil("auxiliar", "MD"), suplente, "MD", "se cruza")
    _ = _cubrir(perfil("auxiliar", "M"), suplente, "M")
    assert _turnos(suplente) == {"M", "T"}


def test_perfiles_en_turno_cuenta_al_suplente(perfil: HacerPerfil) -> None:
    titular, suplente = perfil("auxiliar", "T"), perfil("auxiliar", "M")
    _ = _cubrir(titular, suplente, "T")
    with SessionLocal() as db:
        sql = "select horarios.fn_perfiles_en_turno(:m)"
        en_turno = set(_todos(db, sql, m=_momento("15:00")))
        manana = set(_todos(db, sql, m=_momento("08:00")))
    assert suplente in en_turno
    assert titular not in en_turno
    assert suplente in manana


def _puede_cerrar(como: str, turno: str, hhmm: str) -> bool:
    with SessionLocal() as db:
        _como(db, como)
        valor = _uno(
            db,
            "select horarios.fn_puede_cerrar_turno_en(:t, :m)",
            t=turno,
            m=_momento(hhmm),
        )
        _como(db, None)
    return bool(valor)


def test_cierra_el_suplente_y_no_el_titular(perfil: HacerPerfil) -> None:
    titular, suplente = perfil("auxiliar", "T"), perfil("auxiliar", "M")
    _ = _cubrir(titular, suplente, "T")
    assert _puede_cerrar(suplente, "T", "15:00") is True
    assert _puede_cerrar(suplente, "M", "15:00") is True  # own shift, after its start
    assert _puede_cerrar(suplente, "T", "13:00") is False  # covered shift not started
    assert _puede_cerrar(titular, "T", "15:00") is False


def _fuera(perfil_id: str, hhmm: str) -> bool:
    with SessionLocal() as db:
        return bool(
            _uno(
                db,
                "select horarios.fn_fuera_de_turno(cast(:p as uuid), :m)",
                p=perfil_id,
                m=_momento(hhmm),
            )
        )


def test_fuera_de_turno_con_suplencia(perfil: HacerPerfil) -> None:
    titular, suplente = perfil("auxiliar", "T"), perfil("auxiliar", "M")
    _ = _cubrir(titular, suplente, "T")
    assert _fuera(suplente, "15:00") is False
    assert _fuera(suplente, "08:00") is False
    assert _fuera(suplente, "13:00") is True
    assert _fuera(titular, "15:00") is True


def _avisos(perfil_id: str, tipo: str) -> int:
    with SessionLocal() as db:
        return int(
            str(
                cast(
                    object,
                    db.execute(
                        text(
                            "select count(*) from horarios.avisos"
                            + " where destinatario_id = cast(:p as uuid) and tipo = :t"
                        ),
                        {"p": perfil_id, "t": tipo},
                    ).scalar_one(),
                )
            )
        )


def test_avisos_al_pedir_y_al_resolver(perfil: HacerPerfil) -> None:
    encargado, admin = perfil("encargado"), perfil("admin")
    titular, suplente = perfil("auxiliar", "T"), perfil("auxiliar")
    pedida = _cubrir(titular, suplente, "T", estado="pendiente", como=titular)
    assert _avisos(encargado, "suplencia_solicitada") == 1
    assert _avisos(admin, "suplencia_solicitada") == 1
    assert _avisos(titular, "suplencia_solicitada") == 0
    with SessionLocal() as db:
        _como(db, encargado)
        _ = db.execute(
            text(
                "update horarios.suplencias set estado = 'aprobada',"
                + " resuelta_por = horarios.fn_usuario_actual(), resuelta_en = now()"
                + " where id = :id"
            ),
            {"id": pedida},
        )
        db.commit()
        _como(db, None)
    assert _avisos(titular, "suplencia_resuelta") == 1
    assert _avisos(suplente, "suplencia_resuelta") == 1
    assert _avisos(encargado, "suplencia_resuelta") == 0


def test_una_resuelta_no_vuelve_atras(perfil: HacerPerfil) -> None:
    titular, suplente = perfil("auxiliar", "T"), perfil("auxiliar")
    rechazada = _cubrir(titular, suplente, "T", estado="pendiente")
    with SessionLocal() as db:
        _ = db.execute(
            text(
                "update horarios.suplencias set estado = 'rechazada', resuelta_en = now()"
                + " where id = :id"
            ),
            {"id": rechazada},
        )
        db.commit()
        with pytest.raises(DBAPIError, match="ya fue resuelta"):
            _ = db.execute(
                text(
                    "update horarios.suplencias set estado = 'aprobada' where id = :id"
                ),
                {"id": rechazada},
            )

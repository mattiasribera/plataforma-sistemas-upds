"""Builders for lab occupation scenarios (classes, cesiones, reubicaciones, reservas,
PCs with their state history and lab tickets), written straight to the test DB.

Every row carries `prefijo` in a text column so `Escenario.limpiar()` removes it all,
and the test users are deleted with their perfiles.
"""

import os
from datetime import UTC, date, datetime
from typing import cast
from uuid import uuid4

from sqlalchemy import text

from app.db.base import SessionLocal
from app.models.usuario import Usuario
from app.services.tokens import crear_token


def _uno(sql: str, **params: object) -> int:
    with SessionLocal() as db:
        nuevo = cast(int, db.execute(text(sql), params).scalar_one())
        db.commit()
    return nuevo


def ejecutar(sql: str, **params: object) -> None:
    with SessionLocal() as db:
        _ = db.execute(text(sql), params)
        db.commit()


class Escenario:
    """Test labs, people and occupations named with a unique prefix."""

    def __init__(self, prefijo: str) -> None:
        self.prefijo: str = f"{prefijo}{uuid4().hex[:5]}-"
        self.usuarios: list[int] = []
        self._docente: int | None = None
        self._materia: int | None = None
        self._carrera: int | None = None

    def nombre(self, base: str = "") -> str:
        return f"{self.prefijo}{base or uuid4().hex[:6]}"

    # --- people --------------------------------------------------------------------

    def usuario(self, role: str) -> Usuario:
        now = datetime.now(UTC)
        with SessionLocal() as db:
            u = Usuario(
                email=f"{uuid4().hex[:10]}@test-ocupacion.local",
                display_name=f"Prueba {role}",
                role=role,
                activo=True,
                created_at=now,
                updated_at=now,
            )
            db.add(u)
            db.commit()
            db.refresh(u)
            db.expunge(u)
        self.usuarios.append(u.id)
        return u

    @staticmethod
    def auth(u: Usuario) -> dict[str, str]:
        token = crear_token(
            u.id, u.display_name, u.role, u.email, os.environ["JWT_SECRET"]
        )
        return {"Authorization": f"Bearer {token}"}

    # --- catalog -------------------------------------------------------------------

    def lab(self, codigo: str = "") -> int:
        return _uno(
            "insert into horarios.ambientes (codigo, nombre, tipo)"
            + " values (:c, 'Lab de prueba', 'laboratorio') returning id",
            c=self.nombre(codigo),
        )

    def docente(self) -> int:
        return _uno(
            "insert into horarios.docentes (nombres, apellidos)"
            + " values ('Ana', :a) returning id",
            a=self.nombre(),
        )

    def _base(self) -> tuple[int, int, int]:
        if self._docente is None:
            self._docente = self.docente()
            self._materia = _uno(
                "insert into horarios.materias (nombre) values (:n) returning id",
                n=self.nombre("Programación I"),
            )
            self._carrera = _uno(
                "insert into horarios.carreras (nombre) values (:n) returning id",
                n=self.nombre(),
            )
        return self._docente, cast(int, self._materia), cast(int, self._carrera)

    def materia_nombre(self) -> str:
        return self.nombre("Programación I")

    # --- occupations ----------------------------------------------------------------

    def clase(
        self, lab: int, dia_semana: int, inicio: str, fin: str, desde: date, hasta: date
    ) -> int:
        """A SEMESTRAL class (date range mode) on `dia_semana`; returns the horario id."""
        docente, materia, carrera = self._base()
        asignacion = _uno(
            """
            insert into horarios.asignaciones
                   (sistema_id, docente_id, materia_id, carrera_id, grupo,
                    fecha_inicio, fecha_fin)
            values ((select id from horarios.sistemas_academicos where codigo = 'SEMESTRAL'),
                    :d, :m, :c, 'A', :desde, :hasta)
            returning id
            """,
            d=docente,
            m=materia,
            c=carrera,
            desde=desde,
            hasta=hasta,
        )
        return _uno(
            """
            insert into horarios.asignacion_horarios
                   (asignacion_id, dia_semana, hora_inicio, hora_fin, ambiente_id)
            values (:a, :dia, cast(:ini as time), cast(:fin as time), :lab)
            returning id
            """,
            a=asignacion,
            dia=dia_semana,
            ini=inicio,
            fin=fin,
            lab=lab,
        )

    def cesion(self, horario: int, fecha: date, motivo: str = "") -> int:
        cesion = _uno(
            """
            insert into horarios.cesiones (asignacion_horario_id, docente_receptor_id, motivo)
            values (:h, :r, :m) returning id
            """,
            h=horario,
            r=self.docente(),
            m=motivo or self.nombre("Cesión"),
        )
        ejecutar(
            "insert into horarios.cesion_fechas (cesion_id, fecha) values (:c, :f)",
            c=cesion,
            f=fecha,
        )
        return cesion

    def reubicacion(self, horario: int, fecha: date, destino: int | None) -> int:
        return _uno(
            """
            insert into horarios.reubicaciones
                   (asignacion_horario_id, fecha, ambiente_destino_id, motivo)
            values (:h, :f, :d, :m) returning id
            """,
            h=horario,
            f=fecha,
            d=destino,
            m=self.nombre("Reubicación"),
        )

    def reserva(self, lab: int, fecha: date, inicio: str, fin: str) -> int:
        reserva = _uno(
            """
            insert into horarios.reservas (tipo_id, titulo, categoria)
            values ((select id from horarios.tipos_reserva where codigo = 'EVENTO'),
                    :t, 'taller') returning id
            """,
            t=self.nombre("Taller"),
        )
        _ = _uno(
            """
            insert into horarios.reserva_horarios
                   (reserva_id, ambiente_id, fecha, hora_inicio, hora_fin)
            values (:r, :lab, :f, cast(:ini as time), cast(:fin as time)) returning id
            """,
            r=reserva,
            lab=lab,
            f=fecha,
            ini=inicio,
            fin=fin,
        )
        return reserva

    # --- PCs ------------------------------------------------------------------------

    def pc(self, lab: int, historial: list[tuple[str | None, str, datetime]]) -> int:
        """A PC whose state history is exactly `historial` (anterior, nuevo, en)."""
        pc = _uno(
            "insert into horarios.ambiente_pcs (ambiente_id, etiqueta)"
            + " values (:lab, :e) returning id",
            lab=lab,
            e=uuid4().hex[:8],
        )
        ejecutar("delete from horarios.pc_estado_historial where pc_id = :p", p=pc)
        for anterior, nuevo, en in historial:
            ejecutar(
                """
                insert into horarios.pc_estado_historial
                       (pc_id, estado_anterior, estado_nuevo, en, origen)
                values (:p, :a, :n, :en, 'manual')
                """,
                p=pc,
                a=anterior,
                n=nuevo,
                en=en,
            )
        return pc

    # --- cleanup --------------------------------------------------------------------

    def limpiar(self) -> None:
        p = {"p": f"{self.prefijo}%"}
        labs = "select id from horarios.ambientes where codigo like :p"
        sentencias = (
            'delete from "Atenciones" where "AtencionLabId" in'
            + f" (select id from horarios.atenciones where ambiente_id in ({labs}))",
            f"delete from horarios.atenciones where ambiente_id in ({labs})",
            "delete from horarios.fallas_pc where nombre like :p",
            "delete from horarios.reservas where titulo like :p",
            """delete from horarios.asignaciones where materia_id in
                 (select id from horarios.materias where nombre like :p)""",
            "delete from horarios.docentes where apellidos like :p",
            "delete from horarios.materias where nombre like :p",
            "delete from horarios.carreras where nombre like :p",
            f"delete from horarios.ambiente_pcs where ambiente_id in ({labs})",
            "delete from horarios.ambientes where codigo like :p",
        )
        with SessionLocal() as db:
            for sql in sentencias:
                _ = db.execute(text(sql), p)
            for uid in self.usuarios:
                for sql in (
                    "delete from horarios.avisos where destinatario_id in"
                    + " (select id from horarios.perfiles where usuario_id = :u)",
                    "delete from horarios.perfiles where usuario_id = :u",
                    'delete from "Usuarios" where "Id" = :u',
                ):
                    _ = db.execute(text(sql), {"u": uid})
            db.commit()

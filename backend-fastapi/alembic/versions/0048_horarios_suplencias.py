"""Suplencias: a colleague covers an auxiliar's shift (feature suplencias).

- horarios.suplencias (pendiente | aprobada | rechazada | cancelada) with one
  approved cover per titular turno and per suplente turno; fn_trg_suplencia
  checks that the titular really has that turno, that the suplente is an active
  auxiliar/encargado and that the turno does not overlap any turno the suplente
  already works that date (own or covered; fn_horario_del_dia hours).
- fn_trg_suplencia_aviso: avisos 'suplencia_solicitada' (encargados + admins)
  and 'suplencia_resuelta' (titular + suplente); avisos_tipo_check widened.
- fn_turnos_del_dia(perfil, fecha): own turno unless covered, plus covered ones.
  fn_turno_del_dia is unchanged; fn_perfiles_en_turno, fn_puede_cerrar_turno_en
  and fn_fuera_de_turno switch to the set. Their previous bodies are kept
  verbatim in alembic/sql/0048_horarios_suplencias/*_0047.sql and restored by
  the downgrade.

Revision ID: 0048_horarios_suplencias
Revises: 0047_horarios_prestamos
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from pathlib import Path
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0048_horarios_suplencias"
down_revision: str | None = "0047_horarios_prestamos"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SQL_DIR = Path(__file__).resolve().parent.parent / "sql" / "0048_horarios_suplencias"
FUNCIONES = ("fn_perfiles_en_turno", "fn_puede_cerrar_turno_en", "fn_fuera_de_turno")


def _run_sql(sql: str) -> None:
    # Raw psycopg cursor, same as 0021/0045: no placeholder parsing of "%" or ":".
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def _archivo(nombre: str) -> str:
    return (SQL_DIR / nombre).read_text(encoding="utf-8")


def upgrade() -> None:
    _run_sql(_archivo("suplencias.sql"))
    for funcion in FUNCIONES:
        _run_sql(_archivo(f"{funcion}.sql"))


def downgrade() -> None:
    for funcion in FUNCIONES:
        _run_sql(_archivo(f"{funcion}_0047.sql"))
    _run_sql(_archivo("down_suplencias.sql"))

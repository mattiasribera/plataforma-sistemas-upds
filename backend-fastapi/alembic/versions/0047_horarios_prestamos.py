"""Loans of small items during a shift (feature prestamos-turno).

horarios.prestamos: an auxiliar lends an item (HDMI, VGA, a remote, an adapter,
an extension, a peripheral or "otro" with a detail) to a docente (or a person
named in free text) in a laboratory, and it is marked returned later, possibly
by someone of another shift.

- turno: the column default is the clock shift; the API stamps the turno of the
  open turnos_trabajo when there is one.
- entregado_por defaults to the requester and follows the house convention
  (ON DELETE SET NULL); recibido_por and docente_id keep NO ACTION because the
  CHECKs require them.
- prestamos_devolucion: 'prestado' has no return data, 'devuelto' has both
  devuelto_en and recibido_por.

No function body is replaced, so the downgrade only drops the table.

Revision ID: 0047_horarios_prestamos
Revises: 0046_sync_upstream_oct13
Create Date: 2026-10-14
"""

from collections.abc import Sequence
from typing import LiteralString, cast

import psycopg

from alembic import op

revision: str = "0047_horarios_prestamos"
down_revision: str | None = "0046_sync_upstream_oct13"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
CREATE TABLE horarios.prestamos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ambiente_id bigint NOT NULL REFERENCES horarios.ambientes(id),
  turno text NOT NULL DEFAULT horarios.fn_turno_horario_de(now())
    CONSTRAINT prestamos_turno_check CHECK (turno IN ('M', 'MD', 'T', 'N')),
  entregado_por uuid DEFAULT horarios.fn_usuario_actual()
    REFERENCES horarios.perfiles(id) ON DELETE SET NULL,
  docente_id bigint REFERENCES horarios.docentes(id),
  solicitante text
    CONSTRAINT prestamos_solicitante_check
    CHECK (solicitante IS NULL OR char_length(btrim(solicitante)) BETWEEN 1 AND 120),
  item text NOT NULL
    CONSTRAINT prestamos_item_check CHECK (item IN ('hdmi', 'vga', 'control_proyector',
      'control_aire', 'adaptador', 'extension', 'periferico', 'otro')),
  detalle text
    CONSTRAINT prestamos_detalle_check
    CHECK (detalle IS NULL OR char_length(detalle) <= 200),
  estado text NOT NULL DEFAULT 'prestado'
    CONSTRAINT prestamos_estado_check CHECK (estado IN ('prestado', 'devuelto')),
  prestado_en timestamptz NOT NULL DEFAULT now(),
  devuelto_en timestamptz,
  recibido_por uuid REFERENCES horarios.perfiles(id),
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT prestamos_quien
    CHECK (docente_id IS NOT NULL OR nullif(btrim(solicitante), '') IS NOT NULL),
  CONSTRAINT prestamos_detalle_otro
    CHECK (item <> 'otro' OR nullif(btrim(detalle), '') IS NOT NULL),
  CONSTRAINT prestamos_devolucion CHECK (
    (estado = 'prestado' AND devuelto_en IS NULL AND recibido_por IS NULL)
    OR (estado = 'devuelto' AND devuelto_en IS NOT NULL AND recibido_por IS NOT NULL))
);

CREATE INDEX prestamos_abiertos_idx ON horarios.prestamos (ambiente_id, prestado_en)
  WHERE estado = 'prestado';
CREATE INDEX prestamos_prestado_en_idx ON horarios.prestamos (prestado_en DESC);
CREATE INDEX prestamos_docente_idx ON horarios.prestamos (docente_id);
CREATE INDEX prestamos_entregado_por_idx ON horarios.prestamos (entregado_por);
CREATE INDEX prestamos_recibido_por_idx ON horarios.prestamos (recibido_por);
"""

DOWNGRADE = r"""
DROP TABLE horarios.prestamos;
"""


def _run_sql(sql: str) -> None:
    # Raw psycopg cursor, same as 0021/0045: no placeholder parsing of "%" or ":".
    conn = cast(
        psycopg.Connection[tuple[object, ...]],
        op.get_bind().connection.driver_connection,
    )
    with conn.cursor() as cur:
        _ = cur.execute(cast(LiteralString, sql))


def upgrade() -> None:
    _run_sql(UPGRADE)


def downgrade() -> None:
    _run_sql(DOWNGRADE)

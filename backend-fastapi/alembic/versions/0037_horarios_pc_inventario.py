"""Schema `horarios`: inventory fields of the lab PCs (ficha de PC, P2).

Nullable asset data on `ambiente_pcs`, edited like the PC specs (API rule
fn_puede_operar, PATCH /ambiente-pcs/{id}):

- codigo_activo: university asset tag, unique when present (partial index);
- numero_serie, marca, modelo (<= 60), monitor (<= 120), perifericos (<= 300);
- fecha_compra, garantia_hasta (dates; the warranty cannot end before purchase);
- mac (six hex pairs, ':' or '-') and ip (a single IPv4/IPv6 host, no mask).

Revision ID: 0037_horarios_pc_inventario
Revises: 0036_horarios_pc_historial
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0037_horarios_pc_inventario"
down_revision: str | None = "0036_horarios_pc_historial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
ALTER TABLE horarios.ambiente_pcs
  ADD COLUMN codigo_activo text,
  ADD COLUMN numero_serie text,
  ADD COLUMN marca text,
  ADD COLUMN modelo text,
  ADD COLUMN monitor text,
  ADD COLUMN perifericos text,
  ADD COLUMN fecha_compra date,
  ADD COLUMN garantia_hasta date,
  ADD COLUMN mac text,
  ADD COLUMN ip text,
  ADD CONSTRAINT ambiente_pcs_inventario_textos_check CHECK (
        (codigo_activo IS NULL OR char_length(btrim(codigo_activo)) BETWEEN 1 AND 40)
    AND (numero_serie IS NULL OR char_length(numero_serie) <= 60)
    AND (marca IS NULL OR char_length(marca) <= 60)
    AND (modelo IS NULL OR char_length(modelo) <= 60)
    AND (monitor IS NULL OR char_length(monitor) <= 120)
    AND (perifericos IS NULL OR char_length(perifericos) <= 300)),
  ADD CONSTRAINT ambiente_pcs_garantia_check CHECK (
    garantia_hasta IS NULL OR fecha_compra IS NULL OR garantia_hasta >= fecha_compra),
  ADD CONSTRAINT ambiente_pcs_mac_check CHECK (
    mac IS NULL OR mac ~ '^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$'),
  ADD CONSTRAINT ambiente_pcs_ip_check CHECK (
    ip IS NULL OR (char_length(ip) <= 45 AND host(ip::inet) = ip));
CREATE UNIQUE INDEX ambiente_pcs_codigo_activo_uk
  ON horarios.ambiente_pcs (codigo_activo) WHERE codigo_activo IS NOT NULL;
"""

DOWNGRADE = r"""
DROP INDEX IF EXISTS horarios.ambiente_pcs_codigo_activo_uk;
ALTER TABLE horarios.ambiente_pcs
  DROP CONSTRAINT IF EXISTS ambiente_pcs_ip_check,
  DROP CONSTRAINT IF EXISTS ambiente_pcs_mac_check,
  DROP CONSTRAINT IF EXISTS ambiente_pcs_garantia_check,
  DROP CONSTRAINT IF EXISTS ambiente_pcs_inventario_textos_check,
  DROP COLUMN IF EXISTS ip,
  DROP COLUMN IF EXISTS mac,
  DROP COLUMN IF EXISTS garantia_hasta,
  DROP COLUMN IF EXISTS fecha_compra,
  DROP COLUMN IF EXISTS perifericos,
  DROP COLUMN IF EXISTS monitor,
  DROP COLUMN IF EXISTS modelo,
  DROP COLUMN IF EXISTS marca,
  DROP COLUMN IF EXISTS numero_serie,
  DROP COLUMN IF EXISTS codigo_activo;
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

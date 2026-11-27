"""Data `horarios`: real PCs and capacity of LAB-01..LAB-10.

Ported from franconex/ASIGNACION_DE-HORARIOS@3c77e6e (script
39_pcs_por_laboratorio.sql, sheet "Laboratorios de Computación"), which is the
verified inventory. Unlike the upstream script (insert-only), this reconciles:

- `ambientes.capacidad` (= chairs) and `tipo_equipo` take the real values.
- Each lab has its docente PC (`PCDOCENTEn`, orden 0, created if missing) and
  the student PCs `SCPCn01..` (same numbering as fn_generar_pcs); missing ones
  are inserted, existing ones (matched by etiqueta) are kept as they are.
- A student PC of those labs that is not in the inventory is deleted only when
  nothing references it (atenciones, pc_software, solicitudes_baja). If it is
  referenced it stays, given de baja with a motivo, so its history survives.

Idempotent: running it again changes nothing. A NOTICE reports the counts.
Downgrade leaves the data as is: the inventory is data, and deleted test PCs
cannot be restored.

Revision ID: 0031_horarios_pcs_reales
Revises: 0030_horarios_ticket_abrir_lab
Create Date: 2026-10-10
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0031_horarios_pcs_reales"
down_revision: str | None = "0030_horarios_ticket_abrir_lab"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MOTIVO = "Fuera del inventario real de laboratorios (script 39)"

# (lab, student PCs, capacity)
INVENTARIO = [
    ("LAB-01", 20, 30),
    ("LAB-02", 30, 48),
    ("LAB-03", 20, 28),
    ("LAB-04", 12, 24),
    ("LAB-05", 20, 40),
    ("LAB-06", 25, 40),
    ("LAB-07", 25, 35),
    ("LAB-08", 25, 40),
    ("LAB-09", 30, 45),
    ("LAB-10", 30, 50),
]

_VALORES = ", ".join(f"('{c}', {n}, {cap})" for c, n, cap in INVENTARIO)

UPGRADE = f"""
DO $$
declare
  v_capacidad int; v_docentes int; v_nuevas int; v_borradas int; v_bajas int;
begin
  -- The state guard only lets PC states change through the croquis RPC.
  perform set_config('app.cambio_estado_pc', '1', true);

  create temp table if not exists _inventario
    (codigo text primary key, pcs int not null, capacidad int not null);
  truncate _inventario;
  insert into _inventario values {_VALORES};

  create temp table if not exists _esperadas (ambiente_id bigint, etiqueta text, orden int);
  truncate _esperadas;
  insert into _esperadas
  select a.id,
         'SCPC' || ltrim(regexp_replace(a.codigo, '\\D', '', 'g'), '0') || lpad(n::text, 2, '0'),
         n
    from _inventario d
    join horarios.ambientes a on a.codigo = d.codigo
   cross join lateral generate_series(1, d.pcs) n;

  update horarios.ambientes a
     set capacidad = d.capacidad, tipo_equipo = 'PC de escritorio'
    from _inventario d
   where a.codigo = d.codigo
     and (a.capacidad is distinct from d.capacidad
          or a.tipo_equipo is distinct from 'PC de escritorio');
  get diagnostics v_capacidad = row_count;

  insert into horarios.ambiente_pcs (ambiente_id, etiqueta, estado, orden, es_docente)
  select a.id, 'PCDOCENTE' || ltrim(regexp_replace(a.codigo, '\\D', '', 'g'), '0'),
         'operativa', 0, true
    from _inventario d
    join horarios.ambientes a on a.codigo = d.codigo
   where not exists (select 1 from horarios.ambiente_pcs p
                      where p.ambiente_id = a.id and p.es_docente);
  get diagnostics v_docentes = row_count;

  insert into horarios.ambiente_pcs (ambiente_id, etiqueta, estado, orden)
  select e.ambiente_id, e.etiqueta, 'operativa', e.orden
    from _esperadas e
   where not exists (select 1 from horarios.ambiente_pcs p
                      where p.ambiente_id = e.ambiente_id and p.etiqueta = e.etiqueta);
  get diagnostics v_nuevas = row_count;

  create temp table if not exists _sobrantes (id bigint primary key, usada boolean);
  truncate _sobrantes;
  insert into _sobrantes
  select p.id,
         exists (select 1 from horarios.atenciones x where x.pc_id = p.id)
         or exists (select 1 from horarios.pc_software x where x.pc_id = p.id)
         or exists (select 1 from horarios.solicitudes_baja x where x.pc_id = p.id)
    from horarios.ambiente_pcs p
    join horarios.ambientes a on a.id = p.ambiente_id
    join _inventario d on d.codigo = a.codigo
   where not p.es_docente
     and not exists (select 1 from _esperadas e
                      where e.ambiente_id = p.ambiente_id and e.etiqueta = p.etiqueta);

  delete from horarios.ambiente_pcs p using _sobrantes s where p.id = s.id and not s.usada;
  get diagnostics v_borradas = row_count;

  update horarios.ambiente_pcs p
     set estado = 'baja', motivo_baja = '{MOTIVO}'
    from _sobrantes s
   where p.id = s.id and s.usada and p.estado <> 'baja';
  get diagnostics v_bajas = row_count;

  raise notice 'pcs reales: % ambientes actualizados, % PCs docente y % PCs nuevas, '
               '% sobrantes borradas, % sobrantes con historial de baja',
               v_capacidad, v_docentes, v_nuevas, v_borradas, v_bajas;
end $$;
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    # Data reconciliation: the previous (test) inventory cannot be restored.
    pass

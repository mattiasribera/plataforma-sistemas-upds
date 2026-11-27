"""Schema `horarios`: guided open/close checklist of the labs (auxiliares A2).

- checklist_items: configurable items per tipo (apertura / cierre), text unique
  per tipo (case and spaces ignored), `orden`, `activo`. Seeded with Spanish
  defaults; the API lets fn_puede_gestionar_auxiliares (Jefe, Encargado) manage
  them and every VER role read them.
- lab_checklists: one per open/close ticket. It points to the ticket
  (`atencion_id`, cascade) and keeps its `lote`, so a multi-PC ticket gets one
  checklist (partial unique index on lote). Trigger trg_lab_checklists_ticket
  copies tipo, ambiente, La Paz fecha and turno from the ticket and refuses any
  other ticket tipo.
- lab_checklist_respuestas: ok / problema + nota per item, with the item text
  as a snapshot (an item can be renamed or deleted later); `atencion_id` is the
  lab attention a problem was turned into (at most one).

Revision ID: 0038_horarios_lab_checklist
Revises: 0037_horarios_pc_inventario
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0038_horarios_lab_checklist"
down_revision: str | None = "0037_horarios_pc_inventario"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_APERTURA = (
    ("Luces encendidas", "Todas las luces del laboratorio funcionan."),
    ("Proyector y pantalla funcionan", "El proyector enciende y muestra imagen."),
    ("PCs encendidas", "Las PCs de los estudiantes y del docente arrancan."),
    ("Internet y red funcionando", "Una PC abre una página web."),
    ("Aire acondicionado o ventilación", None),
    ("Sala limpia y ordenada", "Sillas, mesas y piso en orden para la clase."),
)
_CIERRE = (
    ("PCs apagadas", "Ninguna PC queda encendida."),
    ("Proyector apagado", None),
    ("Luces y aire apagados", None),
    ("Sala ordenada", "Sillas y mesas en su lugar, sin basura."),
    ("Objetos olvidados revisados", "Lo que quedó se registra en Objetos perdidos."),
    ("Ventanas y puerta cerradas", None),
)


def _seed() -> str:
    def literal(value: str | None) -> str:
        return "NULL" if value is None else "'" + value.replace("'", "''") + "'"

    filas = [
        f"('{tipo}', {literal(texto)}, {literal(ayuda)}, {orden * 10})"
        for tipo, items in (("apertura", _APERTURA), ("cierre", _CIERRE))
        for orden, (texto, ayuda) in enumerate(items, start=1)
    ]
    return (
        "INSERT INTO horarios.checklist_items (tipo, texto, ayuda, orden) VALUES\n  "
        + ",\n  ".join(filas)
        + ";"
    )


UPGRADE = r"""
CREATE TABLE horarios.checklist_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN ('apertura', 'cierre')),
  texto text NOT NULL CHECK (char_length(btrim(texto)) BETWEEN 2 AND 120),
  ayuda text CHECK (ayuda IS NULL OR char_length(ayuda) <= 300),
  orden integer NOT NULL DEFAULT 100,
  activo boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX checklist_items_texto_key
  ON horarios.checklist_items (tipo, lower(btrim(texto)));
CREATE TRIGGER trg_checklist_items_actualizado BEFORE UPDATE ON horarios.checklist_items
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_set_actualizado_en();

CREATE TABLE horarios.lab_checklists (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  atencion_id bigint NOT NULL UNIQUE
    REFERENCES horarios.atenciones(id) ON DELETE CASCADE,
  lote uuid,
  tipo text NOT NULL CHECK (tipo IN ('apertura', 'cierre')),
  ambiente_id bigint REFERENCES horarios.ambientes(id) ON DELETE SET NULL,
  fecha date NOT NULL,
  turno text NOT NULL CHECK (turno IN ('M', 'MD', 'T', 'N')),
  autor_id uuid DEFAULT horarios.fn_usuario_actual()
    REFERENCES horarios.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX lab_checklists_lote_key ON horarios.lab_checklists (lote)
  WHERE lote IS NOT NULL;
CREATE INDEX lab_checklists_fecha_idx ON horarios.lab_checklists (fecha DESC, turno);

CREATE TABLE horarios.lab_checklist_respuestas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  checklist_id bigint NOT NULL
    REFERENCES horarios.lab_checklists(id) ON DELETE CASCADE,
  item_id bigint REFERENCES horarios.checklist_items(id) ON DELETE SET NULL,
  texto text NOT NULL,
  ok boolean NOT NULL,
  nota text CHECK (nota IS NULL OR char_length(nota) <= 300),
  atencion_id bigint REFERENCES horarios.atenciones(id) ON DELETE SET NULL,
  UNIQUE (checklist_id, item_id)
);
CREATE INDEX lab_checklist_respuestas_checklist_idx
  ON horarios.lab_checklist_respuestas (checklist_id);

-- The checklist takes its tipo, lab, day and turno from its ticket.
CREATE FUNCTION horarios.fn_trg_lab_checklist_ticket() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  a horarios.atenciones%rowtype;
begin
  select * into a from horarios.atenciones where id = new.atencion_id;
  if not found then
    raise exception 'El ticket % no existe.', new.atencion_id using errcode = '23503';
  end if;
  if a.tipo not in ('apertura_lab', 'cierre_lab') then
    raise exception 'Solo los tickets de abrir o cerrar laboratorio llevan checklist.';
  end if;
  new.lote := a.lote;
  new.tipo := case a.tipo when 'apertura_lab' then 'apertura' else 'cierre' end;
  new.ambiente_id := a.ambiente_id;
  new.fecha := (a.creado_en at time zone 'America/La_Paz')::date;
  new.turno := a.turno;
  return new;
end $$;

CREATE TRIGGER trg_lab_checklists_ticket
  BEFORE INSERT ON horarios.lab_checklists
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_trg_lab_checklist_ticket();
"""

DOWNGRADE = r"""
DROP TABLE horarios.lab_checklist_respuestas;
DROP TABLE horarios.lab_checklists;
DROP FUNCTION horarios.fn_trg_lab_checklist_ticket();
DROP TABLE horarios.checklist_items;
"""


def upgrade() -> None:
    op.execute(UPGRADE)
    op.execute(_seed())


def downgrade() -> None:
    op.execute(DOWNGRADE)

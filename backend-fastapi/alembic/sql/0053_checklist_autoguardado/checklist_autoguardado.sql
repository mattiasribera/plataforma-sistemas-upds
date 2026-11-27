-- Draft (autosaved) open/close checklists (feature checklist-autoguardado).
ALTER TABLE horarios.lab_checklists
  ADD COLUMN estado text NOT NULL DEFAULT 'confirmado'
    CONSTRAINT lab_checklists_estado_check CHECK (estado IN ('borrador', 'confirmado')),
  ALTER COLUMN atencion_id DROP NOT NULL,
  ADD CONSTRAINT lab_checklists_ticket_check
    CHECK (estado = 'borrador' OR atencion_id IS NOT NULL),
  ADD CONSTRAINT lab_checklists_borrador_check
    CHECK (estado = 'confirmado' OR (ambiente_id IS NOT NULL AND autor_id IS NOT NULL));

-- One draft per lab, La Paz day, turno, tipo and author.
CREATE UNIQUE INDEX lab_checklists_borrador_key
  ON horarios.lab_checklists (ambiente_id, fecha, turno, tipo, autor_id)
  WHERE estado = 'borrador';

-- A checklist answer row turns into at most one ticket (idempotent confirm).
CREATE UNIQUE INDEX atenciones_checklist_respuesta_key
  ON horarios.atenciones ((detalles ->> 'respuesta_id'))
  WHERE detalles ->> 'origen' = 'checklist';

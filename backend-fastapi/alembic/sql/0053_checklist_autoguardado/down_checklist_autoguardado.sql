-- Drafts only exist with this revision: they are dropped before restoring NOT NULL.
DROP INDEX horarios.atenciones_checklist_respuesta_key;
DELETE FROM horarios.lab_checklists WHERE estado = 'borrador';
DROP INDEX horarios.lab_checklists_borrador_key;
ALTER TABLE horarios.lab_checklists
  DROP CONSTRAINT lab_checklists_borrador_check,
  DROP CONSTRAINT lab_checklists_ticket_check,
  ALTER COLUMN atencion_id SET NOT NULL,
  DROP COLUMN estado;

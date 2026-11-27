-- S3: software catalogue fields from upstream script 48.
-- tipo (programa | iso), categoria (<= 40), version (<= 40), notas (<= 300).
-- Existing rows keep working: tipo defaults to 'programa', the rest is nullable.
ALTER TABLE horarios.software
  ADD COLUMN tipo text NOT NULL DEFAULT 'programa',
  ADD COLUMN categoria text,
  ADD COLUMN version text,
  ADD COLUMN notas text;
ALTER TABLE horarios.software
  ADD CONSTRAINT software_tipo_check CHECK (tipo IN ('programa', 'iso')),
  ADD CONSTRAINT software_categoria_check CHECK (categoria IS NULL OR char_length(categoria) <= 40),
  ADD CONSTRAINT software_version_check CHECK (version IS NULL OR char_length(version) <= 40),
  ADD CONSTRAINT software_notas_check CHECK (notas IS NULL OR char_length(notas) <= 300);

-- Licencia: union of ours (gratuita, mixta, paga) and upstream's (gratuita,
-- educativa, suscripcion, comercial, sin_licencia, por_verificar). Existing
-- rows are not rewritten; the default stays 'gratuita'.
ALTER TABLE horarios.software DROP CONSTRAINT software_licencia_check;
ALTER TABLE horarios.software ADD CONSTRAINT software_licencia_check CHECK (licencia IN
  ('gratuita', 'mixta', 'paga', 'educativa', 'suscripcion', 'comercial', 'sin_licencia', 'por_verificar'));

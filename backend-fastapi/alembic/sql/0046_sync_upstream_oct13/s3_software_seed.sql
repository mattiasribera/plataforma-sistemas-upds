-- Software catalogue seed (upstream script 48: the Excel "Cantidad y programas en
-- Laboratorios de Computo UPDS-SCZ" plus the usual OS / ISO images).
-- Idempotent: a name already in the catalogue (lower(btrim(nombre)), unique
-- index software_nombre_key) is skipped, never rewritten. Upstream's null `uso`
-- becomes '' (our column is NOT NULL).
-- Needs s3_software_seed_data.sql first.

INSERT INTO horarios.software (nombre, tipo, categoria, licencia, uso)
SELECT nombre, tipo, categoria, licencia, uso FROM tmp_software_seed ORDER BY nombre
ON CONFLICT ((lower(btrim(nombre)))) DO NOTHING;

-- What each lab has installed (upstream: 332 installs over LAB-01..LAB-10),
-- crossed with our labs by codigo and our catalogue by normalized name.
INSERT INTO horarios.ambiente_software (ambiente_id, software_id)
SELECT a.id, s.id
  FROM tmp_software_lab_seed t
  JOIN horarios.ambientes a ON a.codigo = t.codigo
  JOIN horarios.software s ON lower(btrim(s.nombre)) = lower(btrim(t.nombre))
ON CONFLICT DO NOTHING;

DO $$
DECLARE
  v_codigos text;
  v_nombres text;
BEGIN
  SELECT string_agg(DISTINCT t.codigo, ', ') INTO v_codigos
    FROM tmp_software_lab_seed t
   WHERE NOT EXISTS (SELECT 1 FROM horarios.ambientes a WHERE a.codigo = t.codigo);
  SELECT string_agg(DISTINCT t.nombre, ', ') INTO v_nombres
    FROM tmp_software_lab_seed t
   WHERE NOT EXISTS (SELECT 1 FROM horarios.software s
                      WHERE lower(btrim(s.nombre)) = lower(btrim(t.nombre)));
  IF v_codigos IS NOT NULL THEN RAISE NOTICE 'software seed: labs not found: %', v_codigos; END IF;
  IF v_nombres IS NOT NULL THEN RAISE NOTICE 'software seed: software not found: %', v_nombres; END IF;
END $$;


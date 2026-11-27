-- Undo S3. Needs s3_software_seed_data.sql first (temp tables with the seed).
-- 1) Remove the seeded rows that are still exactly as seeded and that no PC
--    state references (their lab installs go with them, ON DELETE CASCADE).
--    Seeded rows edited since, or referenced by a PC, stay.
DELETE FROM horarios.software s
 USING tmp_software_seed t
 WHERE lower(btrim(s.nombre)) = lower(btrim(t.nombre))
   AND s.tipo = t.tipo AND s.categoria = t.categoria
   AND s.licencia = t.licencia AND s.uso = t.uso
   AND s.version IS NULL AND s.notas IS NULL
   AND NOT EXISTS (SELECT 1 FROM horarios.pc_software p WHERE p.software_id = s.id);

-- 2) The old CHECK only fits the old licencia values: fail loudly instead of
--    rewriting anyone's data.
DO $$
DECLARE
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM horarios.software
   WHERE licencia NOT IN ('gratuita', 'mixta', 'paga');
  IF v_n > 0 THEN
    RAISE EXCEPTION 'downgrade 0046: % software row(s) use a licencia outside gratuita/mixta/paga; change them first', v_n;
  END IF;
END $$;

ALTER TABLE horarios.software DROP CONSTRAINT software_licencia_check;
ALTER TABLE horarios.software ADD CONSTRAINT software_licencia_check CHECK (licencia IN
  ('gratuita', 'mixta', 'paga'));
ALTER TABLE horarios.software
  DROP COLUMN tipo, DROP COLUMN categoria, DROP COLUMN version, DROP COLUMN notas;

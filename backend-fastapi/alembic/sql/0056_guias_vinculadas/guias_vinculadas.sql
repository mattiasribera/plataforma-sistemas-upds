-- 0056: guides linked to PC fallas and Soporte categories; guide applied on tickets (B3).

ALTER TABLE horarios.guias
  ADD COLUMN fallas_ids bigint[] NOT NULL DEFAULT '{}',
  ADD COLUMN categorias_soporte text[] NOT NULL DEFAULT '{}';
-- fallas_ids are checked against horarios.fallas_pc by the API (an array cannot carry an FK)
ALTER TABLE horarios.guias ADD CONSTRAINT guias_fallas_ids_check
  CHECK (cardinality(fallas_ids) <= 20);
-- Same list as app/services/categorias.py CATEGORIAS_VALIDAS
ALTER TABLE horarios.guias ADD CONSTRAINT guias_categorias_soporte_check
  CHECK (cardinality(categorias_soporte) <= 8
         AND categorias_soporte <@ ARRAY['Audio/Video', 'Cuentas/Accesos', 'Hardware',
             'Impresión', 'Otros', 'Redes/Conectividad', 'Sistemas académicos',
             'Software']::text[]);
CREATE INDEX guias_fallas_ids_idx ON horarios.guias USING gin (fallas_ids);

ALTER TABLE horarios.atenciones
  ADD COLUMN guia_id bigint REFERENCES horarios.guias(id) ON DELETE SET NULL;
CREATE INDEX atenciones_guia_idx ON horarios.atenciones (guia_id) WHERE guia_id IS NOT NULL;

ALTER TABLE public."Atenciones" ADD COLUMN "GuiaId" bigint NULL;
ALTER TABLE public."Atenciones" ADD CONSTRAINT "FK_Atenciones_Guias_GuiaId"
  FOREIGN KEY ("GuiaId") REFERENCES horarios.guias(id) ON DELETE SET NULL;
CREATE INDEX "IX_Atenciones_GuiaId" ON public."Atenciones" ("GuiaId");

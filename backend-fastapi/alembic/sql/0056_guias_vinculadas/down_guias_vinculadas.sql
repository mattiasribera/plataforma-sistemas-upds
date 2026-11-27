-- 0056 downgrade: drop the guide links of both ticket tables and of the guides.
DROP INDEX public."IX_Atenciones_GuiaId";
ALTER TABLE public."Atenciones" DROP CONSTRAINT "FK_Atenciones_Guias_GuiaId";
ALTER TABLE public."Atenciones" DROP COLUMN "GuiaId";
DROP INDEX horarios.atenciones_guia_idx;
ALTER TABLE horarios.atenciones DROP COLUMN guia_id;
DROP INDEX horarios.guias_fallas_ids_idx;
ALTER TABLE horarios.guias DROP CONSTRAINT guias_categorias_soporte_check;
ALTER TABLE horarios.guias DROP CONSTRAINT guias_fallas_ids_check;
ALTER TABLE horarios.guias DROP COLUMN categorias_soporte, DROP COLUMN fallas_ids;

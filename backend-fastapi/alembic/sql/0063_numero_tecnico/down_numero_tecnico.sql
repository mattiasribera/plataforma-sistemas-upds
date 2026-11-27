DROP TRIGGER trg_atenciones_numero_tecnico ON public."Atenciones";
DROP FUNCTION public.fn_atenciones_numero_tecnico();
ALTER TABLE public."Atenciones" DROP CONSTRAINT "uq_Atenciones_usuario_numero";
ALTER TABLE public."Atenciones" DROP COLUMN "NumeroTecnico";
DROP TABLE public."ContadoresTecnico";

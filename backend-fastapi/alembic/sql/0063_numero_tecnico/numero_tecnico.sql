-- Each técnico's own running ticket number: their 124th ticket is 124.
-- Stored, never renumbered and never reused, even after a delete, so a printed
-- ticket and its barcode keep pointing to the same atención.

CREATE TABLE public."ContadoresTecnico" (
  "UsuarioId" integer PRIMARY KEY REFERENCES public."Usuarios" ("Id") ON DELETE CASCADE,
  "Ultimo"    integer NOT NULL CHECK ("Ultimo" >= 0)
);

ALTER TABLE public."Atenciones" ADD COLUMN "NumeroTecnico" integer;

-- Existing rows: numbered per técnico in creation order (ties by Id).
UPDATE public."Atenciones" a
   SET "NumeroTecnico" = n.numero
  FROM (SELECT "Id",
               row_number() OVER (PARTITION BY "UsuarioId" ORDER BY "CreatedAt", "Id") AS numero
          FROM public."Atenciones") n
 WHERE a."Id" = n."Id";

INSERT INTO public."ContadoresTecnico" ("UsuarioId", "Ultimo")
SELECT "UsuarioId", max("NumeroTecnico") FROM public."Atenciones" GROUP BY "UsuarioId";

ALTER TABLE public."Atenciones" ALTER COLUMN "NumeroTecnico" SET NOT NULL;
ALTER TABLE public."Atenciones"
  ADD CONSTRAINT "uq_Atenciones_usuario_numero" UNIQUE ("UsuarioId", "NumeroTecnico");

-- Every insert path (API, CSV import, lab escalation, sync scripts) takes the next
-- number. The upsert locks the técnico's counter row, so concurrent inserts for the
-- same técnico queue up instead of colliding.
CREATE FUNCTION public.fn_atenciones_numero_tecnico() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public."ContadoresTecnico" AS c ("UsuarioId", "Ultimo")
  VALUES (NEW."UsuarioId", 1)
  ON CONFLICT ("UsuarioId") DO UPDATE SET "Ultimo" = c."Ultimo" + 1
  RETURNING c."Ultimo" INTO NEW."NumeroTecnico";
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_atenciones_numero_tecnico
  BEFORE INSERT ON public."Atenciones"
  FOR EACH ROW EXECUTE FUNCTION public.fn_atenciones_numero_tecnico();

-- S1 (upstream script 44): a shift-close photo lasts 30 days from its upload
-- (it used to expire at the next 12:00). Photos that still exist get 30 days
-- from their report's last change. The downgrade restores the previous body
-- (fn_trg_reporte_foto_0045.sql); extended expiry dates are left as they are.
CREATE OR REPLACE FUNCTION horarios.fn_trg_reporte_foto()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'horarios'
AS $function$
begin
  if new.foto_path is null then
    new.foto_expira := null;
  elsif tg_op = 'INSERT' or new.foto_path is distinct from old.foto_path then
    new.foto_expira := now() + interval '30 days';
  else
    new.foto_expira := old.foto_expira;
  end if;
  return new;
end $function$;

UPDATE horarios.reportes_turno
   SET foto_expira = greatest(foto_expira, coalesce(actualizado_en, creado_en) + interval '30 days')
 WHERE foto_path IS NOT NULL;

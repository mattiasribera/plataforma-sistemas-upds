CREATE OR REPLACE FUNCTION horarios.fn_trg_reporte_foto()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'horarios'
AS $function$
begin
  if new.foto_path is null then
    new.foto_expira := null;
  elsif tg_op = 'INSERT' or new.foto_path is distinct from old.foto_path then
    new.foto_expira := horarios.fn_mediodia_siguiente(now());
  else
    new.foto_expira := old.foto_expira;
  end if;
  return new;
end $function$
;

-- 0062 downgrade: back to (UsuarioId, Mes, Anio, DiaSemana), Mes/Anio taken from the
-- month the row's module starts in.

-- Lossy when two modules with schedules start in the same month: their rows would
-- collide on the month key. Refuse instead of dropping one of them silently.
DO $$
declare
  v_meses text;
begin
  select string_agg(distinct mes, ', ')
    into v_meses
  from (
    select to_char(p."FechaInicio", 'YYYY-MM') as mes
    from public."Horarios" h
    join public."PeriodosModulo" p on p."Id" = h."PeriodoId"
    group by h."UsuarioId", to_char(p."FechaInicio", 'YYYY-MM'), h."DiaSemana"
    having count(*) > 1
  ) choques;
  if v_meses is not null then
    raise exception 'cannot downgrade 0062_horarios_por_modulo: several modules with schedules start in the same month (%), their rows would collide on (UsuarioId, Mes, Anio, DiaSemana)', v_meses;
  end if;
end $$;

ALTER TABLE public."Horarios" ADD COLUMN "Mes" integer;
ALTER TABLE public."Horarios" ADD COLUMN "Anio" integer;
UPDATE public."Horarios" h
SET "Mes" = extract(month FROM p."FechaInicio")::integer,
    "Anio" = extract(year FROM p."FechaInicio")::integer
FROM public."PeriodosModulo" p
WHERE p."Id" = h."PeriodoId";
ALTER TABLE public."Horarios" ALTER COLUMN "Mes" SET NOT NULL;
ALTER TABLE public."Horarios" ALTER COLUMN "Anio" SET NOT NULL;

ALTER TABLE public."Horarios" DROP CONSTRAINT "uq_Horarios_usuario_periodo_dia";
ALTER TABLE public."Horarios"
  ADD CONSTRAINT "uq_Horarios_usuario_mes_anio_dia" UNIQUE ("UsuarioId", "Mes", "Anio", "DiaSemana");
ALTER TABLE public."Horarios" DROP COLUMN "PeriodoId";

DROP TABLE public."PeriodosModulo";

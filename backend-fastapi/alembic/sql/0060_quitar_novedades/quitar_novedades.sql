-- 0060_quitar_novedades: the Novedades feature is removed (never used: 0 rows everywhere).

-- Refuse instead of losing data: both tables must still be empty at upgrade time.
DO $$
begin
  if exists (select 1 from horarios.novedades) then
    raise exception 'horarios.novedades has rows: review them before running 0060_quitar_novedades';
  end if;
  if to_regclass('public."Novedades"') is not null then
    if exists (select 1 from public."Novedades") then
      raise exception 'public."Novedades" has rows: review them before running 0060_quitar_novedades';
    end if;
    drop table public."Novedades";
  end if;
end $$;

-- The "novedad" aviso: its trigger, its rows and its tipo.
DROP TRIGGER trg_novedades_aviso ON horarios.novedades;
DROP FUNCTION horarios.fn_trg_aviso_novedad();
DELETE FROM horarios.avisos WHERE tipo = 'novedad';
ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo = ANY (ARRAY[
  'atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'vencimiento',
  'escalado_soporte', 'devuelto_lab', 'suplencia_solicitada', 'suplencia_resuelta',
  'stock_bajo', 'lab_sin_apertura', 'mantenimiento_vencido', 'cuenta_en_espera']));

-- The permission module (overrides and role defaults first; both also cascade).
DELETE FROM horarios.permisos_usuario WHERE modulo = 'novedades';
DELETE FROM horarios.permisos_rol WHERE modulo = 'novedades';
DELETE FROM horarios.modulos WHERE codigo = 'novedades';

DROP TABLE horarios.novedades;

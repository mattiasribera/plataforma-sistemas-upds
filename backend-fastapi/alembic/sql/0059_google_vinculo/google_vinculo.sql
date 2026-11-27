-- 0059_google_vinculo: stable Google identity per account + the "cuenta en espera" aviso.

-- GoogleSub is the immutable Google account id (ID token `sub`); GoogleEmail is only shown.
ALTER TABLE public."Usuarios"
  ADD COLUMN "GoogleSub" varchar(255) NULL,
  ADD COLUMN "GoogleEmail" varchar(320) NULL;
ALTER TABLE public."Usuarios"
  ADD CONSTRAINT "UQ_Usuarios_GoogleSub" UNIQUE ("GoogleSub");

-- An unknown Google account signed in and waits (Invitado) for an Encargado or the Jefe.
ALTER TABLE horarios.avisos DROP CONSTRAINT avisos_tipo_check;
ALTER TABLE horarios.avisos ADD CONSTRAINT avisos_tipo_check CHECK (tipo = ANY (ARRAY[
  'atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'novedad', 'vencimiento',
  'escalado_soporte', 'devuelto_lab', 'suplencia_solicitada', 'suplencia_resuelta',
  'stock_bajo', 'lab_sin_apertura', 'mantenimiento_vencido', 'cuenta_en_espera']));

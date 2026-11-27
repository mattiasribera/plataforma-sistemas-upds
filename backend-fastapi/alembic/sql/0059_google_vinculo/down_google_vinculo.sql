-- 0059 downgrade: drop the new avisos and the Google columns (the CHECK is restored by avisos_tipo_check_0057.sql).
DELETE FROM horarios.avisos WHERE tipo = 'cuenta_en_espera';
ALTER TABLE public."Usuarios" DROP CONSTRAINT "UQ_Usuarios_GoogleSub";
ALTER TABLE public."Usuarios" DROP COLUMN "GoogleEmail", DROP COLUMN "GoogleSub";

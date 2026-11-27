-- 0060 downgrade: recreate the novedades tables, aviso trigger and permission module
-- (avisos_tipo_check is restored by avisos_tipo_check_0059.sql, run first).

-- As 0025_horarios_novedades_cierre created it.
CREATE TABLE horarios.novedades (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    fecha date DEFAULT ((now() AT TIME ZONE 'America/La_Paz'::text))::date NOT NULL,
    turno text DEFAULT horarios.fn_turno_horario_de(now()) NOT NULL,
    ambiente_id bigint REFERENCES horarios.ambientes(id) ON DELETE SET NULL,
    texto text NOT NULL,
    foto_path text,
    autor_id uuid DEFAULT horarios.fn_usuario_actual()
        REFERENCES horarios.perfiles(id) ON DELETE SET NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT novedades_turno_check
      CHECK ((turno = ANY (ARRAY['M'::text, 'MD'::text, 'T'::text, 'N'::text]))),
    CONSTRAINT novedades_texto_check
      CHECK (((char_length(btrim(texto)) >= 1) AND (char_length(texto) <= 2000)))
);
CREATE INDEX novedades_fecha_idx ON horarios.novedades USING btree (fecha DESC, creado_en DESC);
CREATE INDEX novedades_ambiente_idx ON horarios.novedades USING btree (ambiente_id);

-- As 0040_horarios_avisos created them.
CREATE FUNCTION horarios.fn_trg_aviso_novedad() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'horarios'
    AS $$
declare
  v_lab text;
begin
  select codigo into v_lab from horarios.ambientes where id = new.ambiente_id;
  perform horarios.fn_avisar(
    array(select horarios.fn_perfiles_en_turno()),
    'novedad',
    'Novedad en ' || coalesce(v_lab, 'un laboratorio') || ': ' || left(new.texto, 120),
    '/novedades',
    new.autor_id);
  return null;
end $$;

CREATE TRIGGER trg_novedades_aviso
  AFTER INSERT ON horarios.novedades
  FOR EACH ROW WHEN (new.ambiente_id IS NOT NULL)
  EXECUTE FUNCTION horarios.fn_trg_aviso_novedad();

-- As 0042_horarios_permisos seeded them (no CanViewDashboard layer for this module).
INSERT INTO horarios.modulos (codigo, etiqueta, nivel_maximo, orden) VALUES
  ('novedades', 'Novedades', 'editar', 6);
INSERT INTO horarios.permisos_rol (rol, modulo, nivel) VALUES
  ('admin', 'novedades', 'editar'),
  ('encargado', 'novedades', 'editar'),
  ('auxiliar', 'novedades', 'editar'),
  ('tecnico', 'novedades', 'editar'),
  ('decano', 'novedades', 'ver');

-- Legacy Soporte table as 0016_novedades + 0020_novedad_entregado left it.
CREATE TABLE IF NOT EXISTS public."Novedades" (
    "Id" serial NOT NULL,
    "UsuarioId" integer NOT NULL,
    "AuxiliarNombre" varchar(255) NOT NULL,
    "Tipo" varchar(20) NOT NULL,
    "Descripcion" varchar(2000) NOT NULL,
    "Turno" varchar(20),
    "LaboratorioId" integer,
    "FotoPath" varchar(500),
    "Estado" varchar(20) NOT NULL,
    "FechaRegistro" date NOT NULL,
    "CreatedAt" timestamp with time zone NOT NULL,
    "EntregadoA" varchar(255),
    PRIMARY KEY ("Id"),
    FOREIGN KEY ("UsuarioId") REFERENCES public."Usuarios" ("Id"),
    FOREIGN KEY ("LaboratorioId") REFERENCES public."Laboratorios" ("Id")
);
CREATE INDEX IF NOT EXISTS "IX_Novedades_Tipo" ON public."Novedades" ("Tipo");
CREATE INDEX IF NOT EXISTS "IX_Novedades_UsuarioId" ON public."Novedades" ("UsuarioId");
CREATE INDEX IF NOT EXISTS "IX_Novedades_Estado" ON public."Novedades" ("Estado");
CREATE INDEX IF NOT EXISTS "IX_Novedades_FechaRegistro" ON public."Novedades" ("FechaRegistro");

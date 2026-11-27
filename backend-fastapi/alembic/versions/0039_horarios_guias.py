"""Schema `horarios`: quick guides for frequent problems (auxiliares A3).

- guias: titulo (3-120), problema / symptom (3-500), pasos (ordered text[],
  1-30 non-blank steps of at most 500 chars, checked by fn_pasos_validos),
  categoria = an attention tipo (so the attention form can suggest them),
  tags (at most 10, each 1-30 chars), activo, autor (default the requester),
  creado_en / actualizado_en.
- guia_fotos: photos of a guide on the horarios photo storage (folder `guias`),
  in order; removed with the guide.

The seeded guides are generic starter EXAMPLES, titled "[Ejemplo] ...", for the
encargado to replace with the real procedures; they are not institutional
procedures.

Revision ID: 0039_horarios_guias
Revises: 0038_horarios_lab_checklist
Create Date: 2026-10-11
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0039_horarios_guias"
down_revision: str | None = "0038_horarios_lab_checklist"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TIPOS = (
    "'docente', 'programas', 'preventivo', 'correctivo', 'personal',"
    " 'apertura_lab', 'cierre_lab'"
)

UPGRADE = rf"""
CREATE FUNCTION horarios.fn_pasos_validos(p_pasos text[]) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(cardinality(p_pasos) between 1 and 30
     and not exists (select 1 from unnest(p_pasos) p
                      where p is null or char_length(btrim(p)) = 0
                         or char_length(p) > 500), false);
$$;

CREATE FUNCTION horarios.fn_tags_validos(p_tags text[]) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'horarios'
    AS $$
  select coalesce(cardinality(p_tags) <= 10
     and not exists (select 1 from unnest(p_tags) t
                      where t is null or char_length(btrim(t)) not between 1 and 30),
     false);
$$;

CREATE TABLE horarios.guias (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  titulo text NOT NULL CHECK (char_length(btrim(titulo)) BETWEEN 3 AND 120),
  problema text NOT NULL CHECK (char_length(btrim(problema)) BETWEEN 3 AND 500),
  pasos text[] NOT NULL CHECK (horarios.fn_pasos_validos(pasos)),
  categoria text NOT NULL CHECK (categoria IN ({_TIPOS})),
  tags text[] NOT NULL DEFAULT '{{}}' CHECK (horarios.fn_tags_validos(tags)),
  activo boolean NOT NULL DEFAULT true,
  autor_id uuid DEFAULT horarios.fn_usuario_actual()
    REFERENCES horarios.perfiles(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guias_categoria_idx ON horarios.guias (categoria) WHERE activo;
CREATE TRIGGER trg_guias_actualizado BEFORE UPDATE ON horarios.guias
  FOR EACH ROW EXECUTE FUNCTION horarios.fn_set_actualizado_en();

CREATE TABLE horarios.guia_fotos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guia_id bigint NOT NULL REFERENCES horarios.guias(id) ON DELETE CASCADE,
  foto_path text NOT NULL,
  orden integer NOT NULL DEFAULT 0,
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guia_fotos_guia_idx ON horarios.guia_fotos (guia_id, orden, id);

INSERT INTO horarios.guias (titulo, problema, pasos, categoria, tags, autor_id) VALUES
  ('[Ejemplo] El proyector no muestra imagen',
   'Ejemplo de guía: el docente conecta su laptop y el proyector no muestra nada.',
   ARRAY['Confirma que el proyector esté encendido y la lámpara no parpadee.',
         'Elige la entrada correcta (HDMI o VGA) con el control o el botón Source.',
         'Revisa el cable en los dos extremos; prueba con otro cable si hay.',
         'En la laptop pulsa Windows + P y elige Duplicar.',
         'Si sigue sin imagen, registra la atención y avisa al encargado.'],
   'docente', ARRAY['proyector', 'hdmi', 'ejemplo'], NULL),
  ('[Ejemplo] Una PC no enciende',
   'Ejemplo de guía: la PC no prende o se apaga sola.',
   ARRAY['Revisa que el cable de poder esté conectado a la PC y al tomacorriente.',
         'Revisa el interruptor de la fuente, atrás de la PC.',
         'Prueba otro tomacorriente o el cable de una PC que funcione.',
         'Si no enciende, usa "Reportar falla" en la ficha de la PC.'],
   'correctivo', ARRAY['pc', 'energía', 'ejemplo'], NULL),
  ('[Ejemplo] Una PC no tiene internet',
   'Ejemplo de guía: el navegador no abre páginas en una sola PC.',
   ARRAY['Mira si las otras PCs del laboratorio tienen internet.',
         'Revisa que el cable de red esté conectado y su luz encendida.',
         'Reinicia la PC.',
         'Si solo esa PC falla, registra un correctivo con lo que viste.'],
   'correctivo', ARRAY['red', 'internet', 'ejemplo'], NULL),
  ('[Ejemplo] Un docente pide instalar un programa',
   'Ejemplo de guía: piden un programa que no está en las PCs.',
   ARRAY['Pregunta el nombre exacto, la versión y para qué materia es.',
         'Revisa en Software si ya está en el laboratorio.',
         'Consulta al encargado antes de instalar un programa con licencia.',
         'Instala primero en una PC, prueba que abra y luego en las demás.',
         'Registra la atención de Programas con las PCs donde quedó.'],
   'programas', ARRAY['software', 'instalar', 'ejemplo'], NULL),
  ('[Ejemplo] Cerrar el laboratorio sin olvidos',
   'Ejemplo de guía: qué revisar al cerrar después de la última clase.',
   ARRAY['Recorre el laboratorio buscando objetos olvidados.',
         'Registra lo que encuentres en Objetos perdidos.',
         'Apaga las PCs, el proyector, el aire y las luces.',
         'Cierra ventanas y puerta, y completa el checklist de cierre.'],
   'cierre_lab', ARRAY['cierre', 'objetos', 'ejemplo'], NULL);
"""

DOWNGRADE = r"""
DROP TABLE horarios.guia_fotos;
DROP TABLE horarios.guias;
DROP FUNCTION horarios.fn_tags_validos(text[]);
DROP FUNCTION horarios.fn_pasos_validos(text[]);
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

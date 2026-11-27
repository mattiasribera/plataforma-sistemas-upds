"""Drop the legacy IA leftovers (feature limpieza-ia-tu-sabados).

- Drops "PropuestaIA", "LogIA" and "FeedbackIA" (created by 0008/0009). Nothing
  references them; their own FKs point at "Usuarios" and "Atenciones". Their
  data was backed up outside the repository before this migration.
- Removes the Wilmercito assistant account (matched by email, never by id):
  when no row anywhere references the user or its horarios.perfiles row, both
  are deleted; otherwise the user is left without access (inactive, role
  Invitado, sessions revoked) and its perfil inactive. No-op when absent.

The downgrade recreates the three tables EMPTY with the same structure
(columns, types, defaults, PKs, FKs, sequences). It does not restore the
Wilmercito account: it was only a placeholder for the removed assistant.

Revision ID: 0049_drop_legacy_ia
Revises: 0048_horarios_suplencias
Create Date: 2026-10-14
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0049_drop_legacy_ia"
down_revision: str | None = "0048_horarios_suplencias"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Counts every single-column FK reference to the user and to its perfil (other
# than the perfil's own usuario_id) before deleting; ON DELETE CASCADE children
# count too, so the delete can never take other rows with it.
PURGA_WILMERCITO = """
DO $$
DECLARE
    v_usuario integer;
    v_perfil uuid;
    v_refs bigint := 0;
    v_n bigint;
    r record;
BEGIN
    SELECT "Id" INTO v_usuario FROM public."Usuarios"
     WHERE lower("Email") = 'wilmercito@sistema.upds.edu.bo';
    IF v_usuario IS NULL THEN
        RETURN;
    END IF;
    SELECT id INTO v_perfil FROM horarios.perfiles WHERE usuario_id = v_usuario;

    FOR r IN
        SELECT k.conrelid::regclass AS tabla, a.attname AS columna, k.confrelid AS destino
          FROM pg_constraint k
          JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
         WHERE k.contype = 'f'
           AND array_length(k.conkey, 1) = 1
           AND k.confrelid IN ('public."Usuarios"'::regclass, 'horarios.perfiles'::regclass)
    LOOP
        IF r.destino = 'public."Usuarios"'::regclass THEN
            IF r.tabla = 'horarios.perfiles'::regclass AND r.columna = 'usuario_id' THEN
                CONTINUE;
            END IF;
            EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', r.tabla, r.columna)
               INTO v_n USING v_usuario;
        ELSIF v_perfil IS NOT NULL THEN
            EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', r.tabla, r.columna)
               INTO v_n USING v_perfil;
        ELSE
            v_n := 0;
        END IF;
        v_refs := v_refs + v_n;
    END LOOP;

    IF v_refs = 0 THEN
        DELETE FROM horarios.perfiles WHERE usuario_id = v_usuario;
        DELETE FROM public."Usuarios" WHERE "Id" = v_usuario;
    ELSE
        UPDATE public."Usuarios"
           SET "Activo" = false, "Role" = 'Invitado', "TokenVersion" = "TokenVersion" + 1
         WHERE "Id" = v_usuario;
        UPDATE horarios.perfiles SET activo = false WHERE usuario_id = v_usuario;
    END IF;
END
$$;
"""


def upgrade() -> None:
    op.drop_table("PropuestaIA")
    op.drop_table("LogIA")
    op.drop_table("FeedbackIA")
    op.execute(PURGA_WILMERCITO)


def downgrade() -> None:
    _ = op.create_table(
        "FeedbackIA",
        sa.Column("Id", sa.Integer(), primary_key=True),
        sa.Column("UsuarioId", sa.Integer(), sa.ForeignKey("Usuarios.Id"), nullable=False),
        sa.Column("Pregunta", sa.String(500), nullable=False),
        sa.Column("Respuesta", sa.String(2000), nullable=False),
        sa.Column("Fuente", sa.String(100), nullable=True),
        sa.Column("Puntaje", sa.Integer(), nullable=False),
        sa.Column("Promovido", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("CreatedAt", sa.DateTime(timezone=True), nullable=False),
    )
    _ = op.create_table(
        "LogIA",
        sa.Column("Id", sa.Integer(), primary_key=True),
        sa.Column("UsuarioId", sa.Integer(), sa.ForeignKey("Usuarios.Id"), nullable=False),
        sa.Column("Pregunta", sa.String(500), nullable=False),
        sa.Column("Fuente", sa.String(100), nullable=True),
        sa.Column("Rechazado", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("Ms", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("CreatedAt", sa.DateTime(timezone=True), nullable=False),
    )
    _ = op.create_table(
        "PropuestaIA",
        sa.Column("Id", sa.Integer(), primary_key=True),
        sa.Column("ProponenteId", sa.Integer(), sa.ForeignKey("Usuarios.Id"), nullable=False),
        sa.Column("Tipo", sa.String(50), nullable=False),
        sa.Column("Payload", sa.Text(), nullable=False),
        sa.Column("Estado", sa.String(20), nullable=False, server_default="pendiente"),
        sa.Column("AtencionId", sa.Integer(), sa.ForeignKey("Atenciones.Id"), nullable=True),
        sa.Column("RevisorId", sa.Integer(), sa.ForeignKey("Usuarios.Id"), nullable=True),
        sa.Column("CreatedAt", sa.DateTime(timezone=True), nullable=False),
    )

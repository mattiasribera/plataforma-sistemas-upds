"""Soporte: pending tickets, assignee, priority and the lab escalation link.

- Areas.Criticidad smallint 1-3 (default 2): copied into Atenciones.Prioridad
  when a ticket is created without an explicit priority.
- Atenciones:
  * Estado ('resuelta' | 'pendiente', default 'resuelta'): every existing row
    is a solved log.
  * Solucion becomes nullable; CK_Atenciones_SolucionResuelta keeps it
    mandatory for solved tickets.
  * Prioridad 1-3 (nullable), AsignadoAId (Usuarios), MotivoPendiente
    (repuesto | garantia | visita | otro).
  * ResueltaEn timestamptz + ResueltaPorId (Usuarios): when / by whom it was
    solved. Backfill: FechaRegistro at 12:00 America/La_Paz, ResueltaPorId NULL
    (metrics attribute COALESCE(ResueltaPorId, UsuarioId)).
  * AtencionLabId: unique link to horarios.atenciones (lab ticket escalated to
    Soporte), ON DELETE SET NULL.
  * Partial index on AsignadoAId for the pending inbox.
- Downgrade restores Solucion NOT NULL: it fails loudly while pending rows
  without a solution exist (solve or delete them first).

Revision ID: 0044_soporte_pendientes
Revises: 0043_horarios_vencimientos
Create Date: 2026-10-14
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0044_soporte_pendientes"
down_revision: str | None = "0043_horarios_vencimientos"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UPGRADE = r"""
ALTER TABLE public."Areas"
  ADD COLUMN "Criticidad" smallint NOT NULL DEFAULT 2
    CONSTRAINT "CK_Areas_Criticidad" CHECK ("Criticidad" BETWEEN 1 AND 3);

ALTER TABLE public."Atenciones"
  ADD COLUMN "Estado" varchar(20) NOT NULL DEFAULT 'resuelta'
    CONSTRAINT "CK_Atenciones_Estado" CHECK ("Estado" IN ('resuelta', 'pendiente')),
  ADD COLUMN "Prioridad" smallint
    CONSTRAINT "CK_Atenciones_Prioridad" CHECK ("Prioridad" BETWEEN 1 AND 3),
  ADD COLUMN "AsignadoAId" integer
    CONSTRAINT "FK_Atenciones_AsignadoA" REFERENCES public."Usuarios" ("Id")
    ON DELETE SET NULL,
  ADD COLUMN "MotivoPendiente" varchar(20)
    CONSTRAINT "CK_Atenciones_MotivoPendiente"
    CHECK ("MotivoPendiente" IN ('repuesto', 'garantia', 'visita', 'otro')),
  ADD COLUMN "ResueltaEn" timestamptz,
  ADD COLUMN "ResueltaPorId" integer
    CONSTRAINT "FK_Atenciones_ResueltaPor" REFERENCES public."Usuarios" ("Id")
    ON DELETE SET NULL,
  ADD COLUMN "AtencionLabId" bigint
    CONSTRAINT "UQ_Atenciones_AtencionLabId" UNIQUE
    CONSTRAINT "FK_Atenciones_AtencionLab" REFERENCES horarios.atenciones (id)
    ON DELETE SET NULL;

UPDATE public."Atenciones"
   SET "ResueltaEn" = ("FechaRegistro" + time '12:00') AT TIME ZONE 'America/La_Paz';

ALTER TABLE public."Atenciones" ALTER COLUMN "Solucion" DROP NOT NULL;
ALTER TABLE public."Atenciones" ADD CONSTRAINT "CK_Atenciones_SolucionResuelta"
  CHECK ("Estado" = 'pendiente' OR "Solucion" IS NOT NULL);

CREATE INDEX "IX_Atenciones_AsignadoAId_Pendiente"
  ON public."Atenciones" ("AsignadoAId") WHERE "Estado" = 'pendiente';
"""

DOWNGRADE = r"""
DROP INDEX public."IX_Atenciones_AsignadoAId_Pendiente";
ALTER TABLE public."Atenciones" DROP CONSTRAINT "CK_Atenciones_SolucionResuelta";
ALTER TABLE public."Atenciones" ALTER COLUMN "Solucion" SET NOT NULL;
ALTER TABLE public."Atenciones"
  DROP COLUMN "AtencionLabId",
  DROP COLUMN "ResueltaPorId",
  DROP COLUMN "ResueltaEn",
  DROP COLUMN "MotivoPendiente",
  DROP COLUMN "AsignadoAId",
  DROP COLUMN "Prioridad",
  DROP COLUMN "Estado";
ALTER TABLE public."Areas" DROP COLUMN "Criticidad";
"""


def upgrade() -> None:
    op.execute(UPGRADE)


def downgrade() -> None:
    op.execute(DOWNGRADE)

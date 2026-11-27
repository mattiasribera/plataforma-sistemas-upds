-- Developer actions stay in the audit trail, marked, so the audit screen shows
-- who did them as a developer.
alter table public."AuditoriaCambios"
  add column "EsDeveloper" boolean not null default false;

-- Rows already written by today's developers
update public."AuditoriaCambios" a
   set "EsDeveloper" = true
  from public."Usuarios" u
 where u."Id" = a."UsuarioId" and u."EsDeveloper";

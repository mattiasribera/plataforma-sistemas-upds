#!/bin/sh
# Daily database backup for the prod stack (installed as /usr/local/sbin/upds-backup-db).
# Writes a pg_dump to the VM disk first (always), then copies it to the NAS when
# it is reachable. Keeps 7 daily dumps on both, plus 4 weekly (Sunday) on the NAS.
set -eu
umask 077
LOCAL=/var/backups/upds/db
NAS=/mnt/nas-stupds/respaldos/db
TS=$(date +%Y%m%d-%H%M)
F="soporte_upds-$TS.dump"

mkdir -p "$LOCAL"
docker exec upds-prod-db-1 sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$LOCAL/$F.part"
# A dump that pg_restore cannot list is not a backup.
docker exec -i upds-prod-db-1 pg_restore --list < "$LOCAL/$F.part" > /dev/null
mv "$LOCAL/$F.part" "$LOCAL/$F"
ls -1t "$LOCAL"/*.dump | tail -n +8 | xargs -r rm -f

if ! timeout 60 mkdir -p "$NAS/diarios" "$NAS/semanales" 2>/dev/null; then
  echo "backup $F: VM only (NAS unreachable)" >&2
elif ! { cp "$LOCAL/$F" "$NAS/diarios/$F.part" && mv "$NAS/diarios/$F.part" "$NAS/diarios/$F"; }; then
  echo "backup $F: VM only (copy to the NAS failed)" >&2
else
  if [ "$(TZ=America/La_Paz date +%u)" = 7 ]; then cp "$NAS/diarios/$F" "$NAS/semanales/$F"; fi
  # Rotation on the NAS is best effort: if the share refuses deletes, the dump is
  # still saved and the job must not report the whole backup as failed.
  if ls -1t "$NAS"/diarios/*.dump | tail -n +8 | xargs -r rm -f &&
    { ls -1t "$NAS"/semanales/*.dump 2>/dev/null | tail -n +5 | xargs -r rm -f; }; then
    echo "backup $F: VM + NAS"
  else
    echo "backup $F: VM + NAS (warning: could not delete old dumps on the NAS)" >&2
  fi
fi

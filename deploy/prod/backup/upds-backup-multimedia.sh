#!/bin/sh
# Weekly mirror of the files on the NAS to the VM disk (installed as
# /usr/local/sbin/upds-backup-multimedia). The VM disk lives on another machine
# than the NAS, so a NAS failure does not take both copies. One mirror only:
# rsync transfers just what changed; files deleted or replaced on the NAS are kept
# 30 days under multimedia-borrados/<date>/ in case they were removed by mistake.
set -eu
umask 077
SRC=/mnt/nas-stupds/
DEST=/var/backups/upds/multimedia/
OLD=/var/backups/upds/multimedia-borrados
TS=$(date +%Y%m%d)

timeout 60 ls "$SRC" > /dev/null || { echo "NAS unreachable, mirror skipped" >&2; exit 1; }
mkdir -p "$DEST" "$OLD"
rsync -a --delete --exclude /respaldos/ --backup --backup-dir="$OLD/$TS" "$SRC" "$DEST"
find "$OLD" -mindepth 1 -maxdepth 1 -type d -mtime +30 -exec rm -r {} +
echo "mirror done: $(du -sh "$DEST" | cut -f1)"

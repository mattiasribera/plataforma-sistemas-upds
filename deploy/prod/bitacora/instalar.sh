#!/usr/bin/env bash
# Installs (idempotently) the shared deploy layout /srv/upds and the activity log
# (bitácora) on the production VM. Run as root from a checkout of the repo:
#
#   sudo UPDS_MEMBERS="dev1 dev2" UPDS_OLD_CHECKOUT=/home/<usuario>/upds \
#       deploy/prod/bitacora/instalar.sh [deploy/prod]
#
# It never touches the running containers, the database volume or the NAS mount.
# The secrets are moved (never read) into /srv/upds/shared and the old paths are
# left as symlinks to the new ones.
set -euo pipefail

SRC=${1:-$(cd "$(dirname "$0")/.." && pwd)}
BASE=/srv/upds
GROUP=upds
# Team accounts added to $GROUP, space separated (e.g. UPDS_MEMBERS="dev1 dev2 dev3").
[ -n "${UPDS_MEMBERS:-}" ] || {
	echo "Define UPDS_MEMBERS con las cuentas del equipo (p. ej. UPDS_MEMBERS=\"dev1 dev2\")." >&2
	exit 1
}
read -r -a MEMBERS <<<"$UPDS_MEMBERS"
# Checkout that held the secrets before /srv/upds existed (the deploy user's home).
[ -n "${UPDS_OLD_CHECKOUT:-}" ] || {
	echo "Define UPDS_OLD_CHECKOUT con el clon anterior (p. ej. /home/<usuario>/upds)." >&2
	exit 1
}
OLD_ENV=$UPDS_OLD_CHECKOUT/deploy/prod/.env.prod
OLD_TOKEN=$UPDS_OLD_CHECKOUT/cloudflared/tunnel_token.list

[ "$(id -u)" = 0 ] || {
	echo "Ejecutar como root (sudo)." >&2
	exit 1
}
[ -f "$SRC/desplegar.sh" ] && [ -d "$SRC/bitacora" ] || {
	echo "No encuentro desplegar.sh y bitacora/ en $SRC" >&2
	exit 1
}

say() { printf '== %s\n' "$*"; }

say "grupo $GROUP"
getent group "$GROUP" >/dev/null || groupadd "$GROUP"
for u in "${MEMBERS[@]}"; do
	if id "$u" >/dev/null 2>&1; then usermod -aG "$GROUP" "$u"; fi
done

say "estructura $BASE"
install -d -o root -g "$GROUP" -m 2775 "$BASE" "$BASE/releases"
install -d -o root -g "$GROUP" -m 2750 "$BASE/shared" "$BASE/shared/cloudflared"
install -d -o root -g "$GROUP" -m 2770 "$BASE/bitacora"
[ -e "$BASE/.lock" ] || install -o root -g "$GROUP" -m 664 /dev/null "$BASE/.lock"
if [ ! -e "$BASE/bitacora/despliegues.log" ]; then
	install -o root -g "$GROUP" -m 664 /dev/null "$BASE/bitacora/despliegues.log"
fi
if chattr +a "$BASE/bitacora/despliegues.log" 2>/dev/null; then
	echo "despliegues.log: solo-agregar (chattr +a)"
else
	echo "AVISO: el sistema de archivos no admite chattr +a; despliegues.log queda 664" >&2
fi
install -o root -g "$GROUP" -m 755 "$SRC/desplegar.sh" "$BASE/desplegar.sh"

# Moves a secret into shared/ (content is never read) and leaves a symlink behind.
move_secret() {
	local old=$1 new=$2
	if [ -f "$old" ] && [ ! -L "$old" ]; then
		if [ -e "$new" ]; then
			echo "AVISO: $new ya existe; no muevo $old" >&2
			return 0
		fi
		mv "$old" "$new"
		ln -s "$new" "$old"
		echo "movido: $old -> $new (enlace dejado)"
	fi
	if [ -f "$new" ]; then
		chown root:"$GROUP" "$new"
		chmod 640 "$new"
	fi
}
say "secretos"
move_secret "$OLD_ENV" "$BASE/shared/.env.prod"
move_secret "$OLD_TOKEN" "$BASE/shared/cloudflared/tunnel_token.list"

say "auditd"
if ! command -v auditctl >/dev/null; then
	DEBIAN_FRONTEND=noninteractive apt-get install -y -q auditd >/dev/null
fi
exec_rules=$(
	for bin in /usr/bin/sudo /usr/bin/sudo.ws /usr/bin/sudo-rs /usr/bin/docker; do
		[ -e "$bin" ] && readlink -f "$bin"
	done | sort -u | while read -r real; do
		printf -- '-a always,exit -F arch=b64 -S execve -F path=%s -F auid>=1000 -F auid!=unset -k upds-comandos\n' "$real"
	done
)
rules=$(mktemp)
while IFS= read -r line; do
	if [ "$line" = "@EXEC_RULES@" ]; then
		printf '%s\n' "$exec_rules"
	else
		printf '%s\n' "$line"
	fi
done <"$SRC/bitacora/upds.rules" >"$rules"
install -o root -g root -m 640 "$rules" /etc/audit/rules.d/upds.rules
rm -f "$rules"
systemctl enable --now auditd >/dev/null
augenrules --load
auditctl -l | grep -c 'upds-' | sed 's/^/reglas upds cargadas: /'

say "sudo -> /var/log/sudo.log"
install -o root -g root -m 644 "$SRC/bitacora/30-upds-sudo.conf" /etc/rsyslog.d/30-upds-sudo.conf
rsyslogd -N1 >/dev/null 2>&1 || {
	echo "rsyslog rechaza la configuración; la quito" >&2
	rm -f /etc/rsyslog.d/30-upds-sudo.conf
	exit 1
}
systemctl restart rsyslog

say "eventos de docker"
install -d -o root -g "$GROUP" -m 2750 /var/log/upds
[ -e /var/log/upds/docker-eventos.log ] ||
	install -o root -g "$GROUP" -m 640 /dev/null /var/log/upds/docker-eventos.log
install -o root -g root -m 644 "$SRC/bitacora/upds-docker-eventos.service" \
	/etc/systemd/system/upds-docker-eventos.service
install -o root -g root -m 644 "$SRC/bitacora/upds.logrotate" /etc/logrotate.d/upds
logrotate -d /etc/logrotate.d/upds >/dev/null 2>&1 || {
	echo "logrotate rechaza /etc/logrotate.d/upds" >&2
	exit 1
}
systemctl daemon-reload
systemctl enable upds-docker-eventos.service >/dev/null
systemctl restart upds-docker-eventos.service

say "visor"
install -o root -g root -m 755 "$SRC/bitacora/upds-bitacora" /usr/local/bin/upds-bitacora

if [ ! -f "$BASE/shared/github-deploy/id_ed25519" ]; then
	echo "AVISO: falta la deploy key de GitHub (el repo es privado); creala una vez con: sudo $SRC/configurar-deploy-key.sh" >&2
fi
say "listo"

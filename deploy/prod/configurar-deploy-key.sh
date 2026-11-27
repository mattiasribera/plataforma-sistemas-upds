#!/usr/bin/env bash
# Sets up (idempotently) the read-only GitHub deploy key that desplegar.sh uses
# to fetch the private repo over SSH, for both prod and dev. Run as root once,
# from a checkout of the repo:
#
#   sudo deploy/prod/configurar-deploy-key.sh
#
# It creates /srv/upds/shared/github-deploy (root:upds 2750), an ed25519 key
# without passphrase (root:upds 640, so deployers in group upds can read it)
# and a known_hosts with github.com, written only after its fingerprints match
# the ones GitHub publishes. An existing key is never replaced. It prints the
# command to register the key on GitHub (read-only) and tests access.
set -euo pipefail

GROUP=upds
DIR=/srv/upds/shared/github-deploy
KEY=$DIR/id_ed25519
KH=$DIR/known_hosts
REPO=mattiasribera/Soporte_Tecnico
REMOTE=git@github.com:$REPO.git
# GitHub's published SSH host key fingerprints (same list as deploy/dev/upds-preparar):
# https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
GITHUB_FPS="SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU
SHA256:p2QAMXNIC1TJYWeIOttrVc98/R1BUFWu3/LiyKgUfQM
SHA256:uNiVztksCsDhcc0u9e8BujQXVUpKZIDTMczCvj3tD2s"

[ "$(id -u)" = 0 ] || {
	echo "Ejecutar como root (sudo)." >&2
	exit 1
}
getent group "$GROUP" >/dev/null || {
	echo "Falta el grupo $GROUP: instalá antes deploy/prod/bitacora/instalar.sh" >&2
	exit 1
}
[ -d "$(dirname "$DIR")" ] || {
	echo "Falta $(dirname "$DIR"): instalá antes deploy/prod/bitacora/instalar.sh" >&2
	exit 1
}

say() { printf '== %s\n' "$*"; }

github_fp_ok() { # every fingerprint on stdin is one of GitHub's
	local fp n=0
	while read -r _ fp _; do
		n=$((n + 1))
		printf '%s\n' "$GITHUB_FPS" | grep -qxF "$fp" || return 1
	done
	[ "$n" -gt 0 ]
}

TMP=$(mktemp -d)
trap 'rm -rf -- "$TMP"' EXIT

say "directorio $DIR"
install -d -o root -g "$GROUP" -m 2750 "$DIR"

say "clave"
if [ -f "$KEY" ]; then
	echo "$KEY ya existe; no se reemplaza"
else
	ssh-keygen -q -t ed25519 -N "" -C "upds-vm deploy key" -f "$KEY"
	echo "generada $KEY"
fi
chown root:"$GROUP" "$KEY" "$KEY.pub"
chmod 640 "$KEY"
chmod 644 "$KEY.pub"

say "huellas de github.com"
if [ -s "$KH" ] && ssh-keygen -l -E sha256 -f "$KH" 2>/dev/null | github_fp_ok; then
	echo "$KH ya tiene las huellas publicadas por GitHub"
else
	ssh-keyscan -T 10 -t ed25519,ecdsa,rsa github.com 2>/dev/null >"$TMP/known_hosts" || true
	if [ -s "$TMP/known_hosts" ] && ssh-keygen -l -E sha256 -f "$TMP/known_hosts" | github_fp_ok; then
		install -o root -g "$GROUP" -m 644 "$TMP/known_hosts" "$KH"
		echo "escrito $KH (huellas = las publicadas por GitHub)"
	else
		echo "ERROR: las huellas de github.com no coinciden con las publicadas por GitHub; no se escribe $KH" >&2
		exit 1
	fi
fi
chown root:"$GROUP" "$KH"
chmod 644 "$KH"

say "registrar en GitHub (solo lectura)"
echo "Clave pública:"
echo
cat "$KEY.pub"
echo
echo "Agregala como deploy key de solo lectura (sin --allow-write), desde una máquina con gh autenticado como admin del repo:"
echo "  gh repo deploy-key add $KEY.pub -R $REPO --title \"upds-vm\""
echo "(o en https://github.com/$REPO/settings/keys, sin marcar \"Allow write access\")."

say "prueba de acceso"
# ssh refuses a private key its owner (root) shares with the group: test with a 600 copy.
(umask 077 && cp -- "$KEY" "$TMP/id_ed25519")
if GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="ssh -i '$TMP/id_ed25519' -o IdentitiesOnly=yes -o UserKnownHostsFile='$KH' -o StrictHostKeyChecking=yes -o UpdateHostKeys=no -o BatchMode=yes -o ConnectTimeout=15" \
	git ls-remote --exit-code "$REMOTE" HEAD >/dev/null 2>&1; then
	echo "ok: GitHub acepta la deploy key ($REMOTE)"
else
	echo "pendiente: agregá la key en GitHub (comando de arriba) y volvé a ejecutar este script para probar"
fi

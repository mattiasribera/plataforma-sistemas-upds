#!/usr/bin/env bash
# Installs (idempotently) what developers need to work from their own home on
# the VM: Node.js 24 LTS (NodeSource apt repo, major pinned, same major as CI)
# and the commands `upds-preparar`, `upds-front` and `upds-back` (personal backend
# sandbox, with its compose file in /usr/local/share/upds) and the team work
# guide (/usr/local/share/upds/GUIA.md -> /srv/upds/shared/guias/GUIA.md, linked as ~/GUIA-UPDS.md in the home of
# every member of group upds and in /etc/skel). Run as root from a checkout:
#
#   sudo deploy/dev/instalar-trabajo.sh [repo-root]
#
# It does not touch any stack (production or development), /srv, the NAS or the
# tunnel; in homes it only adds the ~/GUIA-UPDS.md symlink. Sandboxes need no sudo rule: their users are already in
# the `docker` group, and each one starts its own with `upds-back`.
set -euo pipefail

SRC=${1:-$(cd "$(dirname "$0")/../.." && pwd)}
NODE_MAJOR=24
# NodeSource repository signing key (https://github.com/nodesource/distributions)
NODESOURCE_FPR=6F71F525282841EEDAF851B42F59B5F99B1BE0B4
KEYRING=/usr/share/keyrings/nodesource.gpg
TEAM_GROUP=upds # same team group as deploy/dev/instalar.sh

[ "$(id -u)" = 0 ] || { echo "Ejecutar como root (sudo)." >&2; exit 1; }
for f in upds-preparar upds-front upds-back sandbox.compose.yml; do
	[ -f "$SRC/deploy/dev/$f" ] || {
		echo "No encuentro deploy/dev/$f en $SRC" >&2
		exit 1
	}
done
command -v docker >/dev/null || echo "AVISO: no hay docker; upds-back no funcionará" >&2

say() { printf '== %s\n' "$*"; }

say "Node.js $NODE_MAJOR (NodeSource)"
if ! [ -s "$KEYRING" ]; then
	tmp=$(mktemp -d)
	curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key -o "$tmp/key.asc"
	fpr=$(gpg --show-keys --with-colons "$tmp/key.asc" 2>/dev/null | awk -F: '/^fpr/{print $10; exit}')
	if [ "$fpr" != "$NODESOURCE_FPR" ]; then
		echo "La clave de NodeSource tiene huella '$fpr', se esperaba $NODESOURCE_FPR" >&2
		rm -rf "$tmp"
		exit 1
	fi
	gpg --dearmor <"$tmp/key.asc" >"$tmp/key.gpg"
	install -o root -g root -m 644 "$tmp/key.gpg" "$KEYRING"
	rm -rf "$tmp"
fi
cat >/etc/apt/sources.list.d/nodesource.sources <<EOF
Types: deb
URIs: https://deb.nodesource.com/node_$NODE_MAJOR.x
Suites: nodistro
Components: main
Architectures: $(dpkg --print-architecture)
Signed-By: $KEYRING
EOF
# Prefer NodeSource's nodejs over Ubuntu's (22.22.1 is below Angular 22's minimum).
cat >/etc/apt/preferences.d/nodesource <<EOF
Package: nodejs
Pin: origin deb.nodesource.com
Pin-Priority: 600
EOF
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs >/dev/null
echo "node $(node -v), npm $(npm -v)"

say "comandos"
install -o root -g root -m 755 "$SRC/deploy/dev/upds-preparar" /usr/local/bin/upds-preparar
install -o root -g root -m 755 "$SRC/deploy/dev/upds-front" /usr/local/bin/upds-front
install -o root -g root -m 755 "$SRC/deploy/dev/upds-back" /usr/local/bin/upds-back
install -d -o root -g root -m 755 /usr/local/share/upds
install -o root -g root -m 644 "$SRC/deploy/dev/sandbox.compose.yml" /usr/local/share/upds/sandbox.compose.yml

say "guía de trabajo (~/GUIA-UPDS.md)"
GUIA=/usr/local/share/upds/GUIA.md
# The guide is no longer in the repo: it lives in the team folder on the VM.
ln -sfn /srv/upds/shared/guias/GUIA.md "$GUIA"
# link_guide DIR OWNER: DIR/GUIA-UPDS.md -> $GUIA. Never replaces a regular
# file (or a symlink elsewhere) that someone created.
link_guide() {
	local dest=$1/GUIA-UPDS.md
	if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$GUIA" ]; then
		return 0
	elif [ -e "$dest" ] || [ -L "$dest" ]; then
		echo "AVISO: $dest ya existe y no es el enlace a $GUIA; no lo toco" >&2
		return 0
	fi
	ln -s "$GUIA" "$dest"
	chown -h "$2" "$dest"
	echo "  $dest"
}
link_guide /etc/skel root:root
if members=$(getent group "$TEAM_GROUP" | cut -d: -f4) && [ -n "$members" ]; then
	for u in ${members//,/ }; do
		home=$(getent passwd "$u" | cut -d: -f6)
		if [ -n "$home" ] && [ -d "$home" ]; then
			link_guide "$home" "$u:$(id -gn "$u")"
		else
			echo "AVISO: $u no tiene home; sin guía" >&2
		fi
	done
else
	echo "AVISO: el grupo $TEAM_GROUP no existe o no tiene miembros; la guía solo queda en /etc/skel" >&2
fi

say "listo (cada persona: lee ~/GUIA-UPDS.md; upds-preparar, luego upds-front; para cambios de backend: upds-back)"

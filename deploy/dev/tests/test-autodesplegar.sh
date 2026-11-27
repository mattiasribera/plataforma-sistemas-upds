#!/usr/bin/env bash
# Decision-logic tests for deploy/dev/upds-dev-autodesplegar. Plain bash, no
# VM needed: git, the deploy script and every path are stubbed through PATH
# and the UPDS_* overrides the script honors.
#
#   deploy/dev/tests/test-autodesplegar.sh
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
SCRIPT=$HERE/../upds-dev-autodesplegar
DESPLEGAR_REAL=$HERE/../../prod/desplegar.sh
SHA_A=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
SHA_B=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
SHA_C=cccccccccccccccccccccccccccccccccccccccc
GUARDED=(deploy/dev/docker-compose.yml backend-fastapi/Dockerfile frontend-angular/Dockerfile)

PASSED=0
FAILED=0
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT

# Writes the guarded files of commit $1 (identical for every sha by default).
make_tree() {
	local f
	for f in "${GUARDED[@]}"; do
		mkdir -p "$(dirname "$WORK/case/trees/$1/$f")"
		printf 'contents of %s\n' "$f" >"$WORK/case/trees/$1/$f"
	done
}

# Fresh base with `current` -> a release of $1 (empty: no release yet).
setup() {
	rm -rf -- "$WORK/case"
	mkdir -p "$WORK/case/base/releases" "$WORK/case/bin" "$WORK/case/key"
	BASE=$WORK/case/base
	CALLS=$WORK/case/calls
	: >"$CALLS"
	: >"$BASE/.lock"
	: >"$WORK/case/key/id_ed25519"
	: >"$WORK/case/key/known_hosts"
	make_tree "$SHA_A"
	make_tree "$SHA_B"
	make_tree "$SHA_C"
	if [ -n "${1:-}" ]; then
		local rel=20261020-120000-${1:0:7}
		mkdir -p "$BASE/releases/$rel"
		cp -r "$WORK/case/trees/$1/." "$BASE/releases/$rel/"
		printf 'sha=%s\nref=develop\n' "$1" >"$BASE/releases/$rel/.despliegue"
		ln -s "releases/$rel" "$BASE/current"
	fi
	# git stub: ls-remote answers $FAKE_REMOTE (FAKE_GIT_FAIL=1 fails);
	# `show <sha>:<path>` reads trees/<sha>/<path>.
	cat >"$WORK/case/bin/git" <<STUB
#!/usr/bin/env bash
[ "\${FAKE_GIT_FAIL:-0}" = 1 ] && exit 128
[ "\$1" = -C ] && shift 2
case \$1 in
ls-remote) printf '%s\trefs/heads/develop\n' "\$FAKE_REMOTE" ;;
init) mkdir -p "\${@: -1}" ;;
fetch) [ "\${FAKE_FETCH_FAIL:-0}" = 1 ] && exit 128; exit 0 ;;
show) f="$WORK/case/trees/\${2%%:*}/\${2#*:}"; [ -f "\$f" ] && cat "\$f" ;;
*) exit 2 ;;
esac
STUB
	# deploy stub: records its arguments and UPDS_BASE, then behaves per FAKE_DEPLOY.
	cat >"$WORK/case/desplegar" <<STUB
#!/usr/bin/env bash
if [ "\$*" = "--entorno dev --revisar" ]; then
	echo "Revisión de dev (no se cambia nada)"
	exit "\${FAKE_REVISAR_RC:-0}"
fi
printf '%s\n' "\$*" >>"$CALLS"
printf '%s\n' "\${UPDS_BASE-unset}" >"$WORK/case/upds_base"
case \${FAKE_DEPLOY:-ok} in
ok) echo "Desplegando x en dev como r"; exit 0 ;;
fail) echo "Desplegando x en dev como r"; echo "ERROR: boom" >&2; exit 1 ;;
prestart) echo "ERROR: no se puede leer la deploy key" >&2; exit 1 ;;
busy) echo "Hay otro despliegue en curso. Esperá a que termine (ver upds-bitacora 1)." >&2; exit 1 ;;
esac
STUB
	chmod +x "$WORK/case/bin/git" "$WORK/case/desplegar"
}

run() {
	OUT=$(PATH="$WORK/case/bin:$PATH" \
		UPDS_AUTO_BASE="$BASE" \
		UPDS_AUTO_DESPLEGAR="$WORK/case/desplegar" \
		UPDS_DEPLOY_KEY="$WORK/case/key/id_ed25519" \
		UPDS_DEPLOY_KNOWN_HOSTS="$WORK/case/key/known_hosts" \
		"$SCRIPT" "$@" 2>&1)
	RC=$?
}

check() {
	local name=$1
	shift
	if "$@"; then
		PASSED=$((PASSED + 1))
		echo "ok   - $name"
	else
		FAILED=$((FAILED + 1))
		echo "FAIL - $name (rc=$RC)"
		printf '%s\n' "$OUT" | sed 's/^/       | /'
	fi
}

STATE() { printf '%s\n' "$BASE/.autodespliegue-fallido"; }
state_get() { sed -n "s/^$1=//p" "$(STATE)" 2>/dev/null; }
# Moves the recorded last attempt $1 seconds into the past.
age_state() {
	local t
	t=$(state_get ultimo)
	sed -i "s/^ultimo=.*/ultimo=$((t - $1))/" "$(STATE)"
}

no_deploy() { [ ! -s "$CALLS" ]; }
deployed() { [ "$(tail -n 1 "$CALLS")" = "--entorno dev $1" ]; }
deploy_count() { [ "$(wc -l <"$CALLS")" = "$1" ]; }
state_is() { [ "$(state_get sha)" = "$1" ] && [ "$(state_get intentos)" = "$2" ] && [ "$(state_get motivo)" = "$3" ]; }
no_state() { [ ! -e "$(STATE)" ]; }
rc_is() { [ "$RC" = "$1" ]; }
out_has() { printf '%s\n' "$OUT" | grep -qF -- "$1"; }
no_tmp_left() { ! ls "$BASE"/.autodespliegue-fallido.* >/dev/null 2>&1; }

# 1. develop unchanged: nothing deployed, exit 0.
setup "$SHA_A"
FAKE_REMOTE=$SHA_A run
check "unchanged: exit 0" rc_is 0
check "unchanged: no deploy" no_deploy

# 2. Current SHA known only from the release name (sha7 suffix).
setup "$SHA_A"
rm "$BASE"/releases/*/.despliegue
FAKE_REMOTE=$SHA_A run
check "unchanged, .despliegue missing: sha7 fallback, no deploy" no_deploy
setup "$SHA_A"
printf 'sha=garbage\n' >"$BASE"/releases/*/.despliegue
FAKE_REMOTE=$SHA_A run
check "unchanged, .despliegue malformed: sha7 fallback, no deploy" no_deploy
FAKE_REMOTE=$SHA_B run
check "malformed .despliegue, new sha: deploys" deployed "$SHA_B"

# 3. New SHA: deploys exactly that commit to dev, without UPDS_BASE.
setup "$SHA_A"
FAKE_REMOTE=$SHA_B UPDS_BASE=/srv/upds run
check "new sha: exit 0" rc_is 0
check "new sha: deploys --entorno dev <sha>" deployed "$SHA_B"
check "new sha: no failure recorded" no_state
check "new sha: UPDS_BASE stripped before desplegar" [ "$(cat "$WORK/case/upds_base")" = unset ]

# 4. Compose guard: changed compose file blocks the deploy.
setup "$SHA_A"
echo "privileged: true" >>"$WORK/case/trees/$SHA_B/deploy/dev/docker-compose.yml"
FAKE_REMOTE=$SHA_B run
check "compose changed: exit 1" rc_is 1
check "compose changed: no deploy" no_deploy
check "compose changed: manual deploy message" out_has "upds-desplegar --entorno dev"
check "compose changed: sha recorded as compose" state_is "$SHA_B" 0 compose
FAKE_REMOTE=$SHA_B run
check "compose changed again: exit 1" rc_is 1
check "compose changed again: no deploy" no_deploy
FAKE_REMOTE=$SHA_C run
check "compose blocked, develop moved: deploys" deployed "$SHA_C"
check "compose blocked, develop moved + ok: state cleared" no_state

# 5. Compose guard: a Dockerfile change, a removed file, no current release.
setup "$SHA_A"
echo "USER root" >>"$WORK/case/trees/$SHA_B/backend-fastapi/Dockerfile"
FAKE_REMOTE=$SHA_B run
check "Dockerfile changed: blocked" no_deploy
setup "$SHA_A"
rm "$WORK/case/trees/$SHA_B/frontend-angular/Dockerfile"
FAKE_REMOTE=$SHA_B run
check "guarded file removed: blocked" no_deploy
setup ""
FAKE_REMOTE=$SHA_B run
check "no current release: blocked (manual first deploy)" no_deploy
check "no current release: exit 1" rc_is 1
setup "$SHA_A"
FAKE_REMOTE=$SHA_B FAKE_FETCH_FAIL=1 run
check "candidate fetch fails: exit 1" rc_is 1
check "candidate fetch fails: no deploy, nothing recorded" eval 'no_deploy && no_state'

# 6. Retry with cooldown, then give up.
setup "$SHA_A"
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=fail run
check "failed deploy: exit 1" rc_is 1
check "failed deploy: attempt 1 recorded" state_is "$SHA_B" 1 deploy
check "failed deploy: no temp file left in base" no_tmp_left
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=fail run
check "cooldown: exit 0" rc_is 0
check "cooldown: no new attempt" deploy_count 1
age_state 1700
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=fail run
check "still in cooldown at 28 min: no new attempt" deploy_count 1
age_state 200
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=fail run
check "after 30 min: retried, exit 1" rc_is 1
check "after 30 min: attempt 2 recorded" state_is "$SHA_B" 2 deploy
age_state 1900
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=fail run
check "third attempt recorded" state_is "$SHA_B" 3 deploy
age_state 99999
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=fail run
check "gave up: exit 1" rc_is 1
check "gave up: no fourth attempt" deploy_count 3
FAKE_REMOTE=$SHA_C run
check "gave up, develop moved: deploys new sha" deployed "$SHA_C"
check "gave up, develop moved + ok: state cleared" no_state

# 7. A retry that succeeds clears the state.
setup "$SHA_A"
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=fail run
age_state 1900
FAKE_REMOTE=$SHA_B run
check "retry ok: state cleared" no_state

# 8. Up to date clears a stale failure (e.g. after a manual deploy).
setup "$SHA_B"
printf 'sha=%s\nintentos=3\nultimo=0\nmotivo=deploy\n' "$SHA_B" >"$(STATE)"
FAKE_REMOTE=$SHA_B run
check "up to date: stale failure cleared" no_state

# 9. Lock held by another deploy: skipped cleanly.
setup "$SHA_A"
exec 8>>"$BASE/.lock"
flock 8
FAKE_REMOTE=$SHA_B run
exec 8>&-
check "lock held: exit 0" rc_is 0
check "lock held: no deploy" no_deploy

# 10. Lock taken between the check and the deploy: not a failure of the SHA.
setup "$SHA_A"
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=busy run
check "lock race: exit 0" rc_is 0
check "lock race: no failure recorded" no_state

# 11. Fails before desplegar.sh starts: exit 1, not recorded.
setup "$SHA_A"
FAKE_REMOTE=$SHA_B FAKE_DEPLOY=prestart run
check "pre-start failure: exit 1" rc_is 1
check "pre-start failure: not recorded" no_state

# 12. Any target other than dev is refused.
setup "$SHA_A"
FAKE_REMOTE=$SHA_B run --entorno prod
check "--entorno prod: exit 2" rc_is 2
check "--entorno prod: no deploy" no_deploy
FAKE_REMOTE=$SHA_B run --entorno=prod
check "--entorno=prod: exit 2" rc_is 2
FAKE_REMOTE=$SHA_B run --entorno dev
check "--entorno dev: accepted" deployed "$SHA_B"

# 13. GitHub unreachable: exit 1, nothing deployed, nothing recorded.
setup "$SHA_A"
FAKE_REMOTE=$SHA_B FAKE_GIT_FAIL=1 run
check "github down: exit 1" rc_is 1
check "github down: no deploy" no_deploy
check "github down: no failure recorded" no_state

# 14. --revisar reports, runs desplegar.sh's own check, changes nothing.
setup "$SHA_A"
printf 'sha=%s\nintentos=2\nultimo=0\nmotivo=deploy\n' "$SHA_C" >"$(STATE)"
FAKE_REMOTE=$SHA_B run --revisar
check "--revisar: exit 0" rc_is 0
check "--revisar: no deploy" no_deploy
check "--revisar: shows remote sha" out_has "$SHA_B"
check "--revisar: shows current sha" out_has "$SHA_A"
check "--revisar: shows failed sha" out_has "$SHA_C"
check "--revisar: runs desplegar.sh --revisar" out_has "Revisión de dev"
check "--revisar: failure file untouched" state_is "$SHA_C" 2 deploy
FAKE_REMOTE=$SHA_B FAKE_REVISAR_RC=1 run --revisar
check "--revisar: desplegar.sh check fails -> exit 1" rc_is 1

# 15. The strings matched in desplegar.sh's output still exist there.
check "desplegar.sh prints 'Desplegando ' at line start" grep -q '^[[:space:]]*echo "Desplegando ' "$DESPLEGAR_REAL"
check "desplegar.sh prints 'otro despliegue en curso'" grep -qF 'otro despliegue en curso' "$DESPLEGAR_REAL"

# 16. The unit must not filter openat2: GNU tar extracts releases with it and
# RestrictSUIDSGID makes it fail with ENOSYS ("Cannot open: Function not
# implemented"), which broke the first deploy on the VM.
UNIT=$HERE/../upds-dev-autodesplegar.service
check "unit does not set RestrictSUIDSGID" sh -c '! grep -qE "^[[:space:]]*RestrictSUIDSGID=(yes|true|1|on)" "$1"' _ "$UNIT"

echo
echo "$PASSED passed, $FAILED failed"
[ "$FAILED" = 0 ]

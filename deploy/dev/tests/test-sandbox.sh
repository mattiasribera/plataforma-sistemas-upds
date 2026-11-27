#!/usr/bin/env bash
# Conditions are single-quoted on purpose: check() evals them later.
# shellcheck disable=SC2016,SC2034
# Tests for `upds-back --actualizar` and `upds-front --host`. Plain bash, no VM
# needed: real git repositories in a temp dir; docker, curl, ss and ng are
# stubbed through PATH and the UPDS_* / XDG_* overrides the scripts honor.
#
#   deploy/dev/tests/test-sandbox.sh
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
BACK_SCRIPT=$HERE/../upds-back
FRONT_SCRIPT=$HERE/../upds-front

PASSED=0
FAILED=0
WORK=$(mktemp -d)
trap 'rm -rf -- "$WORK"' EXIT

g() { git -c user.name=t -c user.email=t@t -c init.defaultBranch=develop "$@"; }

# Fresh case: origin (bare) with develop, a clone in $DEST, stubbed tools.
setup() {
	rm -rf -- "$WORK/case"
	mkdir -p "$WORK/case/bin" "$WORK/case/seed"
	C=$WORK/case
	CALLS=$C/calls
	: >"$CALLS"
	(
		cd "$C/seed" || exit 1
		g init -q
		mkdir -p backend-fastapi/alembic/versions frontend-angular
		: >backend-fastapi/requirements.txt
		: >backend-fastapi/alembic.ini
		echo 0001 >backend-fastapi/alembic/versions/0001_base.py
		echo '{}' >frontend-angular/package-lock.json
		g add -A && g commit -qm base
	)
	g clone -q --bare "$C/seed" "$C/origin.git"
	g clone -q "$C/origin.git" "$C/dest"
	DEST=$C/dest
	: >"$C/compose.yml"
	# docker: `info` ok; `compose ps` says the api runs; everything else logged.
	cat >"$C/bin/docker" <<EOF
#!/usr/bin/env bash
echo "docker \$*" >>"$CALLS"
case "\$*" in *" ps --status running"*) echo cid ;; esac
exit 0
EOF
	cat >"$C/bin/curl" <<'EOF'
#!/usr/bin/env bash
case "$*" in *"%{http_code}"*) printf 200 ;; *) echo '{"db": "up"}' ;; esac
EOF
	printf '#!/usr/bin/env bash\nexit 0\n' >"$C/bin/ss"
	chmod +x "$C/bin/"*
}

# Pushes a commit to origin/develop that runs "$@" in a scratch clone.
push_upstream() {
	rm -rf -- "$C/up"
	g clone -q "$C/origin.git" "$C/up"
	(cd "$C/up" && "$@" && g add -A && g commit -qm upstream && g push -q origin develop)
}

run_back() {
	OUT=$(cd "$C" && PATH="$C/bin:$PATH" UPDS_REPO_DIR="$DEST" UPDS_SANDBOX_COMPOSE="$C/compose.yml" \
		XDG_CONFIG_HOME="$C/conf" XDG_DATA_HOME="$C/data" "$BACK_SCRIPT" "$@" 2>&1)
	CODE=$?
}

check() { # $1 name, $2 condition (evaluated)
	if eval "$2"; then
		PASSED=$((PASSED + 1))
	else
		FAILED=$((FAILED + 1))
		printf 'FAIL: %s\n  condition: %s\n  exit: %s\n  output:\n%s\n' "$1" "$2" "${CODE:-}" "${OUT:-}"
	fi
}

# 1. From a feature branch: ends on develop at origin's tip and starts the sandbox.
setup
(cd "$DEST" && g checkout -qb feat/x)
push_upstream sh -c 'echo x >nuevo.txt'
run_back --actualizar
check "actualizar exits 0" '[ "$CODE" = 0 ]'
check "actualizar switches to develop" '[ "$(git -C "$DEST" branch --show-current)" = develop ]'
check "actualizar fast-forwards to origin/develop" \
	'[ "$(git -C "$DEST" rev-parse HEAD)" = "$(git -C "$C/origin.git" rev-parse develop)" ]'
check "actualizar starts the sandbox" 'grep -q "up -d --build --remove-orphans" "$CALLS"'
check "actualizar reports the branch change" 'grep -q "feat/x -> develop" <<<"$OUT"'
check "no migration: api not restarted" '! grep -q "restart api" "$CALLS"'

# 2. Uncommitted changes: refuses and touches nothing.
setup
(cd "$DEST" && g checkout -qb feat/y && echo dirty >>backend-fastapi/requirements.txt)
run_back --actualizar
check "dirty clone exits 1" '[ "$CODE" = 1 ]'
check "dirty clone says why" 'grep -q "cambios sin commitear" <<<"$OUT"'
check "dirty clone keeps the branch" '[ "$(git -C "$DEST" branch --show-current)" = feat/y ]'
check "dirty clone starts nothing" '! grep -q "compose" "$CALLS"'

# 3. Local develop diverged from origin: refuses, keeps local commits.
setup
(cd "$DEST" && echo local >local.txt && g add -A && g commit -qm local)
push_upstream sh -c 'echo up >up.txt'
local_sha=$(git -C "$DEST" rev-parse HEAD)
run_back --actualizar
check "diverged develop exits 1" '[ "$CODE" = 1 ]'
check "diverged develop says why" 'grep -q "no lo toco" <<<"$OUT"'
check "diverged develop keeps local commit" '[ "$(git -C "$DEST" rev-parse HEAD)" = "$local_sha" ]'

# 4. New migration upstream: listed, and the api restarts so alembic runs.
setup
push_upstream sh -c 'echo 0002 >backend-fastapi/alembic/versions/0002_new.py'
run_back --actualizar
check "new migration exits 0" '[ "$CODE" = 0 ]'
check "new migration is listed" 'grep -q "0002_new.py" <<<"$OUT"'
check "new migration restarts the api" 'grep -q "restart api" "$CALLS"'

# 5. Frontend lockfile changed upstream: warns to run npm ci.
setup
push_upstream sh -c 'echo "{\"a\":1}" >frontend-angular/package-lock.json'
run_back --actualizar
check "lockfile change exits 0" '[ "$CODE" = 0 ]'
check "lockfile change warns npm ci" 'grep -q "npm ci" <<<"$OUT"'

# 6. Migration only on the branch being left: warns about --desde-dev.
setup
(cd "$DEST" && g checkout -qb feat/m && echo 9 >backend-fastapi/alembic/versions/0009_rama.py && g add -A && g commit -qm m)
run_back --actualizar
check "left-branch migration exits 0" '[ "$CODE" = 0 ]'
check "left-branch migration warns" 'grep -q "0009_rama.py" <<<"$OUT" && grep -q -- "--desde-dev" <<<"$OUT"'

# 7. Plain upds-back (previous behavior): no git changes, sandbox started.
setup
(cd "$DEST" && g checkout -qb feat/z)
push_upstream sh -c 'echo x >nuevo.txt'
before=$(git -C "$DEST" rev-parse HEAD)
run_back
check "plain upds-back exits 0" '[ "$CODE" = 0 ]'
check "plain upds-back keeps the branch" '[ "$(git -C "$DEST" branch --show-current)" = feat/z ]'
check "plain upds-back keeps HEAD" '[ "$(git -C "$DEST" rev-parse HEAD)" = "$before" ]'
check "plain upds-back starts the sandbox" 'grep -q "up -d --build --remove-orphans" "$CALLS"'

# ------------------------------------------------------------- upds-front
setup_front() {
	setup
	FRONT=$DEST/frontend-angular
	mkdir -p "$FRONT/node_modules/.bin"
	echo '{}' >"$FRONT/package.json"
	printf '{"/api":{"target":"http://192.0.2.10:4214"}}\n' >"$FRONT/proxy.dev.conf.json"
	printf '#!/usr/bin/env bash\necho "ng $*" >>"%s"\n' "$CALLS" >"$FRONT/node_modules/.bin/ng"
	chmod +x "$FRONT/node_modules/.bin/ng"
}
run_front() {
	OUT=$(PATH="$C/bin:$PATH" UPDS_REPO_DIR="$DEST" XDG_CONFIG_HOME="$C/conf" "$FRONT_SCRIPT" "$@" 2>&1)
	CODE=$?
}

# 8. Default host stays 127.0.0.1 (previous behavior).
setup_front
run_front --puerto 4299
check "front default exits 0" '[ "$CODE" = 0 ]'
check "front default binds 127.0.0.1" 'grep -q -- "--host 127.0.0.1 --port 4299" "$CALLS"'
check "front default prints localhost" 'grep -q "http://localhost:4299" <<<"$OUT"'

# 9. --host IP binds there and prints that URL.
setup_front
run_front --puerto 4299 --host 192.0.2.10
check "front --host exits 0" '[ "$CODE" = 0 ]'
check "front --host binds the IP" 'grep -q -- "--host 192.0.2.10 --port 4299" "$CALLS"'
check "front --host prints the IP URL" 'grep -q "http://192.0.2.10:4299" <<<"$OUT"'

# 10. --host with something that is not an IPv4: rejected, ng never runs.
setup_front
run_front --puerto 4299 --host '0.0.0.0;id'
check "front bad host exits 2" '[ "$CODE" = 2 ]'
check "front bad host says why" 'grep -q "Host inválido" <<<"$OUT"'
check "front bad host never starts ng" '! grep -q "^ng " "$CALLS"'

echo "passed=$PASSED failed=$FAILED"
[ "$FAILED" = 0 ]

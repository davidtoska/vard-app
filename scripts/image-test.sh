#!/usr/bin/env bash
# Builds the image of a start app made with this checkout, and runs it as docs/production.md says:
# with its two volumes, from nothing to a backup that is put back. Needs Docker.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
image="vard-image-test-$$"
volume="$image-data"
clean() {
  docker rm -f "$image" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
  sudo rm -rf "$work" 2>/dev/null || rm -rf "$work"
}
trap clean EXIT
say() { echo "--- $*"; }
fail() { echo "FAIL: $*" >&2; docker logs "$image" >&2 2>/dev/null || true; exit 1; }

say "a start app, with vard-app as it is here"
(cd "$root" && pnpm build && npm pack --ignore-scripts --pack-destination "$work" >/dev/null)
mv "$work"/vard-app-*.tgz "$work/vard-app.tgz"
app="$work/shop"
mkdir "$app"
(cd "$app" && node "$root/dist/src/bin.js" new .)
mv "$work/vard-app.tgz" "$app/"
cd "$app"
sed -i 's#"vard-app": "[^"]*"#"vard-app": "file:./vard-app.tgz"#' package.json
sed -i 's#^COPY package.json package-lock.json ./#COPY package.json package-lock.json vard-app.tgz ./#' Dockerfile
npm install --no-audit --no-fund
npm run gen
id="$(node -p 'require("./vard.json").service.id')"

say "the image"
docker build --tag "$image" .
[ "$(docker run --rm "$image" id -un)" = node ] || fail "it does not run as node"
docker run --rm "$image" sh -c '! touch /app/x 2>/dev/null' || fail "the server can write in its code"
docker run --rm "$image" sh -c '! test -e node_modules/vard-app' || fail "vard-app is in the image"

say "the trial, without variables or volumes"
docker run --rm "$image" node gen/ops.ts trial

say "no start without a folder for backups"
code=0
docker run --rm -e PUBLIC_URL=http://localhost:3000 "$image" 2> "$work/said" || code=$?
[ "$code" = 78 ] && grep -q "BACKUP_DIR is not set" "$work/said" || fail "it ended with $code: $(cat "$work/said")"

mkdir "$work/backups"
sudo chown 1000:1000 "$work/backups"
run=(-e PUBLIC_URL=http://localhost:3000 -e BACKUP_DIR=/backups -v "$volume:/data" -v "$work/backups:/backups")
say "no start without a database"
code=0
docker run --rm "${run[@]}" "$image" 2> "$work/said" || code=$?
[ "$code" = 78 ] && grep -q "There is no database" "$work/said" || fail "it ended with $code: $(cat "$work/said")"

start() {
  docker run -d --name "$image" --stop-timeout 30 -p 127.0.0.1:3199:3000 "${run[@]}" "$image" >/dev/null
  for _ in $(seq 60); do
    curl -fs http://127.0.0.1:3199/health/ready >/dev/null && return
    sleep 0.5
  done
  fail "it did not become ready"
}
stop() {
  docker stop --time 30 "$image" >/dev/null
  code="$(docker inspect -f '{{.State.ExitCode}}' "$image")"
  [ "$code" = 0 ] || fail "it ended with $code when it was asked to stop"
  docker logs "$image" | grep -q '"event":"stopped"' || fail "it did not stop in order"
  docker rm "$image" >/dev/null
}
say "the database, a start, a user and a backup"
docker run --rm "${run[@]}" "$image" node gen/ops.ts create
start
curl -fs http://127.0.0.1:3199/ | grep -q '<div id="root">' || fail "there are no screens"
docker exec "$image" node gen/ops.ts health
docker exec "$image" node gen/user.ts add you@example.com role=admin "name=Your name" >/dev/null
docker exec "$image" node gen/ops.ts backup
# Two can be there: the server makes one by itself.
backup="/backups/$(sudo ls "$work/backups" | grep '\.db$' | sort | tail -1)"
docker run --rm "${run[@]}" "$image" node gen/ops.ts restore "$backup" --try
docker run --rm "${run[@]}" "$image" node gen/ops.ts restore "$backup" --confirm "$id" && fail "it replaced a database in use"
stop
say "the backup is put back, and the server starts on it"
docker run --rm "${run[@]}" "$image" node gen/ops.ts restore "$backup" --confirm "$id"
start
docker exec "$image" node gen/user.ts list | grep -q you@example.com || fail "the user is gone"
stop
say "fine"

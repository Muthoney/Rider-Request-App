#!/usr/bin/env bash
# Publishes the release APK built by ./build.sh release, so installed apps offer the update in-app.
#   mobile/publish.sh ["What's new, shown in the update banner"]
# Uploads dist/rider-requests-<version>.apk to the server (https://<DOMAIN>/download/...) and writes
# /download/latest.json { versionCode, versionName, url, sha256, notes }. The app checks it when opened.
# Bump "version" in mobile/package.json before building, or installed apps won't see a newer version.
set -euo pipefail
cd "$(dirname "$0")"
ROOT=..
[ -f "$ROOT/deploy/vps/target.env" ] && . "$ROOT/deploy/vps/target.env"
: "${DEPLOY_HOST:?Set DEPLOY_HOST in deploy/vps/target.env}"
SSH_KEY=${SSH_KEY:-$HOME/.ssh/lookmedia_vps}; SSH_KEY=${SSH_KEY/#\~/$HOME}
DOMAIN=${DOMAIN:-riders.lookmedia.site}
APP_DIR=${APP_DIR:-/opt/rider-requests-v2}
CADDY=${CADDY_CONTAINER:-available-sites-caddy-1}
NOTES=${1:-}

VERSION=$(node -p 'require("./package.json").version')
APK="dist/rider-requests-$VERSION.apk"
[ -f "$APK" ] || { echo "$APK not found: run ./build.sh release first." >&2; exit 1; }
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
read -r CODE NAME < <("$BT/aapt2" dump badging "$APK" | sed -n "s/^package: .*versionCode='\([0-9]*\)' versionName='\([^']*\)'.*/\1 \2/p")
[ "$NAME" = "$VERSION" ] || { echo "$APK reports version $NAME, package.json says $VERSION: rebuild it." >&2; exit 1; }
"$BT/apksigner" verify "$APK"
SHA=$(sha256sum "$APK" | cut -d' ' -f1)
FILE="rider-requests-$VERSION.apk"
JSON=$(node -e 'const [code, name, file, sha, notes] = process.argv.slice(1);
  process.stdout.write(JSON.stringify({ versionCode: +code, versionName: name, url: `/download/${file}`, sha256: sha, notes, publishedAt: new Date().toISOString() }, null, 2))' \
  "$CODE" "$NAME" "$FILE" "$SHA" "$NOTES")

SSH=(ssh -i "$SSH_KEY" -o IdentitiesOnly=yes "$DEPLOY_HOST")
echo "==> Uploading $FILE (version code $CODE)"
scp -q -i "$SSH_KEY" -o IdentitiesOnly=yes "$APK" "$DEPLOY_HOST:$APP_DIR/$FILE"
printf '%s\n' "$JSON" | "${SSH[@]}" "cat > $APP_DIR/latest.json"
"${SSH[@]}" bash -s -- "$APP_DIR" "$CADDY" "$FILE" <<'REMOTE'
set -euo pipefail
APP_DIR=$1 CADDY=$2 FILE=$3 D=/data/rider-requests-downloads
docker exec "$CADDY" mkdir -p "$D"
docker cp "$APP_DIR/$FILE" "$CADDY:$D/$FILE"
docker exec "$CADDY" cp "$D/$FILE" "$D/rider-requests.apk"       # the stable link for new installs
docker cp "$APP_DIR/latest.json" "$CADDY:$D/latest.json"          # last, so the APK is in place before apps see it
REMOTE
echo "==> Checking"
LIVE=$(curl -fsS "https://$DOMAIN/download/$FILE" | sha256sum | cut -d' ' -f1)
[ "$LIVE" = "$SHA" ] || { echo "Uploaded APK does not match ($LIVE)." >&2; exit 1; }
curl -fsS "https://$DOMAIN/download/latest.json"; echo
echo "Published $VERSION. Installed apps offer the update next time they open."

#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

: "${APP_IMAGE:?Set APP_IMAGE to a ghcr.io repository@sha256:digest}"
if [[ ! "$APP_IMAGE" =~ ^ghcr\.io/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$ ]]; then
  echo "APP_IMAGE must be an immutable GHCR digest, not a mutable tag." >&2
  exit 1
fi
if [[ -n "${GAME_SERVER_IMAGE:-}" && ! "$GAME_SERVER_IMAGE" =~ ^ghcr\.io/[a-z0-9._/-]+@sha256:[a-f0-9]{64}$ ]]; then
  echo "GAME_SERVER_IMAGE must be an immutable GHCR digest." >&2
  exit 1
fi

DEPLOY_DIR="${DEPLOY_DIR:-/opt/terra}"
SOURCE_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ "$DEPLOY_DIR" != /* || "$DEPLOY_DIR" == / ]]; then
  echo "DEPLOY_DIR must be an absolute application directory, e.g. /opt/terra." >&2
  exit 1
fi
mkdir -p -- "$DEPLOY_DIR"
DEPLOY_DIR="$(cd -- "$DEPLOY_DIR" && pwd)"
if [[ ! -f "$DEPLOY_DIR/.env" ]]; then
  echo "Create $DEPLOY_DIR/.env from deploy/production.env.example first." >&2
  exit 1
fi

# Serialize manual deployments too, not only GitHub Actions jobs.
exec 9>"$DEPLOY_DIR/.deploy.lock"
flock -w 120 9

export APP_IMAGE
export GAME_SERVER_IMAGE="${GAME_SERVER_IMAGE:-terra-server:local}"
candidate="$DEPLOY_DIR/compose.candidate.yaml"
current="$DEPLOY_DIR/compose.yaml"
install -m 600 "$SOURCE_ROOT/compose.yaml" "$candidate"
compose() {
  docker compose --project-directory "$DEPLOY_DIR" --env-file "$DEPLOY_DIR/.env" -f "$1" "${@:2}"
}

# A bad config or failed pull must leave the running application untouched.
compose "$candidate" config --quiet
compose "$candidate" pull

previous_image=""
previous_server_image=""
if [[ -f "$current" ]]; then
  previous_container="$(compose "$current" ps -a -q app)"
  if [[ -n "$previous_container" ]]; then
    previous_image="$(docker inspect --format '{{.Config.Image}}' "$previous_container")"
  fi
  previous_server_container="$(compose "$current" ps -a -q game-server 2>/dev/null || true)"
  if [[ -n "$previous_server_container" ]]; then
    previous_server_image="$(docker inspect --format '{{.Config.Image}}' "$previous_server_container")"
  fi
fi

echo "Deploying $APP_IMAGE"
if compose "$candidate" up --detach --no-build --wait --wait-timeout 120; then
  if [[ -f "$current" ]]; then cp -- "$current" "$DEPLOY_DIR/compose.previous.yaml"; fi
  if [[ -n "$previous_image" ]]; then printf '%s\n' "$previous_image" > "$DEPLOY_DIR/previous-image"; fi
  mv -- "$candidate" "$current"
  printf '%s\n' "$APP_IMAGE" > "$DEPLOY_DIR/current-image"
  printf '%s\n' "$GAME_SERVER_IMAGE" > "$DEPLOY_DIR/current-server-image"
  printf '%s\t%s\n' "$(date -u +%FT%TZ)" "$APP_IMAGE" >> "$DEPLOY_DIR/releases.log"
  echo "Deployment healthy. Current image recorded in $DEPLOY_DIR/current-image."
else
  echo "Deployment failed. Container status:" >&2
  compose "$candidate" ps --all >&2 || true
  # App logs are safe to print; tunnel logs/config may contain operational data.
  compose "$candidate" logs --tail 50 app >&2 || true
  if [[ -n "$previous_image" && -f "$current" ]]; then
    echo "Restoring $previous_image" >&2
    APP_IMAGE="$previous_image" GAME_SERVER_IMAGE="${previous_server_image:-$GAME_SERVER_IMAGE}" compose "$current" up --detach --no-build --pull never --wait --wait-timeout 120
    echo "Previous application image restored." >&2
  else
    echo "First deployment: no previous application image exists to restore." >&2
  fi
  exit 1
fi

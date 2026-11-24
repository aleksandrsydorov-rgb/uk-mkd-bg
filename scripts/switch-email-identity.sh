#!/usr/bin/env bash
# Switch amadeus11-app image; keep live Compose base; add email-worker overlay.
# Preserves env_file, SUPPORT_FEE_CRON_SECRET, EMAIL_CRON_SECRET, logging.
# Does NOT run migrations. Does NOT use docker compose down -v.
set -euo pipefail
PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# When packaged, scripts live at package root.
if [[ -f "${PKG_DIR}/IMAGE_META.txt" ]]; then
  :
elif [[ -f "${PKG_DIR}/../IMAGE_META.txt" ]]; then
  PKG_DIR="$(cd "${PKG_DIR}/.." && pwd)"
fi
META="${PKG_DIR}/IMAGE_META.txt"
ENV_FILE="${AMADEUS11_ENV_FILE:-/etc/amadeus11/env}"
OVERRIDE_IMAGE="${PKG_DIR}/compose.email-identity-override.yaml"
# Runtime overlay — never the same path as the package template (sed truncates in-place).
OVERRIDE_WORKER="${PKG_DIR}/compose.email-worker.runtime.yaml"
OVERRIDE_PRESERVE="${PKG_DIR}/compose.preserve-runtime.yaml"
TEMPLATE_WORKER="${PKG_DIR}/compose.email-worker-add.yaml"
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

TAG=''; EXPECTED_ID=''
while IFS='=' read -r k v; do
  case "$k" in
    TAG) TAG="$v" ;;
    IMAGE_ID) EXPECTED_ID="$v" ;;
  esac
done < <(grep -E '^(TAG|IMAGE_ID)=' "$META" || true)
[[ -n "$TAG" && -n "$EXPECTED_ID" ]] || die 'IMAGE_META missing TAG/IMAGE_ID'

docker image inspect "$TAG" --format '{{.Id}}' >/dev/null 2>&1 \
  || die "image $TAG not loaded (docker load the package tar first)"
ACTUAL_ID="$(docker image inspect "$TAG" --format '{{.Id}}')"
[[ "$ACTUAL_ID" == "$EXPECTED_ID" ]] || die "image id $ACTUAL_ID <> expected $EXPECTED_ID"

CID="$(docker ps --filter "label=com.docker.compose.service" --format '{{.ID}} {{.Names}} {{.Image}}' \
  | awk '/amadeus11-app/ {print $1; exit}')"
[[ -n "${CID:-}" ]] || die 'no running amadeus11-app Compose container found'

SERVICE="$(docker inspect "$CID" --format '{{index .Config.Labels "com.docker.compose.service"}}')"
PROJECT="$(docker inspect "$CID" --format '{{index .Config.Labels "com.docker.compose.project"}}')"
CONFIG_FILES="$(docker inspect "$CID" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')"
WORKING_DIR="$(docker inspect "$CID" --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}')"
CONTAINER_NAME="$(docker inspect "$CID" --format '{{.Name}}' | sed 's#^/##')"

PREV_IMAGE="$(docker inspect "$CID" --format '{{.Config.Image}}')"
PREV_ID="$(docker inspect "$CID" --format '{{.Image}}')"
printf 'live_container=%s\n' "$CONTAINER_NAME"
printf 'compose_project=%s\n' "$PROJECT"
printf 'compose_service=%s\n' "$SERVICE"
printf 'previous_image=%s\n' "$PREV_IMAGE"
printf 'previous_image_id=%s\n' "$PREV_ID"
printf '%s\n' "$PREV_IMAGE" >"${PKG_DIR}/PREVIOUS_IMAGE.txt"
printf '%s\n' "$PREV_ID" >"${PKG_DIR}/PREVIOUS_IMAGE_ID.txt"

# Image-only override (never rewrite the live base compose).
cat >"$OVERRIDE_IMAGE" <<EOF
services:
  ${SERVICE}:
    image: ${TAG}
EOF

# Additive: ensure cron secrets + env_file + log rotation remain on the app service.
# Compose merges maps; this does not delete other environment keys from the base file.
cat >"$OVERRIDE_PRESERVE" <<EOF
services:
  ${SERVICE}:
    env_file:
      - ${ENV_FILE}
    environment:
      SUPPORT_FEE_CRON_SECRET: \${SUPPORT_FEE_CRON_SECRET:-}
      EMAIL_CRON_SECRET: \${EMAIL_CRON_SECRET:-}
      CRON_SECRET: \${CRON_SECRET:-}
      EMAIL_WORKER_SECRET: \${EMAIL_WORKER_SECRET:-}
      EMAIL_SETTINGS_ENCRYPTION_KEY: \${EMAIL_SETTINGS_ENCRYPTION_KEY:-}
      EMAIL_SENDING_ENABLED: \${EMAIL_SENDING_ENABLED:-true}
      SUPABASE_JWT_SECRET: \${SUPABASE_JWT_SECRET:-}
      SUPABASE_SERVICE_ROLE_JWT: \${SUPABASE_SERVICE_ROLE_JWT:-}
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "5"
EOF

# Additive email-worker from package template; rewrite depends_on / URL to live service.
# Write to OVERRIDE_WORKER (runtime), not back onto TEMPLATE_WORKER.
[[ -f "$TEMPLATE_WORKER" ]] || die "missing $TEMPLATE_WORKER"
# shellcheck disable=SC2016
sed \
  -e "s/amadeus11-app:/${SERVICE}:/g" \
  -e "s|http://amadeus11-app:3000|http://${SERVICE}:3000|g" \
  "$TEMPLATE_WORKER" >"$OVERRIDE_WORKER"
[[ -s "$OVERRIDE_WORKER" ]] || die "email-worker runtime overlay empty (template may have been overwritten)"
[[ -s "$TEMPLATE_WORKER" ]] || die "email-worker template was emptied — refuse switch"

COMPOSE_ARGS=()
IFS=',' read -r -a BASE_FILES <<<"$CONFIG_FILES"
for f in "${BASE_FILES[@]}"; do
  f="$(echo "$f" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
  [[ -n "$f" ]] || continue
  case "$f" in
    *compose.email-identity-override.yaml|*compose.email-worker-add.yaml|*compose.email-worker.runtime.yaml|*compose.preserve-runtime.yaml|*compose.owner-cabinet-ux-303*)
      continue
      ;;
  esac
  # Never prefer a previous package's incomplete base over the live working-dir file.
  if [[ "$f" == *'/r1_rc8_email_identity_'*'/docker-compose.r1-rc8-vps.yml' ]]; then
    printf 'WARN skip previous package compose base: %s\n' "$f" >&2
    continue
  fi
  [[ -f "$f" ]] || die "compose file from labels not found: $f"
  COMPOSE_ARGS+=(-f "$f")
done

# If labels pointed only at a broken package compose, fall back to live working_dir file.
if [[ "${#COMPOSE_ARGS[@]}" -eq 0 ]]; then
  if [[ -n "${WORKING_DIR:-}" && -f "${WORKING_DIR}/docker-compose.r1-rc8-vps.yml" ]]; then
    COMPOSE_ARGS+=(-f "${WORKING_DIR}/docker-compose.r1-rc8-vps.yml")
  elif [[ -f "$PKG_DIR/docker-compose.r1-rc8-vps.yml" ]]; then
    printf 'WARN using package compose as base (no live base file discovered)\n' >&2
    COMPOSE_ARGS+=(-f "$PKG_DIR/docker-compose.r1-rc8-vps.yml")
  else
    die 'no usable base compose file'
  fi
fi

COMPOSE_ARGS+=(-f "$OVERRIDE_PRESERVE" -f "$OVERRIDE_WORKER" -f "$OVERRIDE_IMAGE")

if [[ -n "${WORKING_DIR:-}" && -d "$WORKING_DIR" ]]; then
  cd "$WORKING_DIR"
fi

[[ -f "$ENV_FILE" ]] || die "env file missing: $ENV_FILE (run ensure-amadeus11-email-host-env.sh first)"

printf '==> preflight: docker compose config\n'
CFG_OUT="$(mktemp)"
# shellcheck disable=SC2068
docker compose -p "$PROJECT" "${COMPOSE_ARGS[@]}" --env-file "$ENV_FILE" config >"$CFG_OUT" \
  || die 'docker compose config failed — refuse switch'

assert_cfg() {
  local pat="$1" label="$2"
  if ! grep -Eq -- "$pat" "$CFG_OUT"; then
    rm -f "$CFG_OUT"
    die "preflight refused: rendered compose missing ${label} (${pat})"
  fi
}

# Compose v2 often inlines env_file into environment in `config` output.
# Require host env file on disk + cron secret keys in rendered config.
[[ -f "$ENV_FILE" ]] || die "preflight refused: env file missing on disk ($ENV_FILE)"
if grep -Eq 'env_file:|/etc/amadeus11/env' "$CFG_OUT"; then
  printf 'preflight: env_file present in rendered compose\n'
else
  printf 'preflight: env_file inlined by compose config — checking secret keys\n'
fi
assert_cfg 'SUPPORT_FEE_CRON_SECRET' 'SUPPORT_FEE_CRON_SECRET'
assert_cfg 'EMAIL_CRON_SECRET' 'EMAIL_CRON_SECRET'
assert_cfg 'max-size' 'logging max-size rotation'
assert_cfg 'json-file' 'logging driver json-file'
assert_cfg 'amadeus11-email-worker|email-worker' 'email-worker service'
assert_cfg "$TAG" "image tag ${TAG}"

printf 'PREFLIGHT_OK compose preserves cron secrets + logging + email-worker (env_file=%s)\n' "$ENV_FILE"
rm -f "$CFG_OUT"

printf '==> compose up app + email-worker (no down -v)\n'
docker compose -p "$PROJECT" "${COMPOSE_ARGS[@]}" --env-file "$ENV_FILE" up -d
docker compose -p "$PROJECT" "${COMPOSE_ARGS[@]}" --env-file "$ENV_FILE" ps
printf 'SWITCH_OK tag=%s\n' "$TAG"
printf 'Next: curl health; confirm amadeus11-email-worker Up; admin UI Save and enable if needed.\n'

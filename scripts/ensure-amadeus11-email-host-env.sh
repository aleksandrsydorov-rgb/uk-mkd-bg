#!/usr/bin/env bash
# One-time / idempotent host env for AMADEUS 11 Email Core (Lettermint UI path).
#
# - Creates EMAIL_SETTINGS_ENCRYPTION_KEY once (never overwrites an existing key)
# - Ensures EMAIL_WORKER_SECRET exists (create once if missing)
# - Ensures EMAIL_SENDING_ENABLED=true when unset (never flips an explicit false)
# - Ensures EMAIL_MAIL_PROVIDER=lettermint when unset
# - Never prints secret values
#
# Usage (on VPS as root/ops):
#   sudo bash scripts/ensure-amadeus11-email-host-env.sh /etc/amadeus11/env
# Then restart compose so containers reload env:
#   docker compose -f docker-compose.r1-rc8-vps.yml --env-file /etc/amadeus11/env up -d

set -euo pipefail

ENV_FILE="${1:-/etc/amadeus11/env}"
UMODE="${EMAIL_ENV_FILE_MODE:-0600}"

log() { printf '%s\n' "$*" >&2; }

if [[ ! -f "$ENV_FILE" ]]; then
  log "Creating env file: $ENV_FILE"
  mkdir -p "$(dirname "$ENV_FILE")"
  umask 077
  touch "$ENV_FILE"
  chmod "$UMODE" "$ENV_FILE"
fi

chmod "$UMODE" "$ENV_FILE" 2>/dev/null || true

get_key() {
  local key="$1"
  # First non-comment assignment for KEY=
  awk -F= -v k="$key" '
    $0 ~ /^[[:space:]]*#/ { next }
    index($0, k "=") == 1 || $0 ~ ("^[[:space:]]*" k "=") {
      sub(/^[[:space:]]*/, "", $0)
      sub(/^[^=]+=/, "", $0)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", $0)
      gsub(/^["'\'']|["'\'']$/, "", $0)
      print $0
      exit
    }
  ' "$ENV_FILE"
}

has_key_line() {
  local key="$1"
  grep -Eq "^[[:space:]]*${key}=" "$ENV_FILE"
}

set_or_append() {
  local key="$1"
  local value="$2"
  if has_key_line "$key"; then
    # Replace value in place without echoing secrets to stdout of callers.
    local tmp
    tmp="$(mktemp)"
    awk -F= -v k="$key" -v v="$value" '
      BEGIN { done=0 }
      $0 ~ /^[[:space:]]*#/ { print; next }
      index($0, k "=") == 1 || $0 ~ ("^[[:space:]]*" k "=") {
        if (!done) { print k "=" v; done=1; next }
      }
      { print }
      END { if (!done) print k "=" v }
    ' "$ENV_FILE" >"$tmp"
    cat "$tmp" >"$ENV_FILE"
    rm -f "$tmp"
  else
    printf '\n%s=%s\n' "$key" "$value" >>"$ENV_FILE"
  fi
}

ensure_key_once() {
  local key="$1"
  local gen_cmd="$2"
  local existing
  existing="$(get_key "$key" || true)"
  if [[ -n "${existing}" ]]; then
    log "OK  $key already set (left unchanged)"
    return 0
  fi
  local generated
  generated="$(eval "$gen_cmd")"
  if [[ -z "$generated" ]]; then
    log "ERR failed to generate $key"
    exit 1
  fi
  set_or_append "$key" "$generated"
  log "SET $key (created once)"
}

# Encryption key: 32 bytes hex. Never overwrite.
ensure_key_once "EMAIL_SETTINGS_ENCRYPTION_KEY" "openssl rand -hex 32"

# Worker shared secret for POST /api/email/worker
ensure_key_once "EMAIL_WORKER_SECRET" "openssl rand -hex 24"

# Kill-switch: only fill when unset. Explicit false is preserved (operator emergency).
if has_key_line "EMAIL_SENDING_ENABLED"; then
  cur="$(get_key EMAIL_SENDING_ENABLED || true)"
  cur_lc="$(printf '%s' "$cur" | tr '[:upper:]' '[:lower:]')"
  if [[ -z "$cur" ]]; then
    set_or_append "EMAIL_SENDING_ENABLED" "true"
    log "SET EMAIL_SENDING_ENABLED=true (was empty)"
  elif [[ "$cur_lc" == "false" || "$cur" == "0" || "$cur_lc" == "no" || "$cur_lc" == "off" ]]; then
    log "WARN EMAIL_SENDING_ENABLED=$cur (operator emergency left unchanged)"
  else
    log "OK  EMAIL_SENDING_ENABLED=$cur"
  fi
else
  set_or_append "EMAIL_SENDING_ENABLED" "true"
  log "SET EMAIL_SENDING_ENABLED=true"
fi

if has_key_line "EMAIL_MAIL_PROVIDER"; then
  log "OK  EMAIL_MAIL_PROVIDER present"
else
  set_or_append "EMAIL_MAIL_PROVIDER" "lettermint"
  log "SET EMAIL_MAIL_PROVIDER=lettermint"
fi

site="$(get_key NEXT_PUBLIC_SITE_URL || true)"
if [[ -z "$site" ]]; then
  log "WARN NEXT_PUBLIC_SITE_URL missing — invite emails will refuse localhost links"
elif [[ "$site" =~ localhost|127\.0\.0\.1 ]]; then
  log "WARN NEXT_PUBLIC_SITE_URL looks like loopback ($site) — set a public https URL before invites"
else
  log "OK  NEXT_PUBLIC_SITE_URL configured"
fi

chmod "$UMODE" "$ENV_FILE" 2>/dev/null || true
log "Done. Restart app + email-worker so env is loaded:"
log "  docker compose -f docker-compose.r1-rc8-vps.yml --env-file $ENV_FILE up -d"
log "Never commit, log, or paste EMAIL_SETTINGS_ENCRYPTION_KEY / EMAIL_WORKER_SECRET / tokens."

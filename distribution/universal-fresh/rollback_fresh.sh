#!/usr/bin/env bash
# Rollback ONLY this complex Compose project. Never touch other complexes.
set -euo pipefail
PROJECT="${1:-dom-control-complex}"
ENV_FILE="${2:-/etc/dom-control/complex-env}"
die(){ printf 'ERROR: %s\n' "$*" >&2; exit 1; }
[[ "$PROJECT" != "releases" ]] || die 'refusing to tear down compose project releases'
docker compose -p "$PROJECT" -f "$(dirname "$0")/compose.universal.yaml" --env-file "$ENV_FILE" down
printf 'ROLLBACK_APP_OK project=%s (DB project must be dropped separately in Supabase Dashboard)\n' "$PROJECT"

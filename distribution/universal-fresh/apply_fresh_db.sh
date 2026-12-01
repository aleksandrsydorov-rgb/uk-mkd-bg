#!/usr/bin/env bash
# DOM CONTROL V1.0.0 — fresh empty Supabase project only.
# Preflight: CONFIRM_PROJECT, empty DB, refuse known old refs. Password via DATABASE_PASSWORD only.
set -euo pipefail
PKG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
die(){ printf 'ERROR: %s\n' "$*" >&2; exit 1; }
ENV_FILE="${1:-}"; CONFIRM="${2:-}"
[[ -n "$ENV_FILE" && -n "$CONFIRM" ]] || die "usage: $0 /etc/dom-control/<complex-id>-db-install.env <NEW_PROJECT_REF>"
[[ -f "$ENV_FILE" ]] || die "missing env $ENV_FILE"
case "$CONFIRM" in
  rkiahcmemyocoyznfohc|klowacuvufknbrkayjhz) die "refusing existing/forbidden project ref $CONFIRM" ;;
esac
command -v node >/dev/null || die 'node required (Node.js 22+)'
command -v psql >/dev/null || die 'psql required'
NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)"
[[ "$NODE_MAJOR" -ge 22 ]] || die "Node.js 22+ required (found $(node -v 2>/dev/null || echo unknown))"
printf '==> preflight image meta (optional DOM_CONTROL_REQUIRE_IMAGE_ID)\n'
if [[ -n "${DOM_CONTROL_REQUIRE_IMAGE_ID:-}" && -f "${PKG_DIR}/IMAGE_META.txt" ]]; then
  got="$(grep -E '^IMAGE_ID=' "${PKG_DIR}/IMAGE_META.txt" | cut -d= -f2-)"
  [[ "$got" == "$DOM_CONTROL_REQUIRE_IMAGE_ID" ]] || die "IMAGE_ID mismatch: package=$got required=$DOM_CONTROL_REQUIRE_IMAGE_ID"
fi
printf '==> apply fresh package+migrations confirm=%s\n' "$CONFIRM"
node "${PKG_DIR}/bin/r1-rc8-db-install.mjs" --env-file "$ENV_FILE" --confirm-project "$CONFIRM" --bundle-root "$PKG_DIR" --require-path-psql
if [[ -f "${PKG_DIR}/bin/verify_migration_versions.mjs" ]]; then
  node "${PKG_DIR}/bin/verify_migration_versions.mjs" --env-file "$ENV_FILE"
fi
printf 'FRESH_UNIVERSAL_DB_OK confirm=%s\n' "$CONFIRM"

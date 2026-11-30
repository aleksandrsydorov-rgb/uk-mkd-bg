# First-boot CLI fix (self-contained bundle)

Use this overlay when the universal DB + app image are already installed and only
`bin/r1-first-boot.mjs` fails with `ERR_MODULE_NOT_FOUND: @supabase/supabase-js`.

**Do not** re-run migrations. **Do not** switch/rebuild the Docker app image
(application code is unchanged — installer CLI only).

## VPS (Node.js 18+, no npm install)

From the directory that holds the existing release package (or after unpacking
this fix archive next to it):

```bash
# 1) Replace installer CLI only
install -m 0755 bin/r1-first-boot.mjs /path/to/r1_rc8_universal_fresh_7778faa/bin/r1-first-boot.mjs

# 2) Optional: verify checksums of this fix package on Linux
cd /path/to/this_fix_package
sha256sum -c --quiet SHA256SUMS && echo ALL_HASHES_OK

# 3) Smoke (must not print ERR_MODULE_NOT_FOUND)
node /path/to/r1_rc8_universal_fresh_7778faa/bin/r1-first-boot.mjs --help
```

## Provision first administrator (existing empty complex DB)

Fill host env (never commit). Example for check.amadeus11.online / ref `iamnqejmeedcrovhtvqp`:

```bash
export FIRST_BOOT_ALLOW_REMOTE=1
export FIRST_BOOT_CONFIRM_PROJECT=iamnqejmeedcrovhtvqp
export SUPABASE_URL=https://iamnqejmeedcrovhtvqp.supabase.co
export SUPABASE_SERVICE_ROLE_KEY='…'          # host secret only
export SUPABASE_ACCESS_TOKEN='…'              # Management API — smtp-preflight
# optional: umask 077; token file defaults to ./tmp/r1_first_boot_token.txt

cd /path/to/r1_rc8_universal_fresh_7778faa

node bin/r1-first-boot.mjs smtp-preflight \
  --confirm-project iamnqejmeedcrovhtvqp \
  --base-url https://check.amadeus11.online

node bin/r1-first-boot.mjs provision \
  --email 'admin@example.com' \
  --display-name 'Administrator' \
  --base-url https://check.amadeus11.online \
  --confirm-project iamnqejmeedcrovhtvqp \
  --token-file /root/amadeus11-first-boot-token.txt
```

Then: open the Auth SMTP invitation Email → `/auth/callback` → `/auth/first-admin`
→ set password + paste the one-time approval token from `--token-file` → first login → wizard.

Re-running `provision` after bootstrap is closed, or reusing a spent approval token,
must fail closed. Invitation URLs / service_role / SMTP secrets must never appear in CLI JSON.

# Lettermint via complex settings — one-time VPS / Auth notes

This is operator documentation for the UI connection path (sender + Project API token).
It does **not** configure Supabase Auth SMTP.

Goal after a correct install: admin opens **Система → Уведомления → Обзор**, enters a confirmed sender + Lettermint Project API token, clicks **Сохранить и включить**. Saving does not send mail. Outbox is drained by `amadeus11-email-worker`. (Tab **Настройки** is event-policy toggles only.)

## One-time host env (VPS)

Preferred path (idempotent, never overwrites an existing encryption key):

```bash
sudo bash scripts/ensure-amadeus11-email-host-env.sh /etc/amadeus11/env
# then reload containers
docker compose -f docker-compose.r1-rc8-vps.yml --env-file /etc/amadeus11/env up -d
docker compose -f docker-compose.r1-rc8-vps.yml --env-file /etc/amadeus11/env ps
```

The script:

1. Creates `EMAIL_SETTINGS_ENCRYPTION_KEY` **once** (openssl rand -hex 32) if missing — **never rotates** an existing key.
2. Creates `EMAIL_WORKER_SECRET` once if missing.
3. Sets `EMAIL_SENDING_ENABLED=true` only when unset/empty — leaves an explicit `false` (operator emergency) unchanged.
4. Sets `EMAIL_MAIL_PROVIDER=lettermint` when unset.
5. Warns if `NEXT_PUBLIC_SITE_URL` is missing or loopback (invite links would be refused).

Manual equivalent (do not paste secrets into tickets/chat):

```bash
openssl rand -hex 32   # → EMAIL_SETTINGS_ENCRYPTION_KEY
openssl rand -hex 24   # → EMAIL_WORKER_SECRET
```

Example keys in `/etc/amadeus11/env` (`chmod 0600`):

```
EMAIL_SETTINGS_ENCRYPTION_KEY=<hex>
EMAIL_SENDING_ENABLED=true
EMAIL_WORKER_SECRET=<long-random>
EMAIL_MAIL_PROVIDER=lettermint
LETTERMINT_WEBHOOK_SECRET=
NEXT_PUBLIC_SITE_URL=https://check.amadeus11.online
```

- `EMAIL_SETTINGS_ENCRYPTION_KEY` — required to store Project API tokens from the UI. Changing it invalidates stored ciphertext (re-enter token in UI). **Never put this in git, image, or release zip.**
- `EMAIL_SENDING_ENABLED=true` — host kill-switch must allow send. Set `false` only for emergency stop. Correct install must not leave this false by default.
- Optional ops fallback: `LETTERMINT_PROJECT_TOKEN` if DB token missing (not required when UI token is saved).

Apply migration `20261130343000_email_core_lettermint_ui_connection.sql` (and later email_core migrations in the release journal) before relying on the UI.

Compose (`docker-compose.r1-rc8-vps.yml`) includes **`amadeus11-email-worker`** (`restart: unless-stopped`, ~60s loop → `POST /api/email/worker`). Confirm it is running after install:

```bash
docker ps --filter name=amadeus11-email-worker
curl -fsS http://127.0.0.1:3080/api/health   # expect email_sending_enabled: true after env fix
```

## Admin UI path (no automatic mail on save)

1. Система → Уведомления.
2. Enter confirmed sender email + Lettermint Project API token.
3. **Сохранить и включить** — encrypts token at rest, sets complex `email_enabled`. Does **not** enqueue owner mail.
4. Optional: **Тест администратору** — controlled allowlisted test to the signed-in admin only.
5. Status panel shows separately: host kill-switch, encryption key, worker secret, stored token / decrypt health, connection status.
6. Diagnostics: «Принято сервисом» = provider accepted; «Доставлено» only after delivery webhook/event. Do not treat queue as sent.

## Lettermint webhook (manual)

Webhook is optional for sending. Without it, statuses stay at «accepted by service», never «delivered».

1. Dashboard → Webhooks → create endpoint: `https://<public-host>/api/email/lettermint-webhook`
2. Events: `message.delivered`, `message.hard_bounced`, `message.soft_bounced`, `message.spam_complaint`, `message.failed`, `message.sent`
3. Copy signing secret (`whsec_…`) into `LETTERMINT_WEBHOOK_SECRET` (not the Project token).
4. Redeploy/restart app container so the env is loaded.

Signature scheme: https://lettermint.co/docs/platform/webhooks/signing

## Invite links

Invites must contain a public `https://<host>/auth/invite?token=…` URL. Localhost / private origins are refused at enqueue and again in the worker (`invalid_invite_link`). Build the app image with `NEXT_PUBLIC_SITE_URL` set to the public https origin.

## What uses Email Core vs Auth

| Message | Path |
|--------|------|
| Property Book invites, UA reminders, ownership notices, meetings, fees, meters, controlled test | Email Core → Lettermint/Resend adapter (**Bulgarian only**) |
| First-admin invite, password reset, signup OTP / magic link | **Supabase Auth SMTP** (Dashboard / GoTrue) — separate |

Auth is **not** switched by saving a Project API token in complex settings.

### Auth email language (GoTrue — not Email Core)

Bulgarian Auth templates live in `supabase/templates/` and are wired in `supabase/config.toml` (`[auth.email.template.*]` / `[auth.email.notification.*]`).

See **`docs/ops/AUTH_EMAIL_TEMPLATES_BG.md`** for apply steps (local restart without DB reset) and future VPS / Dashboard instructions. Auth mail must never be routed through the Email Core outbox.

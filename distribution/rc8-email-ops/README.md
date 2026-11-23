# AMADEUS 11 — Email / Lettermint ops pack (no secrets)

Use after installing/updating the app image on VPS so an administrator can finish setup in **Система → Уведомления** (sender + Project API token → Save and enable).

## What this pack contains

- `ensure-amadeus11-email-host-env.sh` — create-once encryption key + worker secret; default kill-switch on
- `docker-compose.r1-rc8-vps.yml` — app + `amadeus11-email-worker` (`restart: unless-stopped`)
- `env.docker.r1-rc8-test.example` — host env template (`EMAIL_SENDING_ENABLED=true`, no secrets filled)
- `LETTERMINT_UI_CONNECTION.md` — operator steps
- `INSTALL_EMAIL.md` — ordered manual install checklist

**Never** put `EMAIL_SETTINGS_ENCRYPTION_KEY`, `EMAIL_WORKER_SECRET`, Lettermint tokens, or service_role keys into git, the image, this zip, logs, or chat.

## Migrations

UI connection requires (already in RC8 migration tree when journal is current):

- `20261130343000_email_core_lettermint_ui_connection.sql`
- later email_core migrations in the same release journal (history, attempt guard, etc.)

Do **not** apply production migrations from this worker environment — operator applies via the release DB procedure.

## After install (admin)

1. Confirm `/api/health` shows `email_sending_enabled: true`.
2. Confirm `docker ps` lists `amadeus11-email-worker`.
3. In UI: save confirmed sender + Project API token → Save and enable (does not send mail by itself).
4. Optional controlled test to the admin mailbox only.
5. Invites must use public `NEXT_PUBLIC_SITE_URL` (`/auth/invite?token=…`).

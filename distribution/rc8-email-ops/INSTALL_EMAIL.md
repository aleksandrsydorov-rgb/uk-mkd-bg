# Manual email enablement after AMADEUS 11 release (VPS)

Cursor / agents do **not** connect to VPS or production DB. Operator runs these steps on the host.

## 0. Preconditions

- App image loaded and `docker-compose.r1-rc8-vps.yml` in use (includes `amadeus11-email-worker`).
- Host env file exists, e.g. `/etc/amadeus11/env`, mode `0600`.
- `NEXT_PUBLIC_SITE_URL` is the **public https** origin baked into the image / set for invite links (not localhost).
- Email Core migrations from the release journal applied (at least `20261130343000_email_core_lettermint_ui_connection.sql`).

## 1. Ensure host secrets (once)

```bash
sudo bash ensure-amadeus11-email-host-env.sh /etc/amadeus11/env
```

Expect log lines like `SET EMAIL_SETTINGS_ENCRYPTION_KEY (created once)` on first run, then `already set (left unchanged)` on reruns.  
If `EMAIL_SENDING_ENABLED=false` was set for emergency, the script **warns** and does not flip it — clear emergency manually when ready.

## 2. Start / recreate app + worker

```bash
cd /path/to/compose
docker compose -f docker-compose.r1-rc8-vps.yml --env-file /etc/amadeus11/env up -d
docker compose -f docker-compose.r1-rc8-vps.yml --env-file /etc/amadeus11/env ps
```

Both `amadeus11-app` and `amadeus11-email-worker` must be `Up`. Worker must survive VPS reboot (`restart: unless-stopped`).

## 3. Health gate

```bash
curl -fsS http://127.0.0.1:${AMADEUS_HOST_PORT:-3080}/api/health
```

Expect `email_sending_enabled: true`. If false, check `/etc/amadeus11/env` for an explicit `EMAIL_SENDING_ENABLED=false`, then recreate containers.

## 4. Admin UI (no owner blast)

1. Sign in as administration.
2. **Система → Уведомления → Обзор** (Lettermint connection; tab `Настройки` is event policy only).
3. Enter confirmed Lettermint sender + Project API token.
4. **Сохранить и включить** — must succeed; must **not** send owner mail by itself.
5. Status must show encryption OK, worker secret on, host sending on. Separate red lines for encryption / host block / worker secret / decrypt failure.
6. Optional: test to the **admin** mailbox only.
7. Diagnostics: «Принято сервисом» ≠ delivered; «Отправлено/доставлено» only from real provider result / webhook.

## 5. Invite check (controlled)

Send a Book / UA invite only to a controlled test address. Body must contain `https://<public-host>/auth/invite?token=…`. Localhost links must not be mailed.

## 6. Persistence check

```bash
docker restart amadeus11-app-r1-rc8-vps
# wait healthy
# UI still shows token stored; controlled test still sends without re-entering token
```

Encryption key lives in host env (outside the image), so ciphertext remains decryptable after container replace **as long as the same env file is mounted/injected**.

## Rollback / emergency

Set `EMAIL_SENDING_ENABLED=false` in host env and recreate app (+ worker). UI enable will return host block; stored ciphertext is kept.

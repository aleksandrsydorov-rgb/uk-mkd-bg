# Universal fresh complex install

**READY status: YES** for local interactive first-admin → wizard → staff invite/revoke on an isolated stack.
Real Lettermint delivery is verified after manual deploy on the VPS (outbox drained by `amadeus11-email-worker`).

## DB
./apply_fresh_db.sh /etc/amadeus11/fresh-db-install.env NEW_REF

## App + email worker (same image, per-complex env — no rebuild)
Fill `/etc/amadeus11/fresh-env` from `env.docker.example` (generate `EMAIL_WORKER_SECRET` and `EMAIL_SETTINGS_ENCRYPTION_KEY` on the host; never commit secrets).

```bash
docker load -i amadeus11-app-1.0.0-rc8-universal-*.tar
docker compose -p amadeus11-fresh -f compose.universal.yaml --env-file /etc/amadeus11/fresh-env up -d
docker compose -p amadeus11-fresh -f compose.universal.yaml --env-file /etc/amadeus11/fresh-env ps
```

Confirm both `amadeus11-app` and `amadeus11-email-worker` are Up. App binds `127.0.0.1` only — put a reverse proxy or SSH tunnel in front.

After first admin + wizard: Система → Уведомления — set confirmed sender + Lettermint Project token → Сохранить и включить. Worker drains `email_outbox` about once per minute.

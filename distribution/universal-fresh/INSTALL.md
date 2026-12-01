# AMADEUS 11 — универсальная установка комплекса

Один Docker-образ и один пакет на все комплексы. Каждый комплекс = своя Supabase-база, свой домен, своя почта, свой первый администратор, свой Compose-проект и порт.

**Статус пакета:** готов к выкладке оператором.  
**Приёмка VPS (письмо / HTTPS / мастер):** фиксируется оператором после прогона на чистом VPS — этот документ сам по себе не означает PASS.

Требования хоста: Linux amd64, Docker + Compose, Node.js 18+ (только для `bin/*.mjs` и `apply_fresh_db.sh`), `psql` в PATH, обратный прокси с TLS (nginx/Caddy).  
`npm install` на VPS **не** нужен: `bin/r1-first-boot.mjs` — самодостаточный бандл.

---

## 0) Распаковка и проверка

```bash
cd /opt/amadeus11/r1_rc8_universal_release_<SHA>
sha256sum -c --quiet SHA256SUMS && echo ALL_HASHES_OK
docker load -i amadeus11-app-1.0.0-rc8-universal-<SHA>.tar
```

Образ один на все комплексы. Дальше для **каждого** комплекса повторяйте шаги 1–5 с новыми ref/доменом/портами/именами файлов.

---

## 1) Пустой проект Supabase + Auth SMTP

1. Создайте **новый** empty Supabase project (новый ref). Не используйте старые production ref.
2. Dashboard → Authentication → URL configuration:
   - Site URL = `https://<домен-комплекса>`
   - Redirect URLs включают:
     - `https://<домен>/auth/callback`
     - `https://<домен>/auth/first-admin`
     - `https://<домен>/auth/update-password`
     - `https://<домен>/auth/invite`
     - `https://<домен>/auth/staff-invite`
3. Authentication → Emails / SMTP: включите **Custom SMTP** (Lettermint или другой) — это почта **приглашения первого администратора** (Auth), не Email Core приложения.
4. Сохраните: Project URL, anon/publishable key, service_role key, DB password, pooler connection string.

---

## 2) База (полный пакет SQL + миграции)

```bash
umask 077
cp env.example /etc/amadeus11/<complex>-db-install.env
# заполните CONFIRM_PROJECT, DATABASE_*, SUPABASE_* (без коммита файла)
chmod 600 /etc/amadeus11/<complex>-db-install.env

./apply_fresh_db.sh /etc/amadeus11/<complex>-db-install.env <NEW_PROJECT_REF>
# ожидайте: FRESH_UNIVERSAL_DB_OK
```

Миграции на уже установленной БД **не** повторяйте.

---

## 3) Приложение + email-worker (тот же образ)

```bash
cp env.docker.example /etc/amadeus11/<complex>-env
# заполните AMADEUS_PUBLIC_*, SUPABASE_*, порт, образ
# сгенерируйте секреты один раз:
#   openssl rand -hex 24   → EMAIL_WORKER_SECRET
#   openssl rand -hex 32   → EMAIL_SETTINGS_ENCRYPTION_KEY
# EMAIL_SENDING_ENABLED=true
# EMAIL_MAIL_PROVIDER=lettermint
# AMADEUS_HOST_PORT=<свободный порт, напр. 3081 / 3082 / 3083>
# AMADEUS_APP_IMAGE=amadeus11-app:1.0.0-rc8-universal-<SHA>
chmod 600 /etc/amadeus11/<complex>-env

# опционально (идемпотентно допишет ключи worker/encryption, если пусто):
sudo bash bin/ensure-amadeus11-email-host-env.sh /etc/amadeus11/<complex>-env

export AMADEUS_ENV_FILE=/etc/amadeus11/<complex>-env
docker compose -p amadeus11-<complex> -f compose.universal.yaml --env-file "$AMADEUS_ENV_FILE" up -d
docker compose -p amadeus11-<complex> -f compose.universal.yaml --env-file "$AMADEUS_ENV_FILE" ps
# оба сервиса Up: amadeus11-app и amadeus11-email-worker

curl -fsS http://127.0.0.1:<порт>/api/health
```

Проксируйте `127.0.0.1:<порт>` на `https://<домен>` (приложение слушает только loopback).

Три комплекса = три `-p`, три env-файла, три порта, один `docker load` образа.

---

## 4) Первый администратор (Auth SMTP → письмо)

Письмо шлёт **Supabase Auth SMTP**, не `amadeus11-email-worker`.

Перед provision в Dashboard настройте **Authentication → SMTP (Custom)** и Site URL / redirect allow list под `--base-url`.  
`SUPABASE_ACCESS_TOKEN` **не обязателен**: без него preflight только предупредит, а `provision` всё равно вызовет `inviteUserByEmail`. Токен опционален, если хотите автоматическую проверку SMTP через Management API.

```bash
export FIRST_BOOT_ALLOW_REMOTE=1
export FIRST_BOOT_CONFIRM_PROJECT=<NEW_PROJECT_REF>
export SUPABASE_URL=https://<NEW_PROJECT_REF>.supabase.co
export SUPABASE_SERVICE_ROLE_KEY='…'    # только в shell/host, не в git
# optional: export SUPABASE_ACCESS_TOKEN='…'  # Management API auth_config_read

cd /opt/amadeus11/r1_rc8_universal_release_<SHA>
umask 077

node bin/r1-first-boot.mjs --help
node bin/r1-first-boot.mjs smtp-preflight \
  --confirm-project <NEW_PROJECT_REF> \
  --base-url https://<домен>

node bin/r1-first-boot.mjs provision \
  --email 'admin@example.com' \
  --display-name 'Administrator' \
  --base-url https://<домен> \
  --confirm-project <NEW_PROJECT_REF> \
  --token-file /root/amadeus11-<complex>-first-boot-token.txt
```

Ожидайте `INVITE_EMAIL_SENT` / `delivery: auth_smtp_invite`.  
Откройте письмо → ссылка → `/auth/first-admin` → пароль (токен уже в `?t=` / файл `--token-file`) → первый вход → **мастер нового комплекса**.

Повторный `provision` после закрытия bootstrap должен быть отклонён.

---

## 5) Почта приложения (сотрудники / уведомления) — после мастера

1. Система → Уведомления → отправитель + Lettermint Project token → Сохранить и включить.  
2. `amadeus11-email-worker` раз в ~минуту дренирует `email_outbox`.  
3. Опционально: webhook `https://<домен>/api/email/lettermint-webhook` → `LETTERMINT_WEBHOOK_SECRET`, затем `compose up -d`.

---

## Откат только app-стека комплекса

```bash
./rollback_fresh.sh amadeus11-<complex> /etc/amadeus11/<complex>-env
```

Базу в Dashboard удаляет оператор отдельно. Другие комплексы не трогать.

---

## Состав пакета (без секретов)

| Путь | Назначение |
|------|------------|
| `amadeus11-app-*.tar` | Универсальный образ |
| `compose.universal.yaml` | app + email-worker |
| `apply_fresh_db.sh` / `bin/r1-rc8-db-install.mjs` | Полная чистая БД |
| `bin/r1-first-boot.mjs` | Первый админ (бандл, Node 18+) |
| `bin/ensure-amadeus11-email-host-env.sh` | Секреты worker/encryption на хосте |
| `supabase/migrations` + `packages/fresh_install` | Полная SQL-цепочка |
| `SHA256SUMS` | Linux POSIX-пути `./…` |

Секреты, заполненные `.env`, дампы и локальная почта в пакет не входят.

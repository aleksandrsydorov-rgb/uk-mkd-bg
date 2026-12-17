# DOM CONTROL V1.0.0 — установка комплекса на чистый VPS

Продукт: **DOM CONTROL V1.0.0**.  
Имя комплекса (например «Amadeus 11») задаётся при установке/в мастере и отображается в интерфейсе этого комплекса — оно **не** зашито в образ.

Один Docker-образ `dom-control:1.0.0` и один пакет на все комплексы. Каждый комплекс = свой проект Supabase, домен, порт, host env, Compose project (`-p`), первый администратор.

**Этот документ не означает VPS PASS.** Приёмка (реальное письмо, вход администратора, мастер) — отдельный шаг оператора.

### Требования хоста

- Linux amd64
- Docker + Compose plugin
- **Node.js 22+** (для `bin/*.mjs` и `apply_fresh_db.sh`; `npm install` на VPS не нужен)
- `psql` в PATH
- обратный прокси с TLS (nginx/Caddy)

Пакет: `/opt/dom-control/dom_control_v1.0.0` (путь после копирования архива на сервер).

---

## 1) Пакеты на чистом VPS

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg openssl postgresql-client

# Docker (если ещё нет) — официальный репозиторий Docker для вашего дистрибутива
# Node.js 22+ (пример через NodeSource или пакет дистрибутива ≥ 22)
node -v   # должно быть v22.x или новее
docker --version
docker compose version
psql --version
```

---

## 2) Распаковка пакета и проверка

```bash
sudo mkdir -p /opt/dom-control
# скопируйте каталог релизного пакета целиком:
#   sudo cp -a /path/to/dom_control_v1.0.0 /opt/dom-control/
cd /opt/dom-control/dom_control_v1.0.0
sha256sum -c --quiet SHA256SUMS && echo ALL_HASHES_OK
docker load -i dom-control-1.0.0.tar
docker image inspect dom-control:1.0.0 --format '{{.Id}}'
# сверьте IMAGE_ID с IMAGE_META.txt
```

Дальше для **каждого** комплекса повторяйте шаги 3–9 с новым ref, доменом, портом и именами файлов. Подставьте свой `<complex-id>` (латиница, без пробелов), например `amadeus11` для первого комплекса.

---

## 3) Новый проект Supabase + Auth SMTP (приглашение администратора)

1. Создайте **новый** empty Supabase project (новый ref). Не используйте старые production ref.
2. Dashboard → Authentication → URL configuration:
   - Site URL = `https://<домен-комплекса>`
   - Redirect URLs:
     - `https://<домен>/auth/callback`
     - `https://<домен>/auth/first-admin`
     - `https://<домен>/auth/update-password`
     - `https://<домен>/auth/invite`
     - `https://<домен>/auth/staff-invite`
3. Authentication → SMTP: включите **Custom SMTP** (Lettermint или другой).  
   Это почта **только для Auth** (приглашение первого администратора).  
   Почта приложения (сотрудники / уведомления) настраивается позже через UI и `dom-control-email-worker`.
4. Сохраните в закрытое место (не в git): Project URL, anon key, service_role key, DB password, pooler connection string.

---

## 4) Host env для БД (секреты не в shell history)

```bash
sudo mkdir -p /etc/dom-control
sudo install -m 600 /dev/null /etc/dom-control/<complex-id>-db-install.env
sudo cp /opt/dom-control/dom_control_v1.0.0/env.example /etc/dom-control/<complex-id>-db-install.env
sudo chmod 600 /etc/dom-control/<complex-id>-db-install.env
sudoedit /etc/dom-control/<complex-id>-db-install.env
# заполните CONFIRM_PROJECT, DATABASE_URL, DATABASE_PASSWORD, SUPABASE_*
# не вставляйте service_role в команду export — только в этот файл
```

---

## 5) База (полный SQL-пакет + миграции)

```bash
cd /opt/dom-control/dom_control_v1.0.0
umask 077
./apply_fresh_db.sh /etc/dom-control/<complex-id>-db-install.env <NEW_PROJECT_REF>
# ожидайте: FRESH_UNIVERSAL_DB_OK
```

Миграции на уже установленной БД **не** повторяйте. Другие комплексы не трогайте.

---

## 6) Host env приложения + образ Compose

```bash
sudo install -m 600 /dev/null /etc/dom-control/<complex-id>-env
sudo cp /opt/dom-control/dom_control_v1.0.0/env.docker.example /etc/dom-control/<complex-id>-env
sudo chmod 600 /etc/dom-control/<complex-id>-env
sudoedit /etc/dom-control/<complex-id>-env
```

В файле задайте как минимум:

- `AMADEUS_PUBLIC_SUPABASE_URL` / `AMADEUS_PUBLIC_SUPABASE_ANON_KEY` / `AMADEUS_PUBLIC_SITE_URL`
- `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` (только в этом файле)
- `DOM_CONTROL_HOST_PORT` — свободный порт (3081, 3082, …)
- `DOM_CONTROL_APP_IMAGE=dom-control:1.0.0`
- `DOM_CONTROL_ENV_FILE=/etc/dom-control/<complex-id>-env`
- `EMAIL_WORKER_URL=http://dom-control-app:3000/api/email/worker`

Сгенерируйте секреты worker/encryption:

```bash
sudo bash /opt/dom-control/dom_control_v1.0.0/bin/ensure-dom-control-email-host-env.sh \
  /etc/dom-control/<complex-id>-env
```

Запуск:

```bash
cd /opt/dom-control/dom_control_v1.0.0
export DOM_CONTROL_ENV_FILE=/etc/dom-control/<complex-id>-env
docker compose -p dom-control-<complex-id> \
  -f compose.universal.yaml \
  --env-file "$DOM_CONTROL_ENV_FILE" \
  up -d --wait --wait-timeout 120
docker compose -p dom-control-<complex-id> \
  -f compose.universal.yaml \
  --env-file "$DOM_CONTROL_ENV_FILE" \
  ps
# оба сервиса Up/healthy: dom-control-app и dom-control-email-worker
# Lettermint Project API token в env не нужен — Админ → Система → Уведомления

curl -fsS "http://127.0.0.1:<порт>/api/health"
curl -fsS "http://127.0.0.1:<порт>/api/public-config"
# public-config: только supabase_url / anon_key / site_url — без service_role и почтовых секретов
```

Три комплекса = три `-p`, три env-файла, три порта, один `docker load`.

---

## 7) HTTPS

Проксируйте `127.0.0.1:<порт>` на `https://<домен>` (приложение слушает только loopback).  
Сертификат (Let’s Encrypt / ваш CA) настраивает оператор. Site URL и redirect allow list в Supabase Auth должны совпадать с этим доменом.

---

## 8) Первый администратор (Auth SMTP → письмо)

Письмо шлёт **Supabase Auth SMTP**, не `dom-control-email-worker`.

`SUPABASE_ACCESS_TOKEN` **не обязателен**. Без него preflight предупредит (`cloud_smtp_unverified`), а `provision` всё равно вызовет `inviteUserByEmail`.  
Если Auth отклонит отправку, CLI вернёт ошибку и **не** заявит успешную доставку.

Секреты — из host env-файла (не `export …='секрет'` в истории shell):

```bash
cd /opt/dom-control/dom_control_v1.0.0
umask 077

set -a
# подставьте тот же db-install или app env, где уже лежит SERVICE_ROLE (файл mode 600)
. /etc/dom-control/<complex-id>-env
set +a

export FIRST_BOOT_ALLOW_REMOTE=1
export FIRST_BOOT_CONFIRM_PROJECT=<NEW_PROJECT_REF>
# SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY уже из файла выше
# optional: SUPABASE_ACCESS_TOKEN для автопроверки SMTP через Management API

node -v   # 22+
node bin/r1-first-boot.mjs --help
node bin/r1-first-boot.mjs status
node bin/r1-first-boot.mjs smtp-preflight \
  --confirm-project <NEW_PROJECT_REF> \
  --base-url https://<домен>

node bin/r1-first-boot.mjs provision \
  --email 'admin@example.com' \
  --display-name 'Administrator' \
  --base-url https://<домен> \
  --confirm-project <NEW_PROJECT_REF> \
  --token-file /root/dom-control-<complex-id>-first-boot-token.txt
```

Ожидайте строку с `INVITE_EMAIL_SENT` и `delivery=auth_smtp_invite` **только если** Auth API принял invite.  
Откройте письмо → ссылка → `/auth/first-admin` → пароль → первый вход → **мастер нового комплекса** (здесь задайте отображаемое имя комплекса).

Повторный `provision` после закрытия bootstrap должен быть отклонён.

---

## 9) Почта приложения (сотрудники / уведомления) — после мастера

Это отдельный канал от Auth SMTP:

1. Система → Уведомления → отправитель + Lettermint Project token → Сохранить и включить.
2. `dom-control-email-worker` раз в ~минуту дренирует `email_outbox`.
3. Опционально: webhook `https://<домен>/api/email/lettermint-webhook` → `LETTERMINT_WEBHOOK_SECRET`, затем `compose up -d`.

---

## Откат только app-стека комплекса

```bash
cd /opt/dom-control/dom_control_v1.0.0
./rollback_fresh.sh dom-control-<complex-id> /etc/dom-control/<complex-id>-env
```

Базу в Dashboard удаляет оператор отдельно. Другие комплексы не трогать.

---

## Состав пакета (без секретов)

| Путь | Назначение |
|------|------------|
| `dom-control-1.0.0.tar` | Универсальный образ `dom-control:1.0.0` |
| `compose.universal.yaml` | `dom-control-app` + `dom-control-email-worker` |
| `apply_fresh_db.sh` / `bin/r1-rc8-db-install.mjs` | Полная чистая БД |
| `bin/r1-first-boot.mjs` | Первый админ (бандл, **Node.js 22+**) |
| `bin/ensure-dom-control-email-host-env.sh` | Секреты worker/encryption на хосте |
| `supabase/migrations` + `packages/fresh_install` | Полная SQL-цепочка (исторические имена файлов сохранены) |
| `IMAGE_META.txt` / `RELEASE.txt` | Git SHA, Image ID, тег |
| `SHA256SUMS` | Linux POSIX-пути `./…` |

Секреты, заполненные `.env`, дампы и локальная почта в пакет не входят.  
Отдельный fix-пакет и `npm install` на VPS **не** требуются.

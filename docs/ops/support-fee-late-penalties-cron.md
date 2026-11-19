# Support Fee late penalties — automatic schedule

## Status on local stand (:3078)

- `pg_cron` is **not** installed → DB-side `cron.schedule('support-fee-late-penalties', …)` from migrations does not run.
- **Automatic surcharge application is incomplete on this stand**: no host scheduler invokes the HTTP processor here (Vercel cron applies only after deploy).
- Alternate scheduler in-repo: HTTP `GET|POST /api/support-fee/late-penalties` + `vercel.json` `15 22 * * *`. Auth: `CRON_SECRET` / `EMAIL_WORKER_SECRET` / optional `SUPPORT_FEE_CRON_SECRET`. Unauthorized probe on :3078 → `401`.
- UI never calls this path — processing does not depend on opening the admin interface.
- The processor itself (`process_support_fee_late_penalties` / `apply_support_fee_late_penalty`) is implemented and idempotent (including after downtime / missed runs).
- Concurrent safety: migration `20261130345600` — assessment advisory locks + late `idempotency_key` (`sf_late:<assessment_id>`). Verified with `scripts/verify-support-fee-concurrent.mjs` on isolated year 2099 (`ALL_CONCURRENT_CHECKS_PASSED`).

## Architecture (existing)

| Layer | Role |
|---|---|
| `POST/GET /api/support-fee/late-penalties` | Host cron entry (service role → RPC). Independent of admin UI. |
| `process_support_fee_late_penalties(p_as_of)` | Batch; selects open assessments past Sofia year_start; calls per-row apply. |
| Optional `pg_cron` | Same RPC at `15 0 * * *` when extension exists (migration best-effort). |

UI never calls this path.

## Future deploy (no VPS / no new services)

1. Ensure Production env:
   - `CRON_SECRET` (preferred; Vercel injects `Authorization: Bearer …`)
   - or `EMAIL_WORKER_SECRET` / `SUPPORT_FEE_CRON_SECRET`
   - `SUPABASE_SERVICE_ROLE_KEY` + `NEXT_PUBLIC_SUPABASE_URL`
2. `vercel.json` already lists:
   - path `/api/support-fee/late-penalties`
   - schedule `15 22 * * *` (22:15 UTC ≈ 00:15 Europe/Sofia in winter)
3. Deploy the Next app as usual (this file only documents; do not deploy from the stand agent).
4. Smoke (authorized):
   ```http
   GET /api/support-fee/late-penalties
   Authorization: Bearer <CRON_SECRET>
   ```
5. Missed runs: invoke the same endpoint after downtime; re-apply is idempotent per assessment (`already_penalized` / unique ledger guard).

## Hobby plan note

Vercel Hobby allows few daily crons; email already uses one slot. Adding this second cron may require Pro or combining jobs — confirm plan limits before production activate.

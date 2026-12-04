# AMADEUS 11 · production encoding recovery (f63ab11 upgrade)

**Date:** 2026-12-04  
**Production state after upgrade:** DOM CONTROL V1.0.0 · 372 migrations · 115 apartments · app/email healthy.

## Incident

During manual upgrade from `fead778` → `f63ab1105b8a`, migration  
`20261130354600_electricity_legal_month_rates.sql` failed to apply cleanly because lines **604–605**
stored Cyrillic staff role literals in **Windows-1251** instead of **UTF-8**:

- `public.has_staff_role('администрация')`
- `public.has_staff_role('инженер')`

inside `submit_electricity_reading`.

## Production recovery (already performed by platform owner)

1. Converted those two literals to UTF-8 on the production SQL payload.
2. Re-applied the corrected `submit_electricity_reading` function definition separately.
3. Continued upgrade; final registry count **372**; apartments **115**.

Production schema for this function now matches the intended UTF-8 semantics.  
**No further production migration for this encoding fix is required.**

## Repository corrective actions

1. Source file `supabase/migrations/20261130354600_electricity_legal_month_rates.sql` corrected to UTF-8 (same SQL semantics).
2. Full SQL audit (`supabase/migrations` + `supabase/packages`) for valid UTF-8.
3. Mandatory gate: `npm run gate:migrations-utf8` / `scripts/check-migrations-utf8.mjs` (blocks pack/release on failure).
4. Upgrade packer refuses to build when the gate fails.
5. Safe apply script records each migration version immediately after success and supports resume.

## Do not

- Re-run migration `20261130354600` on production.
- Create a new migration solely to rewrite encoding already repaired in production.
- Touch VPS / production DB from local automation for this recovery.

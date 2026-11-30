-- Diagnose: apartments that store ideal_parts_percent ×1000 (e.g. 1212 instead of 1.212).
-- Guard: only rows with ideal_parts_percent > 100 that still match area share after ÷1000.
-- Re-run safe: after correction values are ≤100, so the predicate matches 0 rows.

begin;

-- Snapshot for operators (read-only diagnostics; no secrets).
do $diag$
declare
  v_candidates integer;
begin
  select count(*)::integer into v_candidates
  from public.properties p
  where p.archived_at is null
    and p.ideal_parts_percent is not null
    and p.ideal_parts_percent > 100
    and abs(
      (p.ideal_parts_percent / 1000.0)
      - (
        p.area_sqm
        / nullif(
          (select sum(x.area_sqm) from public.properties x where x.archived_at is null),
          0
        )
        * 100
      )
    ) < 0.05;
  raise notice 'fix_ideal_parts_milli_scale: candidate_rows=%', v_candidates;
end;
$diag$;

update public.properties p
set ideal_parts_percent = round((p.ideal_parts_percent / 1000.0)::numeric, 6)
where p.archived_at is null
  and p.ideal_parts_percent is not null
  and p.ideal_parts_percent > 100
  and abs(
    (p.ideal_parts_percent / 1000.0)
    - (
      p.area_sqm
      / nullif(
        (select sum(x.area_sqm) from public.properties x where x.archived_at is null),
        0
      )
      * 100
    )
  ) < 0.05;

-- Ensure poll denominator is always 100% of the complex (idempotent).
create or replace function public.poll_building_total_weight()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select 100::numeric;
$$;

revoke all on function public.poll_building_total_weight() from public;
revoke all on function public.poll_building_total_weight() from anon;
revoke all on function public.poll_building_total_weight() from authenticated;

commit;

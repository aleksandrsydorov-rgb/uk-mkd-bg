-- Cleaning / field cabinets: ensure active cleaners (and gardener/engineer peers)
-- can self-claim requests in their default category scope.
-- Without this, staff_work_capabilities defaults (false + empty categories) hide
-- claimable cleaning requests under «Мои задачи → Доступные заявки».

begin;

-- Primary or secondary role: cleaner → category уборка
insert into public.staff_work_capabilities as c (
  staff_id,
  can_self_claim_requests,
  can_receive_work_orders,
  updated_at
)
select
  s.id,
  true,
  true,
  now()
from public.staff as s
where s.active is true
  and (
    s.role = 'уборщик'
    or 'уборщик' = any (coalesce(s.secondary_roles, '{}'::text[]))
  )
on conflict (staff_id) do update
set
  can_self_claim_requests = true,
  can_receive_work_orders = true,
  updated_at = now();

insert into public.staff_request_category_scope (staff_id, category)
select s.id, 'уборка'
from public.staff as s
where s.active is true
  and (
    s.role = 'уборщик'
    or 'уборщик' = any (coalesce(s.secondary_roles, '{}'::text[]))
  )
on conflict (staff_id, category) do nothing;

-- Gardener: озеленение
insert into public.staff_work_capabilities as c (
  staff_id,
  can_self_claim_requests,
  can_receive_work_orders,
  updated_at
)
select s.id, true, true, now()
from public.staff as s
where s.active is true
  and (
    s.role = 'садовник'
    or 'садовник' = any (coalesce(s.secondary_roles, '{}'::text[]))
  )
on conflict (staff_id) do update
set
  can_self_claim_requests = true,
  can_receive_work_orders = true,
  updated_at = now();

insert into public.staff_request_category_scope (staff_id, category)
select s.id, 'озеленение'
from public.staff as s
where s.active is true
  and (
    s.role = 'садовник'
    or 'садовник' = any (coalesce(s.secondary_roles, '{}'::text[]))
  )
on conflict (staff_id, category) do nothing;

-- Engineer: technical categories (add missing; do not delete custom scopes)
insert into public.staff_work_capabilities as c (
  staff_id,
  can_self_claim_requests,
  can_receive_work_orders,
  updated_at
)
select s.id, true, true, now()
from public.staff as s
where s.active is true
  and (
    s.role = 'инженер'
    or 'инженер' = any (coalesce(s.secondary_roles, '{}'::text[]))
  )
on conflict (staff_id) do update
set
  can_self_claim_requests = true,
  can_receive_work_orders = true,
  updated_at = now();

insert into public.staff_request_category_scope (staff_id, category)
select s.id, v.category
from public.staff as s
cross join (
  values
    ('сантехника'),
    ('электрика'),
    ('отопление'),
    ('другое')
) as v(category)
where s.active is true
  and (
    s.role = 'инженер'
    or 'инженер' = any (coalesce(s.secondary_roles, '{}'::text[]))
  )
on conflict (staff_id, category) do nothing;

commit;

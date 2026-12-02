-- Owner request card: labor cost + linked expenses (amounts / receipts).

begin;

create or replace function public.owner_list_request_work_finance(p_request_ids bigint[])
returns table (
  request_id bigint,
  labor_cost_eur numeric,
  work_order_id uuid,
  work_order_status text,
  expense_id bigint,
  expense_title text,
  expense_amount numeric,
  expense_status text,
  receipt_absent boolean,
  photo_urls text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null then
    raise exception 'owner_list_request_work_finance: not authenticated'
      using errcode = '28000';
  end if;
  if p_request_ids is null or cardinality(p_request_ids) = 0 then
    return;
  end if;

  return query
  select
    r.id as request_id,
    wo.labor_cost_eur,
    wo.id as work_order_id,
    wo.status as work_order_status,
    e.id as expense_id,
    e.title as expense_title,
    e.amount as expense_amount,
    e.status as expense_status,
    coalesce(e.receipt_absent, false) as receipt_absent,
    coalesce(e.photo_urls, array[]::text[]) as photo_urls
  from public.requests as r
  left join public.work_orders as wo
    on wo.request_id = r.id
  left join public.uk_expenses as e
    on e.work_order_id = wo.id
  where r.id = any (p_request_ids)
    and r.property_id is not null
    and public.owns_property(r.property_id)
  order by r.id, wo.completed_at nulls last, e.expense_date nulls last, e.id;
end;
$fn$;

revoke all on function public.owner_list_request_work_finance(bigint[]) from public, anon;
grant execute on function public.owner_list_request_work_finance(bigint[]) to authenticated;

comment on function public.owner_list_request_work_finance(bigint[]) is
  'Owner-visible labor cost and work-order expenses for owned property requests.';

commit;

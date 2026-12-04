-- Owner apartment deposit wallet: top-up, spend on bills, manual debit, refund.

begin;

create table if not exists public.owner_deposit_accounts (
  property_id bigint primary key
    references public.properties (id) on delete restrict,
  balance_eur numeric(12, 2) not null default 0
    constraint owner_deposit_accounts_balance_check check (balance_eur >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.owner_deposit_ledger (
  id uuid primary key default gen_random_uuid(),
  property_id bigint not null
    references public.properties (id) on delete restrict,
  kind text not null
    constraint owner_deposit_ledger_kind_check
      check (kind in (
        'top_up',
        'top_up_request',
        'spend',
        'manual_debit',
        'refund',
        'refund_request'
      )),
  status text not null default 'posted'
    constraint owner_deposit_ledger_status_check
      check (status in ('pending', 'posted', 'rejected', 'cancelled')),
  amount_eur numeric(12, 2) not null
    constraint owner_deposit_ledger_amount_check check (amount_eur > 0),
  reason text null,
  note text null,
  attachment_paths text[] null,
  actor_email text null,
  target_module text null
    constraint owner_deposit_ledger_target_module_check
      check (
        target_module is null
        or target_module in (
          'water', 'electricity', 'internet', 'support_fee', 'capital_repair'
        )
      ),
  target_ledger_id text null,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz null,
  decided_by_email text null,
  constraint owner_deposit_ledger_idempotency_key_unique unique (idempotency_key)
);

create index if not exists owner_deposit_ledger_property_idx
  on public.owner_deposit_ledger (property_id, created_at desc);

create index if not exists owner_deposit_ledger_pending_idx
  on public.owner_deposit_ledger (status, created_at desc)
  where status = 'pending';

alter table public.owner_deposit_accounts enable row level security;
alter table public.owner_deposit_ledger enable row level security;

revoke all on table public.owner_deposit_accounts from public, anon;
revoke all on table public.owner_deposit_ledger from public, anon;
grant select on table public.owner_deposit_accounts to authenticated;
grant select on table public.owner_deposit_ledger to authenticated;

drop policy if exists owner_deposit_accounts_select on public.owner_deposit_accounts;
create policy owner_deposit_accounts_select
  on public.owner_deposit_accounts
  for select
  to authenticated
  using (
    public.owns_property(property_id)
    or public.has_staff_role(
      convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
    )
    or public.has_staff_role(
      convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8') -- бухгалтер
    )
  );

drop policy if exists owner_deposit_ledger_select on public.owner_deposit_ledger;
create policy owner_deposit_ledger_select
  on public.owner_deposit_ledger
  for select
  to authenticated
  using (
    public.owns_property(property_id)
    or public.has_staff_role(
      convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
    )
    or public.has_staff_role(
      convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8')
    )
  );

create or replace function public.owner_deposit_ensure_account(p_property_id bigint)
returns public.owner_deposit_accounts
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.owner_deposit_accounts%rowtype;
begin
  insert into public.owner_deposit_accounts (property_id)
  values (p_property_id)
  on conflict (property_id) do nothing;

  select a.* into v_row
  from public.owner_deposit_accounts as a
  where a.property_id = p_property_id
  for update;

  return v_row;
end;
$fn$;

revoke all on function public.owner_deposit_ensure_account(bigint) from public, anon;

create or replace function public.owner_deposit_finance_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    public.has_staff_role(
      convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
    )
    or public.has_staff_role(
      convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8')
    );
$fn$;

create or replace function public.get_owner_deposit_balance(p_property_id bigint)
returns table (
  property_id bigint,
  balance_eur numeric,
  pending_top_up_eur numeric,
  pending_refund_eur numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null then
    raise exception 'get_owner_deposit_balance: not authenticated'
      using errcode = '28000';
  end if;
  if not public.owns_property(p_property_id)
     and not public.owner_deposit_finance_staff() then
    raise exception 'get_owner_deposit_balance: not allowed'
      using errcode = '42501';
  end if;

  return query
  select
    p_property_id,
    coalesce((
      select a.balance_eur from public.owner_deposit_accounts as a
      where a.property_id = p_property_id
    ), 0)::numeric,
    coalesce((
      select sum(l.amount_eur) from public.owner_deposit_ledger as l
      where l.property_id = p_property_id
        and l.kind = 'top_up_request'
        and l.status = 'pending'
    ), 0)::numeric,
    coalesce((
      select sum(l.amount_eur) from public.owner_deposit_ledger as l
      where l.property_id = p_property_id
        and l.kind = 'refund_request'
        and l.status = 'pending'
    ), 0)::numeric;
end;
$fn$;

revoke all on function public.get_owner_deposit_balance(bigint) from public, anon;
grant execute on function public.get_owner_deposit_balance(bigint) to authenticated;

create or replace function public.owner_list_deposit_ledger(
  p_property_id bigint,
  p_limit integer default 50
)
returns setof public.owner_deposit_ledger
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
begin
  if auth.uid() is null then
    raise exception 'owner_list_deposit_ledger: not authenticated'
      using errcode = '28000';
  end if;
  if not public.owns_property(p_property_id)
     and not public.owner_deposit_finance_staff() then
    raise exception 'owner_list_deposit_ledger: not allowed'
      using errcode = '42501';
  end if;

  return query
  select l.*
  from public.owner_deposit_ledger as l
  where l.property_id = p_property_id
  order by l.created_at desc
  limit v_limit;
end;
$fn$;

revoke all on function public.owner_list_deposit_ledger(bigint, integer) from public, anon;
grant execute on function public.owner_list_deposit_ledger(bigint, integer) to authenticated;

create or replace function public.admin_owner_deposit_top_up(
  p_property_id bigint,
  p_amount_eur numeric,
  p_note text default null,
  p_idempotency_key uuid default null
)
returns public.owner_deposit_ledger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_amount numeric := round(coalesce(p_amount_eur, 0), 2);
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_acc public.owner_deposit_accounts%rowtype;
  v_row public.owner_deposit_ledger%rowtype;
begin
  if auth.uid() is null then
    raise exception 'admin_owner_deposit_top_up: not authenticated'
      using errcode = '28000';
  end if;
  if not public.owner_deposit_finance_staff() then
    raise exception 'admin_owner_deposit_top_up: not allowed'
      using errcode = '42501';
  end if;
  if p_property_id is null or not exists (select 1 from public.properties p where p.id = p_property_id) then
    raise exception 'admin_owner_deposit_top_up: property not found'
      using errcode = 'P0002';
  end if;
  if v_amount <= 0 then
    raise exception 'admin_owner_deposit_top_up: amount must be > 0'
      using errcode = '22023';
  end if;

  select l.* into v_row
  from public.owner_deposit_ledger as l
  where l.idempotency_key = v_key;
  if found then
    return v_row;
  end if;

  v_acc := public.owner_deposit_ensure_account(p_property_id);

  insert into public.owner_deposit_ledger (
    property_id, kind, status, amount_eur, note, actor_email, idempotency_key
  ) values (
    p_property_id, 'top_up', 'posted', v_amount,
    nullif(btrim(coalesce(p_note, '')), ''), v_email, v_key
  )
  returning * into v_row;

  update public.owner_deposit_accounts as a
     set balance_eur = a.balance_eur + v_amount,
         updated_at = now()
   where a.property_id = p_property_id;

  return v_row;
end;
$fn$;

revoke all on function public.admin_owner_deposit_top_up(bigint, numeric, text, uuid) from public, anon;
grant execute on function public.admin_owner_deposit_top_up(bigint, numeric, text, uuid) to authenticated;

create or replace function public.owner_request_deposit_top_up(
  p_property_id bigint,
  p_amount_eur numeric,
  p_note text default null,
  p_idempotency_key uuid default null
)
returns public.owner_deposit_ledger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_amount numeric := round(coalesce(p_amount_eur, 0), 2);
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_row public.owner_deposit_ledger%rowtype;
begin
  if auth.uid() is null then
    raise exception 'owner_request_deposit_top_up: not authenticated'
      using errcode = '28000';
  end if;
  if not public.owns_property(p_property_id) then
    raise exception 'owner_request_deposit_top_up: not allowed'
      using errcode = '42501';
  end if;
  if v_amount <= 0 then
    raise exception 'owner_request_deposit_top_up: amount must be > 0'
      using errcode = '22023';
  end if;

  select l.* into v_row
  from public.owner_deposit_ledger as l
  where l.idempotency_key = v_key;
  if found then
    return v_row;
  end if;

  perform public.owner_deposit_ensure_account(p_property_id);

  insert into public.owner_deposit_ledger (
    property_id, kind, status, amount_eur, note, actor_email, idempotency_key
  ) values (
    p_property_id, 'top_up_request', 'pending', v_amount,
    nullif(btrim(coalesce(p_note, '')), ''), v_email, v_key
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.owner_request_deposit_top_up(bigint, numeric, text, uuid) from public, anon;
grant execute on function public.owner_request_deposit_top_up(bigint, numeric, text, uuid) to authenticated;

create or replace function public.admin_decide_deposit_top_up_request(
  p_ledger_id uuid,
  p_approve boolean,
  p_decision_note text default null
)
returns public.owner_deposit_ledger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_row public.owner_deposit_ledger%rowtype;
begin
  if not public.owner_deposit_finance_staff() then
    raise exception 'admin_decide_deposit_top_up_request: not allowed'
      using errcode = '42501';
  end if;

  select l.* into v_row
  from public.owner_deposit_ledger as l
  where l.id = p_ledger_id
  for update;

  if not found or v_row.kind is distinct from 'top_up_request' or v_row.status is distinct from 'pending' then
    raise exception 'admin_decide_deposit_top_up_request: not pending'
      using errcode = 'P0001';
  end if;

  if coalesce(p_approve, false) then
    perform public.owner_deposit_ensure_account(v_row.property_id);
    update public.owner_deposit_accounts as a
       set balance_eur = a.balance_eur + v_row.amount_eur,
           updated_at = now()
     where a.property_id = v_row.property_id;

    update public.owner_deposit_ledger as l
       set status = 'posted',
           kind = 'top_up',
           note = coalesce(nullif(btrim(coalesce(p_decision_note, '')), ''), l.note),
           decided_at = now(),
           decided_by_email = v_email
     where l.id = v_row.id
    returning * into v_row;
  else
    update public.owner_deposit_ledger as l
       set status = 'rejected',
           note = coalesce(nullif(btrim(coalesce(p_decision_note, '')), ''), l.note),
           decided_at = now(),
           decided_by_email = v_email
     where l.id = v_row.id
    returning * into v_row;
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.admin_decide_deposit_top_up_request(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decide_deposit_top_up_request(uuid, boolean, text) to authenticated;

create or replace function public.admin_owner_deposit_manual_debit(
  p_property_id bigint,
  p_amount_eur numeric,
  p_reason text,
  p_attachment_paths text[] default null,
  p_note text default null,
  p_idempotency_key uuid default null
)
returns public.owner_deposit_ledger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_amount numeric := round(coalesce(p_amount_eur, 0), 2);
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_acc public.owner_deposit_accounts%rowtype;
  v_row public.owner_deposit_ledger%rowtype;
begin
  if not public.owner_deposit_finance_staff() then
    raise exception 'admin_owner_deposit_manual_debit: not allowed'
      using errcode = '42501';
  end if;
  if v_amount <= 0 then
    raise exception 'admin_owner_deposit_manual_debit: amount must be > 0'
      using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'admin_owner_deposit_manual_debit: reason required'
      using errcode = '22023';
  end if;

  select l.* into v_row
  from public.owner_deposit_ledger as l
  where l.idempotency_key = v_key;
  if found then
    return v_row;
  end if;

  v_acc := public.owner_deposit_ensure_account(p_property_id);
  if v_acc.balance_eur < v_amount then
    raise exception 'admin_owner_deposit_manual_debit: insufficient balance'
      using errcode = 'P0001';
  end if;

  insert into public.owner_deposit_ledger (
    property_id, kind, status, amount_eur, reason, note,
    attachment_paths, actor_email, idempotency_key
  ) values (
    p_property_id, 'manual_debit', 'posted', v_amount, v_reason,
    nullif(btrim(coalesce(p_note, '')), ''),
    nullif(p_attachment_paths, '{}'::text[]),
    v_email, v_key
  )
  returning * into v_row;

  update public.owner_deposit_accounts as a
     set balance_eur = a.balance_eur - v_amount,
         updated_at = now()
   where a.property_id = p_property_id;

  return v_row;
end;
$fn$;

revoke all on function public.admin_owner_deposit_manual_debit(bigint, numeric, text, text[], text, uuid)
  from public, anon;
grant execute on function public.admin_owner_deposit_manual_debit(bigint, numeric, text, text[], text, uuid)
  to authenticated;

create or replace function public.owner_request_deposit_refund(
  p_property_id bigint,
  p_amount_eur numeric,
  p_note text default null,
  p_idempotency_key uuid default null
)
returns public.owner_deposit_ledger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_amount numeric := round(coalesce(p_amount_eur, 0), 2);
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_acc public.owner_deposit_accounts%rowtype;
  v_row public.owner_deposit_ledger%rowtype;
  v_pending numeric;
begin
  if not public.owns_property(p_property_id) then
    raise exception 'owner_request_deposit_refund: not allowed'
      using errcode = '42501';
  end if;
  if v_amount <= 0 then
    raise exception 'owner_request_deposit_refund: amount must be > 0'
      using errcode = '22023';
  end if;

  select l.* into v_row
  from public.owner_deposit_ledger as l
  where l.idempotency_key = v_key;
  if found then
    return v_row;
  end if;

  v_acc := public.owner_deposit_ensure_account(p_property_id);
  select coalesce(sum(l.amount_eur), 0) into v_pending
  from public.owner_deposit_ledger as l
  where l.property_id = p_property_id
    and l.kind = 'refund_request'
    and l.status = 'pending';

  if v_acc.balance_eur - v_pending < v_amount then
    raise exception 'owner_request_deposit_refund: insufficient balance'
      using errcode = 'P0001';
  end if;

  insert into public.owner_deposit_ledger (
    property_id, kind, status, amount_eur, note, actor_email, idempotency_key
  ) values (
    p_property_id, 'refund_request', 'pending', v_amount,
    nullif(btrim(coalesce(p_note, '')), ''), v_email, v_key
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.owner_request_deposit_refund(bigint, numeric, text, uuid) from public, anon;
grant execute on function public.owner_request_deposit_refund(bigint, numeric, text, uuid) to authenticated;

create or replace function public.admin_decide_deposit_refund_request(
  p_ledger_id uuid,
  p_approve boolean,
  p_decision_note text default null
)
returns public.owner_deposit_ledger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_row public.owner_deposit_ledger%rowtype;
  v_acc public.owner_deposit_accounts%rowtype;
begin
  if not public.owner_deposit_finance_staff() then
    raise exception 'admin_decide_deposit_refund_request: not allowed'
      using errcode = '42501';
  end if;

  select l.* into v_row
  from public.owner_deposit_ledger as l
  where l.id = p_ledger_id
  for update;

  if not found or v_row.kind is distinct from 'refund_request' or v_row.status is distinct from 'pending' then
    raise exception 'admin_decide_deposit_refund_request: not pending'
      using errcode = 'P0001';
  end if;

  if coalesce(p_approve, false) then
    v_acc := public.owner_deposit_ensure_account(v_row.property_id);
    if v_acc.balance_eur < v_row.amount_eur then
      raise exception 'admin_decide_deposit_refund_request: insufficient balance'
        using errcode = 'P0001';
    end if;

    update public.owner_deposit_accounts as a
       set balance_eur = a.balance_eur - v_row.amount_eur,
           updated_at = now()
     where a.property_id = v_row.property_id;

    update public.owner_deposit_ledger as l
       set status = 'posted',
           kind = 'refund',
           note = coalesce(nullif(btrim(coalesce(p_decision_note, '')), ''), l.note),
           decided_at = now(),
           decided_by_email = v_email
     where l.id = v_row.id
    returning * into v_row;
  else
    update public.owner_deposit_ledger as l
       set status = 'rejected',
           note = coalesce(nullif(btrim(coalesce(p_decision_note, '')), ''), l.note),
           decided_at = now(),
           decided_by_email = v_email
     where l.id = v_row.id
    returning * into v_row;
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.admin_decide_deposit_refund_request(uuid, boolean, text) from public, anon;
grant execute on function public.admin_decide_deposit_refund_request(uuid, boolean, text) to authenticated;

-- Pay a platform bill using deposit (atomic spend + module payment).
-- ledger_id is text: utility ledgers use uuid, support_fee uses bigint.
create or replace function public.pay_from_owner_deposit(
  p_property_id bigint,
  p_module text,
  p_amount_eur numeric,
  p_note text default null,
  p_idempotency_key uuid default null
)
returns table (
  ledger_id text,
  property_id bigint,
  amount_eur numeric,
  note text,
  created_at timestamptz,
  deposit_ledger_id uuid
)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_amount numeric := round(coalesce(p_amount_eur, 0), 2);
  v_module text := nullif(btrim(coalesce(p_module, '')), '');
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_spend_key uuid := v_key;
  v_acc public.owner_deposit_accounts%rowtype;
  v_dep public.owner_deposit_ledger%rowtype;
  v_pay_ledger text;
  v_pay_uuid uuid;
  v_pay_created timestamptz;
  v_pay_note text;
  v_support jsonb;
begin
  if not public.owner_deposit_finance_staff() then
    raise exception 'pay_from_owner_deposit: not allowed'
      using errcode = '42501';
  end if;
  if v_module is null or v_module not in (
    'water', 'electricity', 'internet', 'support_fee', 'capital_repair'
  ) then
    raise exception 'pay_from_owner_deposit: invalid module'
      using errcode = '22023';
  end if;
  if v_amount <= 0 then
    raise exception 'pay_from_owner_deposit: amount must be > 0'
      using errcode = '22023';
  end if;

  select l.* into v_dep
  from public.owner_deposit_ledger as l
  where l.idempotency_key = v_spend_key
    and l.kind = 'spend';
  if found then
    ledger_id := v_dep.target_ledger_id;
    property_id := v_dep.property_id;
    amount_eur := v_dep.amount_eur;
    note := v_dep.note;
    created_at := v_dep.created_at;
    deposit_ledger_id := v_dep.id;
    return next;
    return;
  end if;

  v_acc := public.owner_deposit_ensure_account(p_property_id);
  if v_acc.balance_eur < v_amount then
    raise exception 'pay_from_owner_deposit: insufficient balance'
      using errcode = 'P0001';
  end if;

  insert into public.owner_deposit_ledger (
    property_id, kind, status, amount_eur, note, actor_email,
    target_module, idempotency_key
  ) values (
    p_property_id, 'spend', 'posted', v_amount,
    nullif(btrim(coalesce(p_note, '')), ''), v_email,
    v_module, v_spend_key
  )
  returning * into v_dep;

  update public.owner_deposit_accounts as a
     set balance_eur = a.balance_eur - v_amount,
         updated_at = now()
   where a.property_id = p_property_id;

  if v_module = 'water' then
    select r.ledger_id, r.note, r.created_at
      into v_pay_uuid, v_pay_note, v_pay_created
    from public.record_water_payment(p_property_id, v_amount, p_note, v_key) as r;
    v_pay_ledger := v_pay_uuid::text;
  elsif v_module = 'electricity' then
    select r.ledger_id, r.note, r.created_at
      into v_pay_uuid, v_pay_note, v_pay_created
    from public.record_electricity_payment(p_property_id, v_amount, p_note, v_key) as r;
    v_pay_ledger := v_pay_uuid::text;
  elsif v_module = 'internet' then
    select r.ledger_id, r.note, r.created_at
      into v_pay_uuid, v_pay_note, v_pay_created
    from public.record_internet_payment(p_property_id, v_amount, p_note, v_key) as r;
    v_pay_ledger := v_pay_uuid::text;
  elsif v_module = 'capital_repair' then
    select r.ledger_id, r.note, r.created_at
      into v_pay_uuid, v_pay_note, v_pay_created
    from public.record_capital_repair_payment(p_property_id, v_amount, p_note, v_key) as r;
    v_pay_ledger := v_pay_uuid::text;
  else
    v_support := public.record_support_payment(p_property_id, v_amount, p_note, v_key);
    v_pay_ledger := nullif(v_support ->> 'ledger_id', '');
    v_pay_note := coalesce(v_support ->> 'note', p_note);
    v_pay_created := coalesce((v_support ->> 'created_at')::timestamptz, now());
  end if;

  update public.owner_deposit_ledger as l
     set target_ledger_id = v_pay_ledger
   where l.id = v_dep.id
  returning * into v_dep;

  ledger_id := v_pay_ledger;
  property_id := p_property_id;
  amount_eur := v_amount;
  note := v_pay_note;
  created_at := coalesce(v_pay_created, now());
  deposit_ledger_id := v_dep.id;
  return next;
end;
$fn$;

revoke all on function public.pay_from_owner_deposit(bigint, text, numeric, text, uuid)
  from public, anon;
grant execute on function public.pay_from_owner_deposit(bigint, text, numeric, text, uuid)
  to authenticated;

create or replace function public.admin_list_pending_deposit_requests(p_limit integer default 100)
returns setof public.owner_deposit_ledger
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 300));
begin
  if not public.owner_deposit_finance_staff() then
    raise exception 'admin_list_pending_deposit_requests: not allowed'
      using errcode = '42501';
  end if;

  return query
  select l.*
  from public.owner_deposit_ledger as l
  where l.status = 'pending'
    and l.kind in ('top_up_request', 'refund_request')
  order by l.created_at asc
  limit v_limit;
end;
$fn$;

revoke all on function public.admin_list_pending_deposit_requests(integer) from public, anon;
grant execute on function public.admin_list_pending_deposit_requests(integer) to authenticated;

-- Optional receipt / invoice attachments for manual deposit debit.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'owner-deposit-attachments',
  'owner-deposit-attachments',
  false,
  10485760,
  array[
    'application/pdf',
    'image/jpeg', 'image/png', 'image/webp', 'image/gif'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_write_owner_deposit_attachment(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if p_name is null or position('..' in p_name) > 0 then
    return false;
  end if;
  if p_name !~ '^deposits/[0-9]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$' then
    return false;
  end if;
  return public.owner_deposit_finance_staff();
end;
$fn$;

revoke all on function public.can_write_owner_deposit_attachment(text) from public, anon;
grant execute on function public.can_write_owner_deposit_attachment(text) to authenticated;

create or replace function public.can_read_owner_deposit_attachment(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    p_name is not null
    and position('..' in p_name) = 0
    and p_name ~ '^deposits/[0-9]+/'
    and (
      public.owner_deposit_finance_staff()
      or public.owns_property(
        nullif(split_part(p_name, '/', 2), '')::bigint
      )
    );
$fn$;

revoke all on function public.can_read_owner_deposit_attachment(text) from public, anon;
grant execute on function public.can_read_owner_deposit_attachment(text) to authenticated;

drop policy if exists owner_deposit_attachments_select on storage.objects;
create policy owner_deposit_attachments_select
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'owner-deposit-attachments'
    and public.can_read_owner_deposit_attachment(name)
  );

drop policy if exists owner_deposit_attachments_insert on storage.objects;
create policy owner_deposit_attachments_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'owner-deposit-attachments'
    and public.can_write_owner_deposit_attachment(name)
  );

drop policy if exists owner_deposit_attachments_update on storage.objects;
create policy owner_deposit_attachments_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'owner-deposit-attachments'
    and public.can_write_owner_deposit_attachment(name)
  )
  with check (
    bucket_id = 'owner-deposit-attachments'
    and public.can_write_owner_deposit_attachment(name)
  );

drop policy if exists owner_deposit_attachments_delete on storage.objects;
create policy owner_deposit_attachments_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'owner-deposit-attachments'
    and public.can_write_owner_deposit_attachment(name)
  );

commit;

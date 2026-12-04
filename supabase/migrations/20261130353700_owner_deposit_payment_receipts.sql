-- Receipts for owner deposit top-ups (module owner_deposit).

begin;

alter table public.payment_receipts
  drop constraint if exists payment_receipts_source_module_check;

alter table public.payment_receipts
  add constraint payment_receipts_source_module_check
  check (
    source_module = any (
      array[
        'water'::text,
        'electricity'::text,
        'internet'::text,
        'support_fee'::text,
        'capital_repair'::text,
        'owner_deposit'::text
      ]
    )
  );

create or replace function public.payment_receipt_service_label_bg(p_module text)
returns text
language sql
immutable
set search_path = ''
as $fn$
  select case p_module
    when 'water' then 'Водоснабдяване'
    when 'electricity' then 'Електроенергия'
    when 'internet' then 'Интернет'
    when 'support_fee' then 'Такса поддръжка'
    when 'capital_repair' then 'Капитален ремонт'
    when 'owner_deposit' then 'Депозит на собственик'
    else p_module
  end;
$fn$;

create or replace function public.issue_payment_receipt_for_existing_payment(
  p_source_module text,
  p_ledger_id text,
  p_payer_name text default null,
  p_payment_method text default null,
  p_external_refs jsonb default null,
  p_is_advance boolean default false,
  p_purpose_override text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := nullif(btrim(auth.email()), '');
  v_amount numeric;
  v_note text;
  v_property_id bigint;
  v_recorded text;
  v_payment_at timestamptz;
  v_kind text;
begin
  if v_email is null or not public.can_manage_payment_receipts() then
    raise exception 'Not authorized.';
  end if;

  if p_source_module = 'water' then
    select l.amount_eur, l.note, l.property_id, l.recorded_by_email, l.created_at, l.kind
      into v_amount, v_note, v_property_id, v_recorded, v_payment_at, v_kind
    from public.water_ledger as l where l.id::text = p_ledger_id;
  elsif p_source_module = 'electricity' then
    select l.amount_eur, l.note, l.property_id, l.recorded_by_email, l.created_at, l.kind
      into v_amount, v_note, v_property_id, v_recorded, v_payment_at, v_kind
    from public.electricity_ledger as l where l.id::text = p_ledger_id;
  elsif p_source_module = 'internet' then
    select l.amount_eur, l.note, l.property_id, l.recorded_by_email, l.created_at, l.kind
      into v_amount, v_note, v_property_id, v_recorded, v_payment_at, v_kind
    from public.internet_ledger as l where l.id::text = p_ledger_id;
  elsif p_source_module = 'capital_repair' then
    select l.amount_eur, l.note, l.property_id, l.recorded_by_email, l.created_at, l.kind
      into v_amount, v_note, v_property_id, v_recorded, v_payment_at, v_kind
    from public.capital_repair_ledger as l where l.id::text = p_ledger_id;
  elsif p_source_module = 'support_fee' then
    select l.amount, l.note, l.property_id, l.recorded_by, l.created_at, l.kind
      into v_amount, v_note, v_property_id, v_recorded, v_payment_at, v_kind
    from public.support_fee_ledger as l where l.id::text = p_ledger_id;
  elsif p_source_module = 'owner_deposit' then
    select l.amount_eur, l.note, l.property_id, l.actor_email, l.created_at, l.kind
      into v_amount, v_note, v_property_id, v_recorded, v_payment_at, v_kind
    from public.owner_deposit_ledger as l where l.id::text = p_ledger_id;
  else
    raise exception 'payment_receipt: unknown module' using errcode = '22023';
  end if;

  if v_property_id is null then
    raise exception 'payment_receipt: payment not found' using errcode = 'P0002';
  end if;

  if p_source_module = 'owner_deposit' then
    if v_kind is distinct from 'top_up' then
      raise exception 'payment_receipt: not a deposit top-up row' using errcode = '22023';
    end if;
  elsif v_kind is distinct from 'payment' then
    raise exception 'payment_receipt: not a payment row' using errcode = '22023';
  end if;

  return public.ensure_payment_receipt_for_ledger(
    p_source_module, p_ledger_id, v_property_id, v_amount, v_note,
    coalesce(v_recorded, v_email), v_payment_at, null,
    p_payer_name, p_payment_method, p_external_refs, p_is_advance, p_purpose_override
  );
end;
$fn$;

create or replace function public.trg_payment_receipt_from_owner_deposit_ledger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if new.kind is distinct from 'top_up' or new.status is distinct from 'posted' then
    return new;
  end if;
  perform public.ensure_payment_receipt_for_ledger(
    'owner_deposit',
    new.id::text,
    new.property_id,
    new.amount_eur,
    new.note,
    coalesce(nullif(btrim(coalesce(new.actor_email, '')), ''), nullif(btrim(auth.email()), ''), 'staff'),
    new.created_at,
    new.idempotency_key
  );
  return new;
end;
$fn$;

drop trigger if exists trg_payment_receipt_owner_deposit on public.owner_deposit_ledger;
create trigger trg_payment_receipt_owner_deposit
  after insert on public.owner_deposit_ledger
  for each row execute function public.trg_payment_receipt_from_owner_deposit_ledger();

commit;

-- Receipts for owner-deposit client refunds / UK manual debits (same module as top-ups).

begin;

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
  v_reason text;
  v_purpose text;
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
    select l.amount_eur, coalesce(l.note, l.reason), l.property_id, l.actor_email, l.created_at, l.kind, l.reason
      into v_amount, v_note, v_property_id, v_recorded, v_payment_at, v_kind, v_reason
    from public.owner_deposit_ledger as l where l.id::text = p_ledger_id;
  else
    raise exception 'payment_receipt: unknown module' using errcode = '22023';
  end if;

  if v_property_id is null then
    raise exception 'payment_receipt: payment not found' using errcode = 'P0002';
  end if;

  if p_source_module = 'owner_deposit' then
    if v_kind not in ('top_up', 'manual_debit', 'refund') then
      raise exception 'payment_receipt: not a deposit receipt row' using errcode = '22023';
    end if;
    v_purpose := coalesce(
      nullif(btrim(coalesce(p_purpose_override, '')), ''),
      case
        when v_kind = 'top_up' then null
        when v_kind = 'refund' then 'Възстановяване на депозит'
        else coalesce(nullif(btrim(coalesce(v_reason, '')), ''), 'Списание от депозит')
      end
    );
  elsif v_kind is distinct from 'payment' then
    raise exception 'payment_receipt: not a payment row' using errcode = '22023';
  else
    v_purpose := p_purpose_override;
  end if;

  return public.ensure_payment_receipt_for_ledger(
    p_source_module, p_ledger_id, v_property_id, v_amount, v_note,
    coalesce(v_recorded, v_email), v_payment_at, null,
    p_payer_name, p_payment_method, p_external_refs, p_is_advance, v_purpose
  );
end;
$fn$;

create or replace function public.trg_payment_receipt_from_owner_deposit_ledger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_purpose text;
begin
  if new.status is distinct from 'posted' then
    return new;
  end if;
  if new.kind not in ('top_up', 'manual_debit', 'refund') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    -- Only when a pending refund_request is approved into posted refund.
    if not (
      new.kind = 'refund'
      and (
        old.kind is distinct from new.kind
        or old.status is distinct from new.status
      )
    ) then
      return new;
    end if;
  end if;

  if new.kind = 'top_up' then
    v_purpose := null;
  elsif new.kind = 'refund' then
    v_purpose := 'Възстановяване на депозит';
  else
    v_purpose := coalesce(nullif(btrim(coalesce(new.reason, '')), ''), 'Списание от депозит');
  end if;

  perform public.ensure_payment_receipt_for_ledger(
    'owner_deposit',
    new.id::text,
    new.property_id,
    new.amount_eur,
    coalesce(new.note, new.reason),
    coalesce(nullif(btrim(coalesce(new.actor_email, '')), ''), nullif(btrim(auth.email()), ''), 'staff'),
    new.created_at,
    new.idempotency_key,
    null,
    null,
    null,
    false,
    v_purpose
  );
  return new;
end;
$fn$;

drop trigger if exists trg_payment_receipt_owner_deposit on public.owner_deposit_ledger;
create trigger trg_payment_receipt_owner_deposit
  after insert or update on public.owner_deposit_ledger
  for each row execute function public.trg_payment_receipt_from_owner_deposit_ledger();

-- Backfill receipts for existing posted refunds / UK debits.
do $backfill$
declare
  r record;
  v_purpose text;
begin
  for r in
    select l.*
    from public.owner_deposit_ledger as l
    where l.status = 'posted'
      and l.kind in ('manual_debit', 'refund')
      and not exists (
        select 1
        from public.payment_receipts as pr
        where pr.source_module = 'owner_deposit'
          and pr.ledger_id = l.id::text
      )
  loop
    v_purpose := case
      when r.kind = 'refund' then 'Възстановяване на депозит'
      else coalesce(nullif(btrim(coalesce(r.reason, '')), ''), 'Списание от депозит')
    end;
    perform public.ensure_payment_receipt_for_ledger(
      'owner_deposit',
      r.id::text,
      r.property_id,
      r.amount_eur,
      coalesce(r.note, r.reason),
      coalesce(nullif(btrim(coalesce(r.actor_email, '')), ''), 'staff'),
      r.created_at,
      r.idempotency_key,
      null,
      null,
      null,
      false,
      v_purpose
    );
  end loop;
end;
$backfill$;

commit;

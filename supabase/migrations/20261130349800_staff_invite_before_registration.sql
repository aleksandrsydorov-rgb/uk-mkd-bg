-- Staff workplace invites must enqueue for recipients who are not yet registered.

alter table public.email_outbox
  drop constraint if exists email_outbox_module_key_check;

alter table public.email_outbox
  add constraint email_outbox_module_key_check
  check (
    module_key = any (
      array[
        'pb1_invite'::text,
        'user_activation'::text,
        'pkg_xfer'::text,
        'meeting'::text,
        'email_test'::text,
        'system'::text,
        'staff_invite'::text
      ]
    )
  );

-- The outbox BEFORE INSERT gate previously allowed only pb1_invite/user_activation/auth/email_test,
-- so module_key=system + template staff_invite was cancelled as blocked_not_registered
-- while the enqueue RPC still reported QUEUED.

create or replace function public.email_core_module_allowed_before_registration(p_module_key text)
returns boolean
language sql
immutable
as $fn$
  select lower(coalesce(p_module_key, '')) in (
    'pb1_invite',
    'user_activation',
    'email_test',
    'auth',
    'staff_invite'
  );
$fn$;

create or replace function public.email_outbox_registration_gate()
returns trigger
language plpgsql
security definer
set search_path to public
as $tg$
declare
  v_event_at timestamptz;
  v_event_key text;
begin
  v_event_at := coalesce(
    new.event_occurred_at,
    public.email_core_payload_event_occurred_at(new.payload, new.created_at),
    new.created_at
  );
  new.event_occurred_at := v_event_at;

  v_event_key := lower(coalesce(
    nullif(btrim(coalesce(new.event_key, '')), ''),
    nullif(btrim(coalesce(new.payload->>'event_key', '')), ''),
    ''
  ));

  if public.email_core_module_allowed_before_registration(new.module_key)
     or lower(coalesce(new.template_key, '')) = 'staff_invite'
     or v_event_key = 'staff_invite'
  then
    return new;
  end if;

  if public.email_core_recipient_registration_ready(new.to_email) then
    if exists (
      select 1 from public.user_activation_profiles p
       where lower(p.email) = lower(btrim(new.to_email))
         and p.app_registration_completed_at is not null
         and v_event_at < p.app_registration_completed_at
    ) then
      new.status := 'cancelled';
      new.last_error_code := 'blocked_pre_registration_event';
      new.updated_at := now();
    end if;
    return new;
  end if;

  new.status := 'cancelled';
  new.last_error_code := 'blocked_not_registered';
  new.updated_at := now();
  return new;
end;
$tg$;

-- Allow staff_invite as a first-class outbox module (admin / service_role).
create or replace function public.email_core_enqueue(
  p_idempotency_key text,
  p_module_key text,
  p_template_key text,
  p_to_email text,
  p_locale text default null,
  p_subject text default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_to text := public.email_core_normalize_email(p_to_email);
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_locale text;
  v_status text;
  v_id bigint;
  v_existing public.email_outbox%rowtype;
  s public.complex_email_settings%rowtype;
begin
  if v_key is null then
    raise exception 'email_core_enqueue: idempotency_key required';
  end if;
  if p_module_key not in (
    'pb1_invite', 'user_activation', 'pkg_xfer', 'meeting', 'email_test', 'system', 'staff_invite'
  ) then
    raise exception 'email_core_enqueue: invalid module_key';
  end if;
  if v_to is null or position('@' in v_to) < 2 then
    raise exception 'email_core_enqueue: invalid to_email';
  end if;

  perform public.email_core_assert_can_enqueue(
    p_module_key,
    p_template_key,
    p_to_email,
    coalesce(p_payload, '{}'::jsonb)
  );

  select * into s from public.complex_email_settings where id = 1;
  v_locale := coalesce(
    nullif(btrim(coalesce(p_locale, '')), ''),
    s.template_locale,
    'bg'
  );
  if v_locale not in ('bg', 'ru', 'en') then
    v_locale := 'bg';
  end if;

  select * into v_existing
  from public.email_outbox as o
  where o.idempotency_key = v_key;

  if found then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'outbox_id', v_existing.id,
      'status', v_existing.status,
      'fallback_status', public.email_core_module_fallback_status(),
      'queued', v_existing.status in ('queued', 'held', 'sending'),
      'sent', v_existing.status = 'sent'
    );
  end if;

  if public.email_core_is_ready() then
    v_status := 'queued';
  else
    v_status := 'blocked_not_ready';
  end if;

  insert into public.email_outbox (
    idempotency_key, module_key, template_key, locale, to_email, to_email_hash,
    subject, payload, status, attempts, next_attempt_at, created_by_email
  ) values (
    v_key,
    p_module_key,
    coalesce(nullif(btrim(coalesce(p_template_key, '')), ''), 'untitled'),
    v_locale,
    v_to,
    public.email_core_email_hash(v_to),
    p_subject,
    coalesce(p_payload, '{}'::jsonb),
    v_status,
    0,
    case when v_status = 'queued' then now() else null end,
    nullif(btrim(coalesce(auth.email(), '')), '')
  )
  returning id into v_id;

  insert into public.email_delivery_attempts (outbox_id, attempt_no, result, error_code)
  values (
    v_id,
    1,
    'awaiting_worker',
    case when v_status = 'queued' then 'awaiting_worker' else 'not_ready' end
  );

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'outbox_id', v_id,
    'status', v_status,
    'fallback_status', public.email_core_module_fallback_status(),
    'queued', v_status = 'queued',
    'sent', false
  );
end;
$fn$;

create or replace function public.email_core_assert_can_enqueue(
  p_module_key text,
  p_template_key text,
  p_to_email text,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_module text := nullif(btrim(coalesce(p_module_key, '')), '');
  v_tpl text := lower(nullif(btrim(coalesce(p_template_key, '')), ''));
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_property_id bigint := null;
  v_transfer_id bigint := null;
  v_is_admin boolean := false;
  v_raw text;
  v_to text := public.email_core_normalize_email(p_to_email);
  v_system_ok boolean := false;
begin
  if v_module is null then
    raise exception 'email_core_enqueue: invalid module_key' using errcode = '22023';
  end if;

  if auth.role() is not distinct from 'service_role' then
    return;
  end if;

  if auth.uid() is null then
    raise exception 'email_core_enqueue: not authenticated' using errcode = '28000';
  end if;

  v_is_admin := public.has_staff_role('администрация');

  if v_tpl is null then
    raise exception 'email_core_enqueue: template_key required' using errcode = '22023';
  end if;

  if v_module = 'meeting' or v_tpl like 'meeting_%' then
    if not public.general_meeting_module_available() then
      raise exception 'email_core_enqueue: meetings not available in this release'
        using errcode = '42501';
    end if;
  end if;

  if v_module = 'pb1_invite' and v_tpl not like 'pb1_%' then
    raise exception 'email_core_enqueue: template_key mismatch' using errcode = '22023';
  end if;
  if v_module = 'user_activation' and v_tpl not like 'ua_%' then
    raise exception 'email_core_enqueue: template_key mismatch' using errcode = '22023';
  end if;
  if v_module = 'pkg_xfer' and v_tpl not like 'ownership_change_%' then
    raise exception 'email_core_enqueue: template_key mismatch' using errcode = '22023';
  end if;
  if v_module = 'meeting' and v_tpl not like 'meeting_%' then
    raise exception 'email_core_enqueue: template_key mismatch' using errcode = '22023';
  end if;
  if v_module = 'email_test' and v_tpl not like 'email_test%' then
    raise exception 'email_core_enqueue: template_key mismatch' using errcode = '22023';
  end if;
  if v_module = 'staff_invite' and v_tpl is distinct from 'staff_invite' and v_tpl not like 'staff_invite%' then
    raise exception 'email_core_enqueue: template_key mismatch' using errcode = '22023';
  end if;

  if v_module = 'system' then
    v_system_ok :=
      v_tpl like 'meters_%'
      or v_tpl like 'uk_%'
      or v_tpl like 'internet_%'
      or v_tpl like 'ticket_%'
      or v_tpl like 'residence_%'
      or v_tpl like 'cleaning_%'
      or v_tpl like 'support_fee_%'
      or v_tpl like 'capital_repair_%'
      or v_tpl like 'inventory_%'
      or v_tpl like 'email_digest%'
      or v_tpl = 'staff_invite';
    if not v_system_ok then
      raise exception 'email_core_enqueue: template_key mismatch' using errcode = '22023';
    end if;

    v_raw := nullif(btrim(coalesce(v_payload->>'property_id', '')), '');
    if v_raw is not null and v_raw ~ '^[0-9]+$' then
      v_property_id := v_raw::bigint;
    end if;

    if v_is_admin then
      return;
    end if;

    if v_property_id is not null
       and v_to is not null
       and public.owns_property(v_property_id)
       and public.property_book_active_owner_by_email(v_property_id, v_to) then
      return;
    end if;

    raise exception 'email_core_enqueue: forbidden' using errcode = '42501';
  end if;

  if v_module in ('pb1_invite', 'user_activation', 'email_test', 'meeting', 'staff_invite') then
    if not v_is_admin then
      raise exception 'email_core_enqueue: forbidden' using errcode = '42501';
    end if;
    return;
  end if;

  if v_module = 'pkg_xfer' then
    if v_is_admin then
      return;
    end if;

    v_raw := nullif(btrim(coalesce(v_payload->>'property_id', '')), '');
    if v_raw is not null and v_raw ~ '^[0-9]+$' then
      v_property_id := v_raw::bigint;
    end if;

    v_raw := nullif(btrim(coalesce(v_payload->>'transfer_id', '')), '');
    if v_raw is not null and v_raw ~ '^[0-9]+$' then
      v_transfer_id := v_raw::bigint;
    end if;

    if v_property_id is null and v_transfer_id is not null then
      select t.property_id
        into v_property_id
      from public.owner_transfers as t
      where t.id = v_transfer_id;
    end if;

    if v_property_id is not null and public.owns_property(v_property_id) then
      return;
    end if;

    raise exception 'email_core_enqueue: forbidden' using errcode = '42501';
  end if;

  raise exception 'email_core_enqueue: invalid module_key' using errcode = '22023';
end;
$fn$;

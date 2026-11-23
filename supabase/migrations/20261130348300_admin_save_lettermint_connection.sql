-- Admin UI save for Lettermint connection must work via authenticated admin session.
-- Root cause of production POST /api/email/settings → 42501:
--   email_core_service_save_lettermint_connection is EXECUTE-only for service_role.
--   If the app process lacks a working service_role JWT, PostgREST returns
--   "permission denied for function …" (42501) before the body runs.
-- Fix: admin_save_lettermint_connection (SECURITY DEFINER) gated by has_staff_role('администрация').
-- Does NOT grant table DML to authenticated/anon; does NOT disable RLS.
-- Ciphertext still written only after Next encrypts server-side.

begin;

create or replace function public.admin_save_lettermint_connection(
  p_sender_email text,
  p_sender_name text,
  p_enable boolean,
  p_token_ciphertext text default null,
  p_replace_token boolean default false,
  p_actor_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  s public.complex_email_settings%rowtype;
  v_sender text;
  v_name text;
  v_has_token boolean;
  v_boundary timestamptz;
begin
  if auth.uid() is null then
    raise exception 'admin_save_lettermint_connection: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role('администрация') then
    raise exception 'admin_save_lettermint_connection: not allowed'
      using errcode = '42501';
  end if;

  select * into s from public.complex_email_settings where id = 1 for update;
  if not found then
    raise exception 'admin_save_lettermint_connection: missing settings';
  end if;

  v_sender := public.email_core_normalize_email(p_sender_email);
  if v_sender is null or position('@' in v_sender) < 2 then
    raise exception 'admin_save_lettermint_connection: invalid sender_email'
      using errcode = '22023';
  end if;

  v_name := nullif(btrim(coalesce(p_sender_name, '')), '');
  if v_name is null then
    v_name := coalesce(nullif(btrim(s.sender_name), ''), 'AMADEUS 11');
  end if;
  if char_length(v_name) > 120 then
    raise exception 'admin_save_lettermint_connection: sender_name too long'
      using errcode = '22023';
  end if;

  if p_replace_token then
    if p_token_ciphertext is null or length(btrim(p_token_ciphertext)) < 8 then
      raise exception 'admin_save_lettermint_connection: token ciphertext required'
        using errcode = '22023';
    end if;
    s.provider_token_ciphertext := btrim(p_token_ciphertext);
    s.provider_token_present := true;
  end if;

  v_has_token := coalesce(s.provider_token_present, false)
    and s.provider_token_ciphertext is not null
    and length(btrim(s.provider_token_ciphertext)) > 0;

  if p_enable and not v_has_token then
    raise exception 'admin_save_lettermint_connection: token required to enable'
      using errcode = '22023';
  end if;

  v_boundary := s.sending_enabled_at;
  if p_enable and (v_boundary is null or not s.email_enabled) then
    v_boundary := now();
  end if;
  if not p_enable then
    v_boundary := s.sending_enabled_at;
  end if;

  update public.complex_email_settings as t
  set
    mail_provider = 'lettermint',
    sender_email = v_sender,
    sender_name = v_name,
    reply_to_email = coalesce(t.reply_to_email, v_sender),
    provider_token_ciphertext = s.provider_token_ciphertext,
    provider_token_present = v_has_token,
    email_enabled = p_enable,
    sending_enabled_at = case when p_enable then v_boundary else t.sending_enabled_at end,
    connection_status = case
      when not p_enable then 'disabled'
      when t.send_probe_accepted_at is not null then 'accepted'
      else 'enabled_untested'
    end,
    domain_status = case
      when t.domain_status = 'verified' then t.domain_status
      else 'none'
    end,
    updated_at = now(),
    updated_by_email = nullif(btrim(coalesce(p_actor_email, '')), '')
  where t.id = 1;

  perform public.email_core_sync_xfer_provider_flag();

  return jsonb_build_object(
    'ok', true,
    'mail_provider', 'lettermint',
    'email_enabled', p_enable,
    'has_provider_token', v_has_token,
    'sending_enabled_at', v_boundary,
    'connection_status', case
      when not p_enable then 'disabled'
      else 'enabled_untested'
    end
  );
end;
$fn$;

revoke all on function public.admin_save_lettermint_connection(text, text, boolean, text, boolean, text)
  from public, anon;
grant execute on function public.admin_save_lettermint_connection(text, text, boolean, text, boolean, text)
  to authenticated;
grant execute on function public.admin_save_lettermint_connection(text, text, boolean, text, boolean, text)
  to service_role;

comment on function public.admin_save_lettermint_connection(text, text, boolean, text, boolean, text) is
  'Admin-only Lettermint connection save. Writes ciphertext already encrypted by the app server. No table grants to authenticated.';

-- Ensure service-role path remains executable for workers/ops.
revoke all on function public.email_core_service_save_lettermint_connection(text, text, boolean, text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.email_core_service_save_lettermint_connection(text, text, boolean, text, boolean, text)
  to service_role;

commit;

-- =============================================================================
-- Ownership unification (card save guards + access-email change).
-- 1) Ordinary Book card save: FIO/phones/technical identity OK; block email,
--    share, ideal-parts changes, owner add/remove (those are transfer/email flows).
-- 2) Separate access-email change with audit + confirmation before Book email swaps.
-- 3) After confirmed email swap: voting_eligible=false until invite accept activates.
-- Does not rewrite historical transfers. No technical field changes on approve.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- A) Harden card-save owners (replace function body rules)
-- ---------------------------------------------------------------------------
create or replace function public.admin_save_property_book_card_owners(
  p_property_id bigint,
  p_owners jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_item jsonb;
  v_id bigint;
  v_row public.property_registry_people%rowtype;
  v_email text;
  v_new_email text;
  v_kind text;
  v_share numeric;
  v_ideal numeric;
  v_first text;
  v_last text;
  v_ename text;
  v_eligible boolean;
  v_payload_ids bigint[] := array[]::bigint[];
  v_active_ids bigint[];
  v_missing bigint;
  v_phone text;
  v_phone_secondary text;
  v_payload_n integer := 0;
  v_old_share numeric;
  v_old_ideal numeric;
begin
  perform public.admin_assert_book_admin();
  perform public.property_book_set_mutating(true);

  if not exists (select 1 from public.properties as p where p.id = p_property_id) then
    raise exception 'admin_save_property_book_card_owners: not found'
      using errcode = 'P0002';
  end if;
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' then
    raise exception 'admin_save_property_book_card_owners: owners array required'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(r.id order by r.id), array[]::bigint[])
    into v_active_ids
  from public.property_registry_people as r
  where r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null;

  for v_item in select value from jsonb_array_elements(p_owners) as t(value)
  loop
    v_payload_n := v_payload_n + 1;
    v_id := nullif(btrim(coalesce(v_item ->> 'id', '')), '')::bigint;

    if v_id is null then
      raise exception 'admin_save_property_book_card_owners: composition_add_blocked — add/replace owners only via approved ownership transfer'
        using errcode = 'P0001';
    end if;

    select r.* into v_row
    from public.property_registry_people as r
    where r.id = v_id
      and r.property_id = p_property_id
      and r.relation_type = 'owner'
      and r.deregistered_at is null;
    if not found then
      raise exception 'admin_save_property_book_card_owners: owner id % not active on property',
        v_id
        using errcode = 'P0002';
    end if;

    v_payload_ids := array_append(v_payload_ids, v_id);

    v_email := lower(nullif(btrim(coalesce(v_row.email, '')), ''));
    v_new_email := lower(nullif(btrim(coalesce(v_item ->> 'email', '')), ''));
    if v_email is not null and v_email is distinct from v_new_email then
      raise exception 'admin_save_property_book_card_owners: email_change_blocked — use access-email change action'
        using errcode = 'P0001';
    end if;
    if v_email is null then
      -- First-time set on a stub remains allowed (does not rebind an existing access email).
      v_email := v_new_email;
    end if;

    begin
      v_share := nullif(btrim(coalesce(v_item ->> 'ownership_share_percent', '')), '')::numeric;
    exception when others then
      v_share := v_row.ownership_share_percent;
    end;
    begin
      if v_item ? 'ideal_parts_percent'
         and nullif(btrim(coalesce(v_item ->> 'ideal_parts_percent', '')), '') is not null then
        v_ideal := nullif(btrim(v_item ->> 'ideal_parts_percent'), '')::numeric;
      else
        v_ideal := v_row.ideal_parts_percent;
      end if;
    exception when others then
      v_ideal := v_row.ideal_parts_percent;
    end;

    v_old_share := v_row.ownership_share_percent;
    v_old_ideal := v_row.ideal_parts_percent;
    if v_old_share is not null
       and v_share is not null
       and abs(coalesce(v_share, 0) - coalesce(v_old_share, 0)) > 0.000001 then
      raise exception 'admin_save_property_book_card_owners: share_change_blocked — ownership share changes require approved transfer'
        using errcode = 'P0001';
    end if;
    if v_old_ideal is not null
       and v_ideal is not null
       and abs(coalesce(v_ideal, 0) - coalesce(v_old_ideal, 0)) > 0.000001 then
      raise exception 'admin_save_property_book_card_owners: ideal_change_blocked — owner ideal parts changes require approved transfer'
        using errcode = 'P0001';
    end if;
    -- Preserve stored values when payload omits/clears them.
    if v_share is null then
      v_share := v_old_share;
    end if;
    if v_ideal is null then
      v_ideal := v_old_ideal;
    end if;

    v_kind := lower(nullif(btrim(coalesce(v_item ->> 'entity_kind', '')), ''));
    if v_kind is null or v_kind not in ('natural_person', 'legal_entity', 'sole_trader') then
      v_kind := v_row.entity_kind;
    end if;
    v_first := nullif(btrim(coalesce(v_item ->> 'first_name', '')), '');
    v_last := nullif(btrim(coalesce(v_item ->> 'last_name', '')), '');
    v_ename := nullif(btrim(coalesce(v_item ->> 'entity_name', '')), '');
    if v_item ? 'phone' then
      v_phone := nullif(btrim(coalesce(v_item ->> 'phone', '')), '');
    else
      v_phone := v_row.phone;
    end if;
    if v_item ? 'phone_secondary' then
      v_phone_secondary := nullif(btrim(coalesce(v_item ->> 'phone_secondary', '')), '');
    else
      v_phone_secondary := v_row.phone_secondary;
    end if;

    -- Do not auto-elevate voting_eligible here when email/share unchanged;
    -- keep existing eligibility unless fields become incomplete.
    v_eligible := coalesce(v_row.voting_eligible, false);
    if v_email is null
       or position('@' in coalesce(v_email, '')) = 0
       or v_share is null
       or v_share <= 0
       or (
         v_kind = 'natural_person'
         and (v_first is null or v_last is null)
       )
       or (
         v_kind = 'legal_entity'
         and (
           v_ename is null
           or nullif(btrim(coalesce(v_item ->> 'eik_bulstat', coalesce(v_row.eik_bulstat, ''))), '') is null
         )
       )
    then
      v_eligible := false;
    end if;

    update public.property_registry_people as r
       set entity_kind = v_kind,
           first_name = v_first,
           middle_name = nullif(btrim(coalesce(v_item ->> 'middle_name', '')), ''),
           last_name = v_last,
           entity_name = v_ename,
           eik_bulstat = case
             when v_item ? 'eik_bulstat' then nullif(btrim(coalesce(v_item ->> 'eik_bulstat', '')), '')
             else r.eik_bulstat
           end,
           email = v_email,
           phone = v_phone,
           phone_secondary = v_phone_secondary,
           ownership_share_percent = v_share,
           ideal_parts_percent = v_ideal,
           voting_eligible = v_eligible,
           updated_at = now()
     where r.id = v_id;
  end loop;

  if v_payload_n = 0 then
    raise exception 'admin_save_property_book_card_owners: owners array required'
      using errcode = '22023';
  end if;

  foreach v_missing in array v_active_ids
  loop
    if not (v_missing = any (v_payload_ids)) then
      raise exception 'admin_save_property_book_card_owners: owner_removal_blocked — access revoke only via approved ownership transfer'
        using errcode = 'P0001';
    end if;
  end loop;

  if cardinality(v_payload_ids) is distinct from cardinality(v_active_ids) then
    raise exception 'admin_save_property_book_card_owners: composition_change_blocked — roster size changes require approved transfer'
      using errcode = 'P0001';
  end if;

  perform public.property_book_sync_portal_owner_fields(p_property_id);
  perform public.property_book_set_mutating(false);

  perform public.log_property_change(
    p_property_id,
    'book_ui',
    'book',
    'update',
    jsonb_build_object(
      'kind', 'card_save_owners',
      'owner_ids', to_jsonb(v_payload_ids)
    ),
    'property_book_card_saved'
  );

  return public.admin_get_property_book(p_property_id);
exception
  when others then
    perform public.property_book_set_mutating(false);
    raise;
end;
$fn$;

revoke all on function public.admin_save_property_book_card_owners(bigint, jsonb) from public, anon;
grant execute on function public.admin_save_property_book_card_owners(bigint, jsonb) to authenticated;
grant execute on function public.admin_save_property_book_card_owners(bigint, jsonb) to service_role;
revoke execute on function public.admin_replace_property_book_owners(bigint, jsonb) from authenticated;

-- ---------------------------------------------------------------------------
-- B) Access-email change audit + pending confirmation
-- ---------------------------------------------------------------------------
create table if not exists public.property_owner_access_email_changes (
  id bigint generated always as identity primary key,
  property_id bigint not null references public.properties(id) on delete cascade,
  registry_people_id bigint not null references public.property_registry_people(id) on delete cascade,
  old_email text,
  new_email text not null,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'cancelled', 'expired')),
  initiated_by_email text not null,
  note text,
  confirmation_token_hash text,
  confirmation_expires_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by text,
  confirmation_method text
    check (confirmation_method is null or confirmation_method in ('token', 'admin_attestation')),
  access_switched_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists property_owner_access_email_changes_pending_idx
  on public.property_owner_access_email_changes (registry_people_id, status)
  where status = 'pending';

alter table public.property_owner_access_email_changes enable row level security;

drop policy if exists property_owner_access_email_changes_admin_select
  on public.property_owner_access_email_changes;
create policy property_owner_access_email_changes_admin_select
on public.property_owner_access_email_changes
for select
to authenticated
using (public.has_staff_role('администрация'));

grant select on table public.property_owner_access_email_changes to authenticated;
grant all on table public.property_owner_access_email_changes to service_role;

create or replace function public.admin_request_owner_access_email_change(
  p_registry_people_id bigint,
  p_new_email text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_row public.property_registry_people%rowtype;
  v_actor text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_new text := lower(nullif(btrim(coalesce(p_new_email, '')), ''));
  v_old text;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_id bigint;
  v_conflict boolean := false;
begin
  perform public.admin_assert_book_admin();
  if v_actor is null then
    raise exception 'admin_request_owner_access_email_change: not authenticated'
      using errcode = '28000';
  end if;
  if v_new is null or position('@' in v_new) = 0 then
    raise exception 'admin_request_owner_access_email_change: invalid new email'
      using errcode = '22023';
  end if;

  select r.* into v_row
  from public.property_registry_people as r
  where r.id = p_registry_people_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null
  for update;
  if not found then
    raise exception 'admin_request_owner_access_email_change: owner not found'
      using errcode = 'P0002';
  end if;

  v_old := lower(nullif(btrim(coalesce(v_row.email, '')), ''));
  if v_old is not null and v_old = v_new then
    raise exception 'admin_request_owner_access_email_change: same email'
      using errcode = 'P0001';
  end if;

  -- Conflict: another active owner on THIS property already uses the new email.
  if exists (
    select 1
    from public.property_registry_people as r
    where r.property_id = v_row.property_id
      and r.relation_type = 'owner'
      and r.deregistered_at is null
      and r.id is distinct from v_row.id
      and lower(nullif(btrim(coalesce(r.email, '')), '')) = v_new
  ) then
    raise exception 'admin_request_owner_access_email_change: email_already_owner_on_property'
      using errcode = 'P0001';
  end if;

  -- Soft conflict signal: new email already bound to an auth user (does not block).
  v_conflict := exists (
    select 1 from auth.users as u where lower(u.email) = v_new
  );

  -- Cancel prior pending for this owner row.
  update public.property_owner_access_email_changes as c
     set status = 'cancelled'
   where c.registry_people_id = v_row.id
     and c.status = 'pending';

  insert into public.property_owner_access_email_changes (
    property_id, registry_people_id, old_email, new_email, status,
    initiated_by_email, note, confirmation_token_hash, confirmation_expires_at
  ) values (
    v_row.property_id, v_row.id, v_old, v_new, 'pending',
    v_actor, nullif(btrim(coalesce(p_note, '')), ''),
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    now() + interval '7 days'
  )
  returning id into v_id;

  perform public.log_property_change(
    v_row.property_id,
    'book_ui',
    'book',
    'update',
    jsonb_build_object(
      'kind', 'access_email_change_requested',
      'change_id', v_id,
      'registry_people_id', v_row.id,
      'old_email', v_old,
      'new_email', v_new,
      'auth_user_exists_for_new', v_conflict,
      'initiated_by', v_actor
    ),
    'owner_access_email_change_requested'
  );

  return jsonb_build_object(
    'ok', true,
    'change_id', v_id,
    'property_id', v_row.property_id,
    'registry_people_id', v_row.id,
    'old_email', v_old,
    'new_email', v_new,
    'status', 'pending',
    'auth_user_exists_for_new', v_conflict,
    -- Token returned once for admin to deliver via secure channel / outbox (BG copy in UI).
    'confirmation_token', v_token,
    'expires_at', (now() + interval '7 days')
  );
end;
$fn$;

revoke all on function public.admin_request_owner_access_email_change(bigint, text, text)
  from public, anon;
grant execute on function public.admin_request_owner_access_email_change(bigint, text, text)
  to authenticated;

create or replace function public.admin_confirm_owner_access_email_change(
  p_change_id bigint,
  p_confirmation_token text default null,
  p_attestation_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_ch public.property_owner_access_email_changes%rowtype;
  v_row public.property_registry_people%rowtype;
  v_actor text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_method text;
  v_token text := nullif(btrim(coalesce(p_confirmation_token, '')), '');
  v_hash text;
begin
  perform public.admin_assert_book_admin();
  if v_actor is null then
    raise exception 'admin_confirm_owner_access_email_change: not authenticated'
      using errcode = '28000';
  end if;

  select c.* into v_ch
  from public.property_owner_access_email_changes as c
  where c.id = p_change_id
  for update;
  if not found then
    raise exception 'admin_confirm_owner_access_email_change: not found'
      using errcode = 'P0002';
  end if;
  if v_ch.status is distinct from 'pending' then
    raise exception 'admin_confirm_owner_access_email_change: not pending'
      using errcode = 'P0001';
  end if;
  if v_ch.confirmation_expires_at is not null and v_ch.confirmation_expires_at < now() then
    update public.property_owner_access_email_changes
       set status = 'expired'
     where id = v_ch.id;
    raise exception 'admin_confirm_owner_access_email_change: expired'
      using errcode = 'P0001';
  end if;

  if v_token is not null then
    v_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');
    if v_hash is distinct from v_ch.confirmation_token_hash then
      raise exception 'admin_confirm_owner_access_email_change: invalid token'
        using errcode = '42501';
    end if;
    v_method := 'token';
  else
    if nullif(btrim(coalesce(p_attestation_note, '')), '') is null then
      raise exception 'admin_confirm_owner_access_email_change: attestation note or token required'
        using errcode = '22023';
    end if;
    v_method := 'admin_attestation';
  end if;

  select r.* into v_row
  from public.property_registry_people as r
  where r.id = v_ch.registry_people_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null
  for update;
  if not found then
    raise exception 'admin_confirm_owner_access_email_change: owner not active'
      using errcode = 'P0002';
  end if;

  if lower(nullif(btrim(coalesce(v_row.email, '')), '')) is distinct from v_ch.old_email
     and v_ch.old_email is not null then
    raise exception 'admin_confirm_owner_access_email_change: owner email changed since request'
      using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.property_registry_people as r
    where r.property_id = v_ch.property_id
      and r.relation_type = 'owner'
      and r.deregistered_at is null
      and r.id is distinct from v_row.id
      and lower(nullif(btrim(coalesce(r.email, '')), '')) = v_ch.new_email
  ) then
    raise exception 'admin_confirm_owner_access_email_change: email_already_owner_on_property'
      using errcode = 'P0001';
  end if;

  -- Swap email; keep share/person; revoke cabinet access until invite activation.
  update public.property_registry_people as r
     set email = v_ch.new_email,
         voting_eligible = false,
         updated_at = now()
   where r.id = v_row.id;

  -- Revoke pending invites for old email on this property only.
  if v_ch.old_email is not null then
    update public.property_access_invites as i
       set status = 'revoked'
     where i.property_id = v_ch.property_id
       and lower(i.email) = v_ch.old_email
       and i.status = 'pending';
  end if;

  update public.property_owner_access_email_changes as c
     set status = 'confirmed',
         confirmed_at = now(),
         confirmed_by = v_actor,
         confirmation_method = v_method,
         access_switched_at = now(),
         note = case
           when v_method = 'admin_attestation' then
             nullif(btrim(concat_ws(' | ', c.note, p_attestation_note)), '')
           else c.note
         end
   where c.id = v_ch.id;

  perform public.property_book_sync_portal_owner_fields(v_ch.property_id);

  perform public.log_property_change(
    v_ch.property_id,
    'book_ui',
    'book',
    'update',
    jsonb_build_object(
      'kind', 'access_email_change_confirmed',
      'change_id', v_ch.id,
      'registry_people_id', v_row.id,
      'old_email', v_ch.old_email,
      'new_email', v_ch.new_email,
      'method', v_method,
      'confirmed_by', v_actor,
      'access_pending_invite', true
    ),
    'owner_access_email_change_confirmed'
  );

  return jsonb_build_object(
    'ok', true,
    'change_id', v_ch.id,
    'property_id', v_ch.property_id,
    'registry_people_id', v_row.id,
    'old_email', v_ch.old_email,
    'new_email', v_ch.new_email,
    'status', 'confirmed',
    'access_switched_at', now(),
    'voting_eligible', false,
    'activation', 'invite_required'
  );
end;
$fn$;

revoke all on function public.admin_confirm_owner_access_email_change(bigint, text, text)
  from public, anon;
grant execute on function public.admin_confirm_owner_access_email_change(bigint, text, text)
  to authenticated;

create or replace function public.admin_cancel_owner_access_email_change(p_change_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_ch public.property_owner_access_email_changes%rowtype;
  v_actor text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
begin
  perform public.admin_assert_book_admin();
  select c.* into v_ch
  from public.property_owner_access_email_changes as c
  where c.id = p_change_id
  for update;
  if not found then
    raise exception 'admin_cancel_owner_access_email_change: not found' using errcode = 'P0002';
  end if;
  if v_ch.status is distinct from 'pending' then
    raise exception 'admin_cancel_owner_access_email_change: not pending' using errcode = 'P0001';
  end if;
  update public.property_owner_access_email_changes
     set status = 'cancelled'
   where id = v_ch.id;
  perform public.log_property_change(
    v_ch.property_id, 'book_ui', 'book', 'update',
    jsonb_build_object('kind', 'access_email_change_cancelled', 'change_id', v_ch.id, 'by', v_actor),
    'owner_access_email_change_cancelled'
  );
  return jsonb_build_object('ok', true, 'change_id', v_ch.id, 'status', 'cancelled');
end;
$fn$;

revoke all on function public.admin_cancel_owner_access_email_change(bigint) from public, anon;
grant execute on function public.admin_cancel_owner_access_email_change(bigint) to authenticated;

-- After invite accept: activate voting_eligible when Book owner row is complete.
create or replace function public.property_book_activate_owner_after_invite()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_owner public.property_registry_people%rowtype;
  v_ok boolean := false;
begin
  if tg_op = 'UPDATE'
     and new.status = 'accepted'
     and old.status is distinct from 'accepted'
     and new.registry_people_id is not null
  then
    select r.* into v_owner
    from public.property_registry_people as r
    where r.id = new.registry_people_id
      and r.deregistered_at is null;
    if found then
      v_ok :=
        nullif(btrim(coalesce(v_owner.email, '')), '') is not null
        and position('@' in coalesce(v_owner.email, '')) > 0
        and v_owner.ownership_share_percent is not null
        and v_owner.ownership_share_percent > 0
        and (
          (v_owner.entity_kind = 'natural_person'
            and nullif(btrim(coalesce(v_owner.first_name, '')), '') is not null
            and nullif(btrim(coalesce(v_owner.last_name, '')), '') is not null)
          or (v_owner.entity_kind = 'legal_entity'
            and nullif(btrim(coalesce(v_owner.entity_name, '')), '') is not null
            and nullif(btrim(coalesce(v_owner.eik_bulstat, '')), '') is not null)
          or (v_owner.entity_kind = 'sole_trader'
            and (
              nullif(btrim(coalesce(v_owner.entity_name, '')), '') is not null
              or (
                nullif(btrim(coalesce(v_owner.first_name, '')), '') is not null
                and nullif(btrim(coalesce(v_owner.last_name, '')), '') is not null
              )
            ))
        );
      if v_ok then
        update public.property_registry_people as r
           set voting_eligible = true,
               updated_at = now()
         where r.id = v_owner.id
           and coalesce(r.voting_eligible, false) is not true;
      end if;
    end if;
  end if;
  return new;
end;
$fn$;

drop trigger if exists property_book_activate_owner_after_invite_trg
  on public.property_access_invites;
create trigger property_book_activate_owner_after_invite_trg
  after update of status on public.property_access_invites
  for each row
  execute function public.property_book_activate_owner_after_invite();

commit;

-- Chat/request media: owners & guests with access may read any object under their
-- apartment prefix. Matching chat_messages.photo_url was still fragile (encoding /
-- timing) → createSignedUrl denied → gray filename box instead of preview.

create or replace function public.can_read_chat_file(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_name text := public.storage_object_path(p_name);
  v_property_id bigint;
begin
  if v_name is null or not public.private_object_name_ok(v_name, 'properties') then
    return false;
  end if;
  begin
    v_property_id := split_part(v_name, '/', 2)::bigint;
  exception
    when others then
      return false;
  end;

  -- UK admin: any chat object for an existing property.
  if public.has_staff_role(
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
  ) then
    return exists (select 1 from public.properties as p where p.id = v_property_id);
  end if;

  -- Owner / guest with chat: any object under properties/{id}/ (upload already gated).
  if public.owns_property(v_property_id)
     or public.guest_has_action(v_property_id, 'chat.with_uk') then
    return exists (select 1 from public.properties as p where p.id = v_property_id);
  end if;

  return false;
end;
$fn$;

revoke all on function public.can_read_chat_file(text) from public, anon;
grant execute on function public.can_read_chat_file(text) to authenticated;

-- Request photos: same prefix rule for owners (and guest own requests still via row match
-- when created_by_role = guest — keep that branch for non-owners).
create or replace function public.can_read_request_photo(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_name text := public.storage_object_path(p_name);
  v_property_id bigint;
begin
  if v_name is null then
    return false;
  end if;

  if public.private_object_name_ok(v_name, 'requests') then
    begin
      v_property_id := split_part(v_name, '/', 2)::bigint;
    exception
      when others then
        return false;
    end;
    if public.has_staff_role(
      convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
    ) then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;
    if public.owns_property(v_property_id) then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;
    return exists (
      select 1
      from public.requests as r
      where public.storage_object_path(r.photo_url) = v_name
        and r.property_id = v_property_id
        and public.guest_has_action(r.property_id, 'requests.own')
        and r.created_by_role = 'guest'
        and lower(btrim(coalesce(r.created_by_email, ''))) = lower(btrim(coalesce(auth.email(), '')))
    );
  end if;

  if public.private_object_name_ok(v_name, 'security') then
    begin
      v_property_id := split_part(v_name, '/', 2)::bigint;
    exception
      when others then
        return false;
    end;
    if public.has_staff_role(
         convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
       )
       or public.has_staff_role(
         convert_from(decode('d0bed185d180d0b0d0bdd0b0', 'hex'), 'utf8')
       ) then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;
    if public.owns_property(v_property_id) then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;
    return exists (
      select 1
      from public.security_requests as sr
      where v_name in (
          public.storage_object_path(sr.accepted_photo_path),
          public.storage_object_path(sr.handed_over_photo_path)
        )
        and sr.property_id = v_property_id
        and public.guest_has_action(sr.property_id, 'security.own')
        and sr.created_by_role = 'guest'
        and lower(btrim(coalesce(sr.created_by_email, ''))) = lower(btrim(coalesce(auth.email(), '')))
    );
  end if;

  return false;
end;
$fn$;

revoke all on function public.can_read_request_photo(text) from public, anon;
grant execute on function public.can_read_request_photo(text) to authenticated;

-- Ensure helper exists on stands that got media UI without 526.
create or replace function public.storage_object_path(p_stored text)
returns text
language plpgsql
immutable
set search_path to ''
as $fn$
declare
  v text := btrim(coalesce(p_stored, ''));
  v_match text[];
begin
  if v = '' or position('..' in v) > 0 then
    return null;
  end if;

  if v ~* '^https?://' then
    v_match := regexp_match(
      v,
      '/storage/v1/object/(?:public|sign|authenticated)/([^/?#]+)/([^?#]+)'
    );
    if v_match is null then
      return null;
    end if;
    v := v_match[2];
  end if;

  v := btrim(v);
  while left(v, 1) = '/' loop
    v := substr(v, 2);
  end loop;

  if v ~ '^(chat-files|request-photos|uk-expense-receipts|poll-images|complex-branding|announcement-attachments|inventory-documents)/' then
    v := regexp_replace(
      v,
      '^(chat-files|request-photos|uk-expense-receipts|poll-images|complex-branding|announcement-attachments|inventory-documents)/',
      ''
    );
  end if;

  if v = '' then
    return null;
  end if;
  return v;
end;
$fn$;

revoke all on function public.storage_object_path(text) from public, anon;
grant execute on function public.storage_object_path(text) to authenticated;

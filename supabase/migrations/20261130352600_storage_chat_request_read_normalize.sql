-- Fix private media open: normalize stored paths and let staff read chat/request
-- objects by path (exact photo_url match was fragile → createSignedUrl denied → UI «IMG»).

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

  -- Full Supabase public/sign URL → object path after bucket.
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

  -- Accidental bucket prefixes in DB.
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

-- Backfill chat / request paths so RLS equality and client signing share one form.
update public.chat_messages
set photo_url = public.storage_object_path(photo_url)
where photo_url is not null
  and nullif(btrim(photo_url), '') is not null
  and public.storage_object_path(photo_url) is not null
  and photo_url is distinct from public.storage_object_path(photo_url);

update public.requests
set photo_url = public.storage_object_path(photo_url)
where photo_url is not null
  and nullif(btrim(photo_url), '') is not null
  and public.storage_object_path(photo_url) is not null
  and photo_url is distinct from public.storage_object_path(photo_url);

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

  -- Staff who can open UK chat: any path under the property prefix.
  if public.has_staff_role('администрация') then
    return exists (select 1 from public.properties as p where p.id = v_property_id);
  end if;

  -- Owner / guest with chat access: any chat object under their apartment.
  if public.owns_property(v_property_id)
     or public.guest_has_action(v_property_id, 'chat.with_uk') then
    return exists (
      select 1
      from public.chat_messages as m
      where public.storage_object_path(m.photo_url) = v_name
        and m.property_id = v_property_id
    );
  end if;

  return false;
end;
$fn$;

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
    if public.has_staff_role('администрация') then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;
    return exists (
      select 1
      from public.requests as r
      where public.storage_object_path(r.photo_url) = v_name
        and r.property_id = v_property_id
        and (
          public.owns_property(r.property_id)
          or (
            public.guest_has_action(r.property_id, 'requests.own')
            and r.created_by_role = 'guest'
            and lower(btrim(coalesce(r.created_by_email, ''))) = lower(btrim(coalesce(auth.email(), '')))
          )
        )
    );
  end if;

  if public.private_object_name_ok(v_name, 'security') then
    begin
      v_property_id := split_part(v_name, '/', 2)::bigint;
    exception
      when others then
        return false;
    end;
    if public.has_staff_role('администрация') or public.has_staff_role('охрана') then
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
        and (
          public.owns_property(sr.property_id)
          or (
            public.guest_has_action(sr.property_id, 'security.own')
            and sr.created_by_role = 'guest'
            and lower(btrim(coalesce(sr.created_by_email, ''))) = lower(btrim(coalesce(auth.email(), '')))
          )
        )
    );
  end if;

  return false;
end;
$fn$;

revoke all on function public.can_read_chat_file(text) from public, anon;
revoke all on function public.can_read_request_photo(text) from public, anon;
grant execute on function public.can_read_chat_file(text) to authenticated;
grant execute on function public.can_read_request_photo(text) to authenticated;

-- Book invites tab gates: approve does not invite; create requires approved+email.
-- ROLLBACK only — no durable invites/access/email.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_pid bigint := 6;
  v_oid bigint;
  v_email text;
  v_version int;
  v_approved timestamptz;
  v_invite_before int;
  v_invite_after int;
  v_outbox_before int;
  v_outbox_after int;
  v_err text;
  v_ok boolean;
  v_res jsonb;
  v_apt_count int;
  v_legacy1 boolean;
  v_legacy12 boolean;
  v_token text;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_apt_count from public.properties where archived_at is null;
  if v_apt_count <> 115 then
    raise exception 'FAIL apartments=%', v_apt_count;
  end if;

  select coalesce(bool_or(book_card_legacy_access), false) into v_legacy1
  from public.properties where apartment_number::text in ('1','01') and archived_at is null;
  select coalesce(bool_or(book_card_legacy_access), false) into v_legacy12
  from public.properties where apartment_number::text in ('12','012') and archived_at is null;
  if v_legacy1 is not true or v_legacy12 is not true then
    raise exception 'FAIL legacy';
  end if;
  raise notice 'OK apartments_legacy';

  select r.id, r.email, p.book_card_version, p.book_card_approved_at
    into v_oid, v_email, v_version, v_approved
  from public.property_registry_people r
  join public.properties p on p.id = r.property_id
  where r.property_id = v_pid and r.relation_type = 'owner' and r.deregistered_at is null
  order by r.id limit 1;

  if v_approved is not null then
    raise exception 'FAIL apt2 already approved';
  end if;

  select count(*) into v_invite_before from public.property_access_invites where property_id = v_pid;
  select count(*) into v_outbox_before
  from public.email_outbox
  where module_key = 'pb1_invite'
    and coalesce(payload->>'apartment', '') in ('2', '№2');

  -- Direct RPC before approve must fail
  v_ok := false;
  begin
    perform public.admin_create_property_invite(v_pid, v_oid);
    v_ok := true;
  exception when others then
    v_err := sqlerrm;
    if position('card_not_approved' in v_err) = 0 then
      raise exception 'FAIL expected card_not_approved: %', v_err;
    end if;
  end;
  if v_ok then raise exception 'FAIL invite before approve'; end if;
  raise notice 'OK rpc_rejects_before_approve';

  -- Approve (will roll back)
  v_res := public.admin_approve_property_book_card(v_pid, v_version);
  if coalesce((v_res ->> 'invite_sent')::boolean, true) is true then
    raise exception 'FAIL approve reported invite_sent';
  end if;
  select count(*) into v_invite_after from public.property_access_invites where property_id = v_pid;
  if v_invite_after <> v_invite_before then
    raise exception 'FAIL approve created invites %→%', v_invite_before, v_invite_after;
  end if;
  raise notice 'OK approve_does_not_create_invite';

  -- Empty email rejected
  update public.property_registry_people set email = null where id = v_oid;
  v_ok := false;
  begin
    perform public.admin_create_property_invite(v_pid, v_oid);
    v_ok := true;
  exception when others then
    v_err := sqlerrm;
    if position('email required' in v_err) = 0 then
      raise exception 'FAIL expected email required: %', v_err;
    end if;
  end;
  if v_ok then raise exception 'FAIL invite without email'; end if;
  update public.property_registry_people set email = v_email where id = v_oid;
  raise notice 'OK rpc_rejects_missing_email';

  -- Create once
  v_res := public.admin_create_property_invite(v_pid, v_oid);
  if v_res ->> 'status' is distinct from 'pending' then
    raise exception 'FAIL create status %', v_res;
  end if;
  v_token := v_res ->> 'token';

  -- Second create for same owner expires previous pending (server behavior) —
  -- UI must call resend instead; still only one pending after.
  v_res := public.admin_create_property_invite(v_pid, v_oid);
  select count(*) into v_invite_after
  from public.property_access_invites
  where property_id = v_pid and status = 'pending';
  if v_invite_after <> 1 then
    raise exception 'FAIL pending count after second create=%', v_invite_after;
  end if;
  raise notice 'OK single_pending_after_recreate';

  -- Resend returns new token without leaving two pending
  select id::text into v_err
  from public.property_access_invites
  where property_id = v_pid and status = 'pending'
  order by created_at desc limit 1;
  v_res := public.admin_resend_property_invite(v_err::uuid);
  select count(*) into v_invite_after
  from public.property_access_invites
  where property_id = v_pid and status = 'pending';
  if v_invite_after <> 1 then
    raise exception 'FAIL pending after resend=%', v_invite_after;
  end if;
  raise notice 'OK resend_keeps_one_pending';

  select count(*) into v_outbox_after
  from public.email_outbox
  where module_key = 'pb1_invite';
  -- RPC create does not enqueue mail by itself (client notify does)
  raise notice 'INFO outbox_before=% after=% (RPC alone should not enqueue)', v_outbox_before, v_outbox_after;

  raise notice 'PASS book_invites_tab_gates';
end;
$$;

rollback;

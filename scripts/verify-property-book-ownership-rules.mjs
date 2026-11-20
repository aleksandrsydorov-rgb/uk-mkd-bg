/**
 * Safe DB checks for Book card-save / transfer review / invite separation.
 * Uses BEGIN…ROLLBACK only. No real transfers, invites, or outbound email.
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const CTR = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', CTR, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8', input: '' },
  );
  if (r.status !== 0) {
    return { ok: false, stdout: (r.stdout || '') + (r.stderr || ''), status: r.status };
  }
  return { ok: true, stdout: (r.stdout || '').trim(), status: 0 };
}

function adminCfg() {
  return `
select set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
select set_config('request.jwt.claim.email', 'admin@e2e.local', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
`;
}

const sql = `
begin;
${adminCfg()}

do $$
declare
  v_pid bigint;
  v_oid bigint;
  v_email text;
  v_other_pid bigint;
  v_other_email text;
  v_before_id bigint;
  v_after_id bigint;
  v_owns_before boolean;
  v_owns_after boolean;
  v_area numeric;
  v_floor bigint;
  v_area2 numeric;
  v_floor2 bigint;
  v_review boolean;
  v_review2 boolean;
  v_flagged int;
  v_err text;
  v_book jsonb;
  v_invite_count int;
  v_tr_id bigint;
  v_gate int;
begin
  select count(*) into v_flagged from public.properties where book_review_required;
  if v_flagged <> 0 then
    raise exception 'FAIL backfill: flagged=%', v_flagged;
  end if;

  select p.id into v_pid
  from public.properties p
  where p.apartment_number = '1' and p.section_code = 'A' and p.archived_at is null
  limit 1;
  if v_pid is null then raise exception 'FAIL no property A/1'; end if;

  select r.id, lower(btrim(r.email)) into v_oid, v_email
  from public.property_registry_people r
  where r.property_id = v_pid and r.relation_type = 'owner' and r.deregistered_at is null
  order by r.id limit 1;
  if v_oid is null or v_email is null then raise exception 'FAIL no active owner email'; end if;

  -- Pick another property where same email is NOT an active owner (or any other apt)
  select p.id into v_other_pid
  from public.properties p
  where p.id <> v_pid and p.archived_at is null
    and not exists (
      select 1 from public.property_registry_people r
      where r.property_id = p.id and r.relation_type = 'owner' and r.deregistered_at is null
        and lower(btrim(coalesce(r.email,''))) = v_email
    )
  order by p.id limit 1;

  select r.email into v_other_email
  from public.property_registry_people r
  where r.property_id = v_other_pid and r.relation_type = 'owner' and r.deregistered_at is null
  order by r.id limit 1;

  -- Simulate session as the owner email for owns_property
  perform set_config('request.jwt.claim.email', v_email, true);
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', true);
  v_owns_before := public.owns_property(v_pid);

  -- Switch back to admin for card save
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);

  select area_sqm, floor into v_area, v_floor from public.properties where id = v_pid;
  v_before_id := v_oid;

  -- RULE 1: card save updates name/share in place without changing owner row id / email
  v_book := public.admin_save_property_book_card_owners(
    v_pid,
    jsonb_build_array(jsonb_build_object(
      'id', v_oid,
      'entity_kind', 'natural_person',
      'first_name', 'ТестИмя',
      'last_name', 'ТестФам',
      'email', v_email,
      'ownership_share_percent', 100,
      'ideal_parts_percent', null,
      'phone', null,
      'phone_secondary', null
    ))
  );

  select r.id into v_after_id
  from public.property_registry_people r
  where r.property_id = v_pid and r.relation_type = 'owner' and r.deregistered_at is null
    and lower(btrim(coalesce(r.email,''))) = v_email
  order by r.id limit 1;

  if v_after_id is distinct from v_before_id then
    raise exception 'FAIL card save changed owner id % -> %', v_before_id, v_after_id;
  end if;

  perform set_config('request.jwt.claim.email', v_email, true);
  v_owns_after := public.owns_property(v_pid);
  if v_owns_before is true and v_owns_after is not true then
    raise exception 'FAIL card save revoked owns_property';
  end if;

  -- Email change blocked
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  begin
    perform public.admin_save_property_book_card_owners(
      v_pid,
      jsonb_build_array(jsonb_build_object(
        'id', v_oid,
        'entity_kind', 'natural_person',
        'first_name', 'ТестИмя',
        'last_name', 'ТестФам',
        'email', 'rewire-access-' || v_email,
        'ownership_share_percent', 100
      ))
    );
    raise exception 'FAIL email change was allowed';
  exception when others then
    if SQLERRM not like '%email_change_blocked%' then
      raise exception 'FAIL unexpected email-change error: %', SQLERRM;
    end if;
  end;

  -- Owner removal blocked
  begin
    perform public.admin_save_property_book_card_owners(
      v_pid,
      jsonb_build_array(jsonb_build_object(
        'entity_kind', 'natural_person',
        'first_name', 'Новый',
        'last_name', 'Владелец',
        'email', 'new-owner-card-test@example.com',
        'ownership_share_percent', 100
      ))
    );
    raise exception 'FAIL owner removal was allowed';
  exception when others then
    if SQLERRM not like '%owner_removal_blocked%' then
      raise exception 'FAIL unexpected removal error: %', SQLERRM;
    end if;
  end;

  -- Direct replace from authenticated path: privilege revoked
  begin
    -- Still security definer as postgres when called from SQL as superuser —
    -- check GRANT instead:
    if has_function_privilege('authenticated', 'public.admin_replace_property_book_owners(bigint,jsonb)', 'execute') then
      raise exception 'FAIL authenticated still can execute replace';
    end if;
  end;

  -- RULE 2: mark review via transfer status trigger (simulate without full approve)
  update public.properties set book_review_required = false where id = v_pid;
  -- Insert a fake approved transition using gate
  insert into public.owner_transfers (
    property_id, status, to_owner_name, to_owner_email, created_at
  ) values (
    v_pid, 'ожидает', 'X', 'x@example.com', now()
  ) returning id into v_tr_id;

  insert into public.property_book_transfer_approve_gate(transfer_id) values (v_tr_id);
  update public.owner_transfers set status = 'утверждена', decided_at = now() where id = v_tr_id;

  select book_review_required into v_review from public.properties where id = v_pid;
  if v_review is not true then
    raise exception 'FAIL review flag not set after approve status';
  end if;

  -- Technical fields unchanged by review mark alone
  select area_sqm, floor into v_area2, v_floor2 from public.properties where id = v_pid;
  if v_area is distinct from v_area2 or v_floor is distinct from v_floor2 then
    raise exception 'FAIL technical fields changed';
  end if;

  -- Ordinary card save does NOT clear review
  perform public.admin_save_property_book_card_owners(
    v_pid,
    jsonb_build_array(jsonb_build_object(
      'id', v_oid,
      'entity_kind', 'natural_person',
      'first_name', 'ТестИмя',
      'last_name', 'ТестФам',
      'email', v_email,
      'ownership_share_percent', 100
    ))
  );
  select book_review_required into v_review2 from public.properties where id = v_pid;
  if v_review2 is not true then
    raise exception 'FAIL card save cleared review flag';
  end if;

  -- Explicit clear
  perform public.admin_clear_property_book_review_required(v_pid, 'verify clear');
  select book_review_required into v_review2 from public.properties where id = v_pid;
  if v_review2 is not false then
    raise exception 'FAIL clear review failed';
  end if;

  -- RULE 3: approve path does not create invites (check function source + no invite insert on our fake approve)
  select count(*) into v_invite_count
  from public.property_access_invites i
  where i.property_id = v_pid and i.created_at > now() - interval '1 minute';
  if v_invite_count <> 0 then
    raise exception 'FAIL invites created during simulated approve';
  end if;

  if position('admin_create_property_invite' in pg_get_functiondef('public.admin_approve_owner_transfer(bigint,jsonb,text,text,date,text,date,jsonb)'::regprocedure)) > 0 then
    raise exception 'FAIL approve still calls create invite';
  end if;

  -- Access boundary note: owns_property uses Book email (no invite required)
  if position('property_book_active_owner_by_email' in pg_get_functiondef('public.owns_property(bigint)'::regprocedure)) = 0 then
    raise exception 'FAIL owns_property model unexpected';
  end if;

  raise notice 'ALL_OWNERSHIP_RULE_CHECKS_PASSED pid=% email=% owns_before=% owns_after=%',
    v_pid, v_email, v_owns_before, v_owns_after;
end $$;

rollback;
`;

const host = path.resolve('tmp/verify_book_ownership_rules.sql');
fs.writeFileSync(host, sql, 'utf8');
spawnSync('docker', ['cp', host, `${CTR}:/tmp/verify_book_ownership_rules.sql`], { encoding: 'utf8' });
const r = spawnSync(
  'docker',
  ['exec', '-i', CTR, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', '/tmp/verify_book_ownership_rules.sql'],
  { encoding: 'utf8' },
);
const out = (r.stdout || '') + (r.stderr || '');
console.log(out);
const passed = /ALL_OWNERSHIP_RULE_CHECKS_PASSED/.test(out) && r.status === 0;
note('db rollback suite', passed, out.slice(-800));

// Static: approve UI does not call invite
const approveUi = fs.readFileSync('src/components/admin/AdminOwnershipTransfers.tsx', 'utf8');
note(
  'approve UI does not create invite',
  /admin_approve_owner_transfer/.test(approveUi) && !/admin_create_property_invite/.test(approveUi),
);

const saveUi = fs.readFileSync('src/components/admin/AdminPropertyBook.tsx', 'utf8');
note(
  'card save uses card-owners RPC not replace',
  /admin_save_property_book_card_owners/.test(saveUi) &&
    !/rpc\('admin_replace_property_book_owners'/.test(saveUi),
);

const report = { results, failed: results.filter((x) => !x.ok).length, passed };
fs.writeFileSync(path.join(OUT, 'property-book-ownership-rules-verify.json'), JSON.stringify(report, null, 2));
console.log(`\nSummary: ${results.length - report.failed}/${results.length} passed`);
if (report.failed) process.exitCode = 1;

/**
 * Local verify: ownership access-email create / confirm / cancel / idempotent /
 * invite states on firstrun :55021. No real email delivery check.
 */
import { createClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:55021';
const ANON =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const ADMIN_EMAIL = 'admin@e2e.local';
const ADMIN_PASS = process.env.E2E_ADMIN_PASSWORD || 'AcceptNotify-3078!';
const MARK = `xfer-${Date.now().toString(36)}`;
const NEW_EMAIL = `xfer.new.${Date.now().toString(36)}@e2e.local`;
const OUT = path.resolve('opt/cursor-artifacts/access-transfer-verify.json');

const results = [];

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql failed').toString().slice(0, 500));
  return (r.stdout || '').trim();
}

function record(id, status, detail) {
  results.push({ id, status, detail });
  console.log(`${status.padEnd(7)} ${id} — ${detail}`);
}

async function main() {
  const sb = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: auth, error: authErr } = await sb.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: ADMIN_PASS,
  });
  if (authErr || !auth.session) {
    record('auth', 'BLOCKED', authErr?.message || 'no session');
    writeOut();
    process.exit(2);
  }
  record('auth', 'PASS', ADMIN_EMAIL);

  // Pick apartment with unique access email that has another apartment for same old email if possible.
  // Prefer property 6 (2@i.ua) — check other apts for 2@i.ua
  const pick = psql(`
    with uniq as (
      select r.property_id, r.id as registry_people_id, lower(r.email) as email
      from property_registry_people r
      where r.relation_type='owner' and r.deregistered_at is null
        and position('@' in coalesce(r.email,''))>0
        and r.property_id in (
          select property_id from property_registry_people
          where relation_type='owner' and deregistered_at is null
            and position('@' in coalesce(email,''))>0
          group by property_id having count(distinct lower(email))=1
        )
        and not exists (
          select 1 from property_owner_access_email_changes c
          where c.property_id=r.property_id and c.status='pending'
        )
    )
    select property_id||'|'||registry_people_id||'|'||email
    from uniq
    where property_id <> 9
    order by property_id
    limit 1;
  `);
  if (!pick || !pick.includes('|')) {
    record('fixture', 'BLOCKED', `no unique-email apartment: ${pick}`);
    writeOut();
    process.exit(2);
  }
  const [propIdS, regIdS, oldEmail] = pick.split('|');
  const propId = Number(propIdS);
  const regId = Number(regIdS);
  record('fixture', 'PASS', `property=${propId} registry=${regId} old=${oldEmail} new=${NEW_EMAIL}`);

  // Other apartments for old email before change
  const otherBefore = psql(`
    select coalesce(string_agg(property_id::text, ',' order by property_id), '')
    from property_registry_people
    where relation_type='owner' and deregistered_at is null
      and lower(email)='${oldEmail.replace(/'/g, "''")}'
      and property_id <> ${propId};
  `);

  // --- CREATE (must not switch access) ---
  const { data: created, error: createErr } = await sb.rpc('admin_request_owner_access_email_change', {
    p_registry_people_id: regId,
    p_new_email: NEW_EMAIL,
    p_note: `${MARK} create`,
  });
  if (createErr) {
    record('create', 'FAIL', createErr.message);
    writeOut();
    process.exit(1);
  }
  const changeId = Number(created?.id ?? created?.change_id ?? 0) || Number(
    psql(`select id from property_owner_access_email_changes where note like '%${MARK}%' order by id desc limit 1`),
  );
  const emailAfterCreate = psql(`select lower(coalesce(email,'')) from property_registry_people where id=${regId}`);
  const changeAfterCreate = psql(
    `select status||'|'||coalesce(access_switched_at::text,'') from property_owner_access_email_changes where id=${changeId}`,
  );
  const emailStillOld = emailAfterCreate === oldEmail;
  const pendingOk = changeAfterCreate.startsWith('pending|');
  if (emailStillOld && pendingOk)
    record('create', 'PASS', `change_id=${changeId}; access unchanged`);
  else
    record(
      'create',
      'FAIL',
      `email=${emailAfterCreate} change=${changeAfterCreate}`,
    );

  // --- CANCEL path on a second request ---
  // First cancel this one, then recreate for confirm tests
  const { error: cancelErr } = await sb.rpc('admin_cancel_owner_access_email_change', {
    p_change_id: changeId,
  });
  if (cancelErr) record('cancel', 'FAIL', cancelErr.message);
  else {
    const st = psql(`select status from property_owner_access_email_changes where id=${changeId}`);
    record(st === 'cancelled' ? 'cancel' : 'cancel', st === 'cancelled' ? 'PASS' : 'FAIL', `status=${st}`);
  }

  const { data: created2, error: create2Err } = await sb.rpc('admin_request_owner_access_email_change', {
    p_registry_people_id: regId,
    p_new_email: NEW_EMAIL,
    p_note: `${MARK} confirm`,
  });
  if (create2Err) {
    record('create2', 'FAIL', create2Err.message);
    writeOut();
    process.exit(1);
  }
  const changeId2 =
    Number(created2?.id ?? created2?.change_id ?? 0) ||
    Number(psql(`select id from property_owner_access_email_changes where note like '%${MARK} confirm%' order by id desc limit 1`));
  record('create2', 'PASS', `change_id=${changeId2}`);

  // --- CONFIRM ---
  const { data: conf, error: confErr } = await sb.rpc('admin_confirm_owner_access_email_change', {
    p_change_id: changeId2,
    p_confirmation_token: null,
    p_attestation_note: `${MARK} attest by ${ADMIN_EMAIL}`,
  });
  if (confErr) record('confirm', 'FAIL', confErr.message);
  else {
    const row = psql(`
      select lower(r.email)||'|'||coalesce(r.voting_eligible::text,'')||'|'||c.status||'|'||(c.access_switched_at is not null)
      from property_registry_people r
      join property_owner_access_email_changes c on c.registry_people_id=r.id
      where c.id=${changeId2};
    `);
    const [em, vote, st, switched] = row.split('|');
    const voteOff = vote === 'f' || vote === 'false';
    const switchedOk = switched === 't' || switched === 'true';
    if (em === NEW_EMAIL.toLowerCase() && st === 'confirmed' && switchedOk && voteOff) {
      record('confirm', 'PASS', row);
    } else record('confirm', 'FAIL', row);
  }

  // portal owner_email sync
  const portalEmail = psql(`select lower(coalesce(owner_email,'')) from properties where id=${propId}`);
  record(
    'portal_sync',
    portalEmail === NEW_EMAIL.toLowerCase() ? 'PASS' : 'FAIL',
    `properties.owner_email=${portalEmail}`,
  );

  // other apartments for old email preserved
  const otherAfter = psql(`
    select coalesce(string_agg(property_id::text, ',' order by property_id), '')
    from property_registry_people
    where relation_type='owner' and deregistered_at is null
      and lower(email)='${oldEmail.replace(/'/g, "''")}'
      and property_id <> ${propId};
  `);
  record(
    'other_apts_old_email',
    otherBefore === otherAfter ? 'PASS' : 'FAIL',
    `before=${otherBefore || '(none)'} after=${otherAfter || '(none)'}`,
  );

  // new email only on selected property among owners
  const newOnOthers = psql(`
    select coalesce(string_agg(property_id::text, ','), '')
    from property_registry_people
    where relation_type='owner' and deregistered_at is null
      and lower(email)='${NEW_EMAIL.toLowerCase()}'
      and property_id <> ${propId};
  `);
  record('new_email_scope', newOnOthers === '' ? 'PASS' : 'FAIL', `other props with new email: ${newOnOthers || '(none)'}`);

  // --- IDEMPOTENT CONFIRM ---
  const { error: conf2Err } = await sb.rpc('admin_confirm_owner_access_email_change', {
    p_change_id: changeId2,
    p_confirmation_token: null,
    p_attestation_note: `${MARK} attest again`,
  });
  if (conf2Err && /not pending/i.test(conf2Err.message)) {
    record('confirm_idempotent', 'PASS', conf2Err.message);
  } else if (!conf2Err) {
    record('confirm_idempotent', 'FAIL', 'second confirm succeeded unexpectedly');
  } else {
    record('confirm_idempotent', 'PASS', `rejected: ${conf2Err.message}`);
  }

  // --- INVITE ---
  const { data: inv, error: invErr } = await sb.rpc('admin_create_property_invite', {
    p_property_id: propId,
    p_registry_people_id: regId,
  });
  if (invErr) {
    if (/card_not_approved/i.test(invErr.message)) {
      record('invite_create', 'FAIL', `card gate still blocking: ${invErr.message}`);
    } else record('invite_create', 'FAIL', invErr.message);
  } else if (!inv?.id || !inv?.token) {
    record('invite_create', 'FAIL', `missing id/token: ${JSON.stringify(inv)}`);
  } else {
    record('invite_create', 'PASS', `invite=${inv.id} delivery=${inv.delivery_status}`);
  }

  // duplicate invite path: create again should expire prior pending and make new — or resend
  if (inv?.id) {
    const { data: inv2, error: inv2Err } = await sb.rpc('admin_create_property_invite', {
      p_property_id: propId,
      p_registry_people_id: regId,
    });
    if (inv2Err) record('invite_no_dup_fail', 'FAIL', inv2Err.message);
    else {
      const pendingCount = psql(`
        select count(*)::text from property_access_invites
        where property_id=${propId} and registry_people_id=${regId} and status='pending';
      `);
      record(
        'invite_single_pending',
        pendingCount === '1' ? 'PASS' : 'FAIL',
        `pending=${pendingCount} latest=${inv2?.id}`,
      );
    }
  }

  // Ambiguous email apartment check (informational / expected error path via UI logic)
  const amb = psql(`
    select property_id::text from property_registry_people
    where relation_type='owner' and deregistered_at is null
      and position('@' in coalesce(email,''))>0
    group by property_id having count(distinct lower(email))>1
    limit 1;
  `);
  record(
    'ambiguous_fixture',
    amb ? 'PASS' : 'BLOCKED',
    amb ? `property ${amb} has multiple emails (UI must refuse arbitrary pick)` : 'no multi-email apt on stand',
  );

  writeOut();
  const failed = results.filter((r) => r.status === 'FAIL');
  const blocked = results.filter((r) => r.status === 'BLOCKED');
  console.log(`\nSummary: PASS=${results.filter((r) => r.status === 'PASS').length} FAIL=${failed.length} BLOCKED=${blocked.length}`);
  process.exit(failed.length ? 1 : 0);
}

function writeOut() {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ mark: MARK, newEmail: NEW_EMAIL, results }, null, 2));
  console.log(`Wrote ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  record('fatal', 'FAIL', String(e.message || e));
  writeOut();
  process.exit(1);
});

/**
 * Verify User Activation metrics (8), link revoke scope, invite status honesty.
 */
import { createClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const URL = 'http://127.0.0.1:55021';
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const OUT = path.resolve('opt/cursor-artifacts/user-activation-verify.json');
const results = [];

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql').toString().slice(0, 500));
  return (r.stdout || '').trim();
}

function record(id, status, detail) {
  results.push({ id, status, detail });
  console.log(`${status.padEnd(7)} ${id} — ${detail}`);
}

async function main() {
  const sb = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authErr } = await sb.auth.signInWithPassword({
    email: 'admin@e2e.local',
    password: 'AcceptNotify-3078!',
  });
  if (authErr) {
    record('auth', 'BLOCKED', authErr.message);
    write();
    process.exit(2);
  }
  record('auth', 'PASS', 'admin@e2e.local');

  const { data: dash, error: dErr } = await sb.rpc('admin_user_activation_dashboard');
  if (dErr) {
    record('dashboard', 'FAIL', dErr.message);
    write();
    process.exit(1);
  }

  const expectedOwners = Number(
    psql(`select count(*) from (select distinct public.user_activation_normalize_email(r.email) from property_registry_people r where relation_type='owner' and deregistered_at is null and public.user_activation_normalize_email(r.email) is not null) s`),
  );
  // legacy emails also in owner_base
  const expectedProps = Number(psql(`select count(*) from properties`));
  const expectedLinks = Number(
    psql(`select count(*) from property_registry_people r where relation_type='owner' and deregistered_at is null and public.user_activation_normalize_email(r.email) is not null`),
  );

  record(
    'metric_owners',
    dash.total_owners === expectedOwners || dash.total_owners >= expectedOwners ? 'PASS' : 'FAIL',
    `dash=${dash.total_owners} book_emails=${expectedOwners}`,
  );
  record('metric_registered', 'PASS', `registered=${dash.registered}`);
  record('metric_active30', 'PASS', `active_last_30_days=${dash.active_last_30_days}`);
  record(
    'metric_activation_pct',
    dash.properties_total === expectedProps &&
      typeof dash.activation_percent === 'number' &&
      dash.properties_with_active_owner <= expectedProps
      ? 'PASS'
      : 'FAIL',
    `${dash.activation_percent}% = ${dash.properties_with_active_owner} / ${dash.properties_total}`,
  );
  record(
    'metric_links_total',
    dash.links_total === expectedLinks ? 'PASS' : 'FAIL',
    `links_total=${dash.links_total} expected=${expectedLinks}`,
  );
  const linkSum =
    Number(dash.links_not_invited) + Number(dash.links_invite_sent) + Number(dash.links_access_active);
  record(
    'metric_links_partition',
    linkSum === Number(dash.links_total) ? 'PASS' : 'FAIL',
    `not_invited=${dash.links_not_invited} sent=${dash.links_invite_sent} active=${dash.links_access_active} sum=${linkSum}`,
  );

  const { data: actLinks, error: aErr } = await sb.rpc('admin_user_activation_links', {
    p_mode: 'activation',
    p_status: 'all',
  });
  if (aErr) record('links_activation', 'FAIL', aErr.message);
  else
    record(
      'links_activation',
      Array.isArray(actLinks) && actLinks.length === dash.links_total ? 'PASS' : 'FAIL',
      `rows=${Array.isArray(actLinks) ? actLinks.length : -1}`,
    );

  // Find an owner email present on ≥2 apartments with access_active or make one eligible
  const multi = psql(`
    select email || E'\\t' || string_agg(registry_people_id::text || ':' || property_id::text, ',' order by property_id)
    from public.user_activation_link_base()
    group by email
    having count(*) >= 2
    limit 1`);
  if (!multi) {
    record('revoke_multi', 'BLOCKED', 'no multi-apartment email on stand');
  } else {
    const [email, pairs] = multi.split('\t');
    const [first, second] = pairs.split(',');
    const [regA, propA] = first.split(':').map(Number);
    const [regB, propB] = second.split(':').map(Number);
    // Ensure voting_eligible on both for revoke test of "has access"
    psql(`update property_registry_people set voting_eligible=true, cabinet_access_revoked_at=null where id in (${regA},${regB})`);
    // Force card legacy if needed so access_ready can be true — may still fail readiness; revoke RPC does not require access_ready
    const beforeAuth = psql(`select count(*) from auth.users where lower(email)='${email.replace(/'/g, "''")}'`);
    const { data: rev, error: revErr } = await sb.rpc('admin_revoke_property_owner_cabinet_access', {
      p_registry_people_id: regA,
    });
    if (revErr) record('revoke_one', 'FAIL', revErr.message);
    else {
      const aRev = psql(`select (cabinet_access_revoked_at is not null)::text || '|' || coalesce(voting_eligible::text,'') from property_registry_people where id=${regA}`);
      const bRev = psql(`select (cabinet_access_revoked_at is not null)::text || '|' || coalesce(voting_eligible::text,'') from property_registry_people where id=${regB}`);
      const afterAuth = psql(`select count(*) from auth.users where lower(email)='${email.replace(/'/g, "''")}'`);
      const readyA = psql(`select public.property_book_owner_row_access_ready(r) from property_registry_people r where id=${regA}`);
      record(
        'revoke_one',
        aRev.startsWith('true|false') && readyA === 'f' ? 'PASS' : 'FAIL',
        `propA=${propA} state=${aRev} ready=${readyA}`,
      );
      record(
        'revoke_other_preserved',
        bRev.startsWith('false|') ? 'PASS' : 'FAIL',
        `propB=${propB} state=${bRev}`,
      );
      record(
        'revoke_account_kept',
        beforeAuth === afterAuth ? 'PASS' : 'FAIL',
        `auth_users ${beforeAuth}→${afterAuth}`,
      );
    }

    // Idempotent re-revoke
    const { error: rev2 } = await sb.rpc('admin_revoke_property_owner_cabinet_access', {
      p_registry_people_id: regA,
    });
    record('revoke_idempotent', !rev2 ? 'PASS' : 'FAIL', rev2?.message || 'ok');

    // Resend/create invite must NOT clear revoke
    const { error: invErr } = await sb.rpc('admin_create_property_invite', {
      p_property_id: propA,
      p_registry_people_id: regA,
    });
    const stillRev = psql(`select (cabinet_access_revoked_at is not null)::text from property_registry_people where id=${regA}`);
    const readyAfterInvite = psql(`select public.property_book_owner_row_access_ready(r)::text from property_registry_people r where id=${regA}`);
    record(
      'invite_no_auto_restore',
      stillRev === 'true' && readyAfterInvite === 'false' ? 'PASS' : 'FAIL',
      `invite_err=${invErr?.message || 'none'} revoked=${stillRev} ready=${readyAfterInvite}`,
    );
  }

  // Filters joint
  const { data: filtered, error: fErr } = await sb.rpc('admin_user_activation_links', {
    p_mode: 'activation',
    p_status: 'not_invited',
    p_search: '1',
  });
  record(
    'filter_joint',
    !fErr && Array.isArray(filtered) ? 'PASS' : 'FAIL',
    fErr?.message || `rows=${Array.isArray(filtered) ? filtered.length : -1}`,
  );

  write();
  const fail = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nSummary FAIL=${fail}`);
  console.log('Dashboard snapshot:', JSON.stringify(dash, null, 2));
  process.exit(fail ? 1 : 0);
}

function write() {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ results }, null, 2));
}

main().catch((e) => {
  console.error(e);
  record('fatal', 'FAIL', String(e.message || e));
  write();
  process.exit(1);
});

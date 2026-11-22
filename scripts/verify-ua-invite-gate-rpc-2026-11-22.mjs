import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://127.0.0.1:55021';
const ANON =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const results = [];

function record(id, status, detail) {
  results.push({ id, status, detail });
  console.log(`${status.padEnd(7)} ${id} — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status) throw new Error((r.stderr || r.stdout || '').toString().slice(0, 500));
  return (r.stdout || '').trim();
}

async function loginAdmin() {
  const res = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@e2e.local', password: 'AcceptNotify-3078!' }),
  });
  const auth = await res.json();
  if (!auth.access_token) throw new Error('auth failed: ' + JSON.stringify(auth).slice(0, 200));
  return auth.access_token;
}

async function rpcInvite(token, propertyId, registryPeopleId) {
  const res = await fetch(`${URL}/rest/v1/rpc/admin_create_property_invite`, {
    method: 'POST',
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      p_property_id: propertyId,
      p_registry_people_id: registryPeopleId,
    }),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

const token = await loginAdmin();

// 1) Unapproved ordinary row
const unapproved = psql(`
  select registry_people_id::text || E'\\t' || property_id::text || E'\\t' || email
  from public.user_activation_link_base()
  where not invite_card_ok and not invite_transfer_ok
    and link_state in ('NOT_INVITED','ACCESS_REVOKED')
  order by property_id limit 1`).split('\t');
const u1 = await rpcInvite(token, Number(unapproved[1]), Number(unapproved[0]));
record(
  'rpc_unapproved',
  u1.status === 400 && /card_not_approved/i.test(JSON.stringify(u1.body)) ? 'PASS' : 'FAIL',
  { email: unapproved[2], ...u1 },
);

// 2) Formally approved, not invited
const approved = psql(`
  select registry_people_id::text || E'\\t' || property_id::text || E'\\t' || email
  from public.user_activation_link_base()
  where invite_card_ok and link_state='NOT_INVITED'
  order by property_id limit 1`).split('\t');
const u2 = await rpcInvite(token, Number(approved[1]), Number(approved[0]));
const ok2 = u2.status === 200 && u2.body && (u2.body.id || u2.body.token);
record('rpc_approved', ok2 ? 'PASS' : 'FAIL', { email: approved[2], status: u2.status, id: u2.body?.id });
// cleanup pending invite created for approved row so UI stays testable
if (ok2 && u2.body?.id) {
  psql(`update property_access_invites set status='expired' where id='${u2.body.id}'`);
}

// 3) Transfer without card approve — seed if missing
let transfer = psql(`
  select registry_people_id::text || E'\\t' || property_id::text || E'\\t' || email
  from public.user_activation_link_base()
  where invite_transfer_ok and not invite_card_ok and link_state='NOT_INVITED'
  order by property_id limit 1`);
if (!transfer) {
  const seed = psql(`
    select registry_people_id::text || E'\\t' || property_id::text || E'\\t' || email
    from public.user_activation_link_base()
    where not invite_card_ok and not invite_transfer_ok and link_state='NOT_INVITED'
    order by property_id limit 1`).split('\t');
  psql(`
    insert into property_owner_access_email_changes (
      property_id, registry_people_id, old_email, new_email, status,
      initiated_by_email, confirmed_at, confirmation_method, access_switched_at
    ) values (
      ${Number(seed[1])}, ${Number(seed[0])}, 'seed.old@e2e.local', '${seed[2].replace(/'/g, "''")}',
      'confirmed', 'admin@e2e.local', now(), 'admin_attestation', now()
    )`);
  transfer = psql(`
    select registry_people_id::text || E'\\t' || property_id::text || E'\\t' || email
    from public.user_activation_link_base()
    where registry_people_id=${Number(seed[0])}
    limit 1`);
}
const tr = transfer.split('\t');
const gate = psql(`
  select invite_card_ok::text || E'\\t' || invite_transfer_ok::text
  from public.user_activation_link_base() where registry_people_id=${Number(tr[0])} limit 1`);
const [cardOk, xferOk] = gate.split('\t');
const u3 = await rpcInvite(token, Number(tr[1]), Number(tr[0]));
const ok3 = u3.status === 200 && u3.body && u3.body.id;
record(
  'rpc_transfer_without_card',
  ok3 && (cardOk === 'f' || cardOk === 'false') && (xferOk === 't' || xferOk === 'true')
    ? 'PASS'
    : 'FAIL',
  {
    email: tr[2],
    invite_card_ok: cardOk,
    invite_transfer_ok: xferOk,
    status: u3.status,
    id: u3.body?.id,
    err: ok3 ? null : u3.body,
  },
);
if (ok3 && u3.body?.id) {
  psql(`update property_access_invites set status='expired' where id='${u3.body.id}'`);
}

// 4) Forced failure path already covered by unapproved — also wrong owner id
const u4 = await rpcInvite(token, Number(approved[1]), 999999001);
record(
  'rpc_not_owner',
  u4.status >= 400 && /not a current Book owner/i.test(JSON.stringify(u4.body)) ? 'PASS' : 'FAIL',
  { status: u4.status, body: u4.body },
);

// UI checks
async function login(page) {
  await page.goto('http://127.0.0.1:3078/#resident-login', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(300);
  if (!/admin/.test(page.url())) {
    await page.locator('input[type=email]').first().fill('admin@e2e.local');
    await page.locator('input[type=password]').first().fill('AcceptNotify-3078!');
    await page.locator('button[type=submit]').first().click();
    await page.waitForFunction(() => /admin/.test(location.href), null, { timeout: 90000 });
  }
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await login(page);
await page.goto(
  `http://127.0.0.1:3078/admin?section=${encodeURIComponent('активация')}&uaTab=activation`,
  { waitUntil: 'domcontentloaded', timeout: 60000 },
);
await page.waitForSelector('table tbody tr', { timeout: 45000 });
await page.waitForTimeout(900);

const unapprovedEmail = unapproved[2];
const row = page.locator('table tbody tr').filter({ hasText: unapprovedEmail }).first();
const rowText = await row.innerText();
const btnDisabled = await row
  .locator('button')
  .filter({ hasText: /Пригласить|Invite|Покани/i })
  .isDisabled();
record(
  'ui_unapproved_disabled_reason',
  btnDisabled &&
    /Сначала утвердите карточку апартамента в Книге|Approve the apartment card in the Book first/i.test(
      rowText,
    )
    ? 'PASS'
    : 'FAIL',
  rowText.replace(/\s+/g, ' ').slice(0, 220),
);

// Row click opens Book overlay without leaving section
await row.click();
await page.waitForTimeout(1000);
const modal = page.locator('[role="dialog"], [aria-modal="true"]').first();
const modalOpen = await modal.isVisible().catch(() => false);
const url = decodeURIComponent(page.url());
record(
  'ui_row_opens_book_overlay',
  modalOpen && url.includes('активация') && !url.includes('книга') ? 'PASS' : 'FAIL',
  { modalOpen, url: url.slice(0, 120) },
);
await page.screenshot({ path: path.join(OUT, 'ua-invite-gate-unapproved.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(600);

// Transfer row (seeded): button enabled, no false approve reason
const trEmail = tr[2];
const trRow = page.locator('table tbody tr').filter({ hasText: trEmail }).first();
await page.waitForTimeout(400);
// refresh after seed — reload page
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('table tbody tr', { timeout: 45000 });
await page.waitForTimeout(800);
const trRow2 = page.locator('table tbody tr').filter({ hasText: trEmail }).first();
const trText = await trRow2.innerText();
const trEnabled = await trRow2
  .locator('button')
  .filter({ hasText: /Пригласить|Invite|Покани/i })
  .isEnabled()
  .catch(() => false);
record(
  'ui_transfer_enabled_no_false_approve',
  trEnabled && !/Сначала утвердите карточку апартамента в Книге/i.test(trText) ? 'PASS' : 'FAIL',
  trText.replace(/\s+/g, ' ').slice(0, 220),
);
await page.screenshot({ path: path.join(OUT, 'ua-invite-gate-transfer.png') });

await browser.close();
fs.writeFileSync(path.join(OUT, 'ua-invite-gate-rpc-verify.json'), JSON.stringify({ results }, null, 2));
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`FAIL=${fail}`);
process.exit(fail ? 1 : 0);

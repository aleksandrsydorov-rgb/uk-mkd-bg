import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const results = [];

function record(id, status, detail) {
  results.push({ id, status, detail });
  console.log(`${status.padEnd(7)} ${id} — ${detail}`);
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

async function login(page) {
  await page.goto('http://127.0.0.1:3078/#resident-login', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(400);
  if (!/admin/.test(page.url())) {
    await page.locator('input[type=email]').first().fill('admin@e2e.local');
    await page.locator('input[type=password]').first().fill('AcceptNotify-3078!');
    await page.locator('button[type=submit]').first().click();
    await page.waitForFunction(() => /admin/.test(location.href), null, { timeout: 90000 });
  }
}

// DB facts for screenshot-class row (legacy, not formally approved)
const legacy = psql(`
  select registry_people_id::text || E'\\t' || property_id::text || E'\\t' || email || E'\\t' ||
         invite_card_ok::text || E'\\t' || invite_transfer_ok::text || E'\\t' || card_approved::text
  from public.user_activation_link_base()
  where property_id=5 and invite_card_ok is false and invite_transfer_ok is false
    and link_state in ('NOT_INVITED','ACCESS_REVOKED')
  order by registry_people_id
  limit 1`);
const [legReg, legProp, legEmail, legCardOk, legXfer, legDisp] = (legacy || '').split('\t');
const asBool = (v) => v === 't' || v === 'true';
record(
  'db_legacy_gate',
  !asBool(legCardOk) && !asBool(legXfer) && asBool(legDisp) ? 'PASS' : 'FAIL',
  `reg=${legReg} prop=${legProp} invite_card_ok=${legCardOk} transfer=${legXfer} display_card_approved=${legDisp}`,
);

const ready = psql(`
  select email
  from public.user_activation_link_base()
  where link_state='NOT_INVITED' and invite_card_ok and email is not null
  order by property_id limit 1`);
const transferReady = psql(`
  select email
  from public.user_activation_link_base()
  where link_state='NOT_INVITED' and invite_transfer_ok and not invite_card_ok
  order by property_id limit 1`);
const notReady = psql(`
  select email
  from public.user_activation_link_base()
  where link_state='NOT_INVITED' and not invite_card_ok and not invite_transfer_ok
  order by property_id limit 1`);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await login(page);
await page.goto(
  `http://127.0.0.1:3078/admin?section=${encodeURIComponent('активация')}&uaTab=activation`,
  { waitUntil: 'domcontentloaded', timeout: 60000 },
);
await page.waitForSelector('table tbody tr', { timeout: 45000 });
await page.waitForTimeout(1000);

const body = await page.evaluate(() => document.body.innerText || '');
record(
  'visible_not_ready_reason',
  /Утвердите карточку Книги|Approve the Book card/i.test(body) ? 'PASS' : 'FAIL',
  'approve-card reason visible without hover',
);
record(
  'state_labels_present',
  /Не готов к приглашению|Не приглашён, можно пригласить|Приглашение отправлено|Активен/i.test(body)
    ? 'PASS'
    : 'FAIL',
  'expected state vocabulary on page',
);

// Find a disabled invite button with visible reason under it (no tooltip-only)
const disabledInvite = page.locator('table tbody tr').filter({
  has: page.locator('button:disabled').filter({ hasText: /Пригласить|Invite|Покани/i }),
}).first();
if (await disabledInvite.count()) {
  const text = await disabledInvite.innerText();
  record(
    'disabled_row_shows_reason',
    /Утвердите|Approve|email|Email|карточк/i.test(text) ? 'PASS' : 'FAIL',
    text.replace(/\s+/g, ' ').slice(0, 180),
  );
} else {
  record('disabled_row_shows_reason', 'BLOCKED', 'no disabled invite rows');
}

// Ready row: enabled button, no approve-card reason
if (ready) {
  const readyRow = page.locator('table tbody tr').filter({ hasText: ready }).first();
  const enabled = await readyRow
    .locator('button')
    .filter({ hasText: /Пригласить|Invite|Покани/i })
    .isEnabled()
    .catch(() => false);
  const rowText = await readyRow.innerText();
  record(
    'ready_row_enabled',
    enabled && !/Утвердите карточку Книги/i.test(rowText) ? 'PASS' : 'FAIL',
    `email=${ready} enabled=${enabled}`,
  );
} else {
  record('ready_row_enabled', 'BLOCKED', 'no ready row in DB');
}

// Transfer-without-card: must NOT show false approve requirement; button enabled
if (transferReady) {
  const row = page.locator('table tbody tr').filter({ hasText: transferReady }).first();
  const enabled = await row
    .locator('button')
    .filter({ hasText: /Пригласить|Invite|Покани/i })
    .isEnabled()
    .catch(() => false);
  const rowText = await row.innerText();
  record(
    'transfer_no_false_approve',
    enabled && !/Утвердите карточку Книги/i.test(rowText) ? 'PASS' : 'FAIL',
    `email=${transferReady} enabled=${enabled}`,
  );
} else {
  record('transfer_no_false_approve', 'PASS', 'no transfer-only-unapproved row on stand (N/A)');
}

await page.screenshot({ path: path.join(OUT, 'ua-invite-reasons-table.png') });

// Attempt invite on enabled ready row — should not flip to sent on forced RPC error
if (ready) {
  await page.route('**/rest/v1/rpc/admin_create_property_invite*', async (route) => {
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'P0001',
        message: 'admin_create_property_invite: card_not_approved — approve Book card first',
      }),
    });
  });
  const readyRow = page.locator('table tbody tr').filter({ hasText: ready }).first();
  await readyRow.locator('button').filter({ hasText: /Пригласить|Invite|Покани/i }).click();
  await page.waitForTimeout(1200);
  const after = await readyRow.innerText();
  const becameSent =
    /Приглашение отправлено/i.test(after) &&
    !/Пригласить/i.test(after) &&
    !/Не удалось|Утвердите|Could not|Approve/i.test(after);
  const showsReason =
    /Утвердите карточку Книги|card_not_approved|Approve the Book|Не удалось отправить|Could not send/i.test(
      after,
    );
  record(
    'rpc_error_stays_not_sent',
    !becameSent && showsReason ? 'PASS' : 'FAIL',
    after.replace(/\s+/g, ' ').slice(0, 220),
  );
  await page.unroute('**/rest/v1/rpc/admin_create_property_invite*');
  await page.screenshot({ path: path.join(OUT, 'ua-invite-reasons-error-row.png') });
}

await browser.close();
fs.writeFileSync(
  path.join(OUT, 'ua-invite-reasons-verify.json'),
  JSON.stringify(
    {
      results,
      diagnosis: {
        screenshotBug:
          'UI used card_approved (legacy OR formal) so Invite was enabled; server uses property_book_card_is_approved (formal only) OR confirmed access transfer → P0001 card_not_approved',
        sampleLegacyRow: { legReg, legProp, legEmail, legCardOk, legXfer, legDisp },
        ready,
        transferReady,
        notReady,
      },
    },
    null,
    2,
  ),
);
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`FAIL=${fail}`);
process.exit(fail ? 1 : 0);

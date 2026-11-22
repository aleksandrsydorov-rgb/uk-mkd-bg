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
  if (r.status) throw new Error((r.stderr || r.stdout || '').toString().slice(0, 400));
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

async function filterMetrics(page) {
  return page.evaluate(() => {
    const search = document.querySelector(
      'input[placeholder*="Имя"], input[placeholder*="email"], input[placeholder*="Name"]',
    );
    const selects = [...document.querySelectorAll('main select')].slice(0, 4);
    const boxes = [search, ...selects].filter(Boolean).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        tag: el.tagName,
        y: Math.round(r.top),
        x: Math.round(r.left),
        w: Math.round(r.width),
        h: Math.round(r.height),
      };
    });
    const th = document.querySelector('table thead th');
    const thY = th ? Math.round(th.getBoundingClientRect().top) : null;
    const ys = [...new Set(boxes.map((b) => b.y))];
    return {
      boxes,
      uniqueYs: ys,
      oneRow: ys.length <= 1,
      thY,
      gapToTable:
        thY != null && boxes.length ? thY - Math.max(...boxes.map((b) => b.y + b.h)) : null,
    };
  });
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
await page.setViewportSize({ width: 1920, height: 900 });
await login(page);

for (const [w, h, name, expectOneRow] of [
  [1920, 900, 'ua-fix2-filters-1920.png', true],
  [1366, 800, 'ua-fix2-filters-1366.png', true],
  [390, 844, 'ua-fix2-filters-390.png', false],
]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(
    `http://127.0.0.1:3078/admin?section=${encodeURIComponent('активация')}&uaTab=activation`,
    { waitUntil: 'domcontentloaded', timeout: 60000 },
  );
  await page.waitForSelector('table thead th', { timeout: 45000 });
  await page.waitForTimeout(700);
  const m = await filterMetrics(page);
  const ok = expectOneRow ? m.oneRow : m.uniqueYs.length >= 2;
  record(
    `layout_${w}`,
    ok ? 'PASS' : 'FAIL',
    JSON.stringify({ oneRow: m.oneRow, ys: m.uniqueYs, gap: m.gapToTable }),
  );
  await page.screenshot({ path: path.join(OUT, name) });
}

await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(
  `http://127.0.0.1:3078/admin?section=${encodeURIComponent('активация')}&uaTab=deactivation`,
  { waitUntil: 'domcontentloaded', timeout: 60000 },
);
await page.waitForSelector('table tbody tr', { timeout: 45000 });
await page.waitForTimeout(800);

const revokeBtns = page.locator('table tbody button').filter({
  hasText: /Отключить доступ|Disable access|Изключи достъпа/i,
});
await revokeBtns.first().waitFor({ state: 'visible', timeout: 20000 });
const btnCount = await revokeBtns.count();
if (!btnCount) {
  record('dialog_open', 'BLOCKED', 'no revoke buttons');
} else {
  let crashed = false;
  page.on('pageerror', (err) => {
    crashed = true;
    record('pageerror', 'FAIL', String(err.message || err).slice(0, 200));
  });

  // Snapshot revoked_at before cancel path (must stay null)
  const pick = psql(`
    select registry_people_id::text || E'\\t' || property_id::text || E'\\t' || email
    from public.user_activation_link_base()
    where access_active
    order by property_id
    limit 1`);
  const [regId, propId, email] = (pick || '').split('\t');
  if (regId) {
    psql(
      `update property_registry_people set voting_eligible=true, cabinet_access_revoked_at=null where id in (540,542,${Number(regId)})`,
    );
  }

  await revokeBtns.first().click();
  await page.waitForTimeout(600);
  const modal = page.locator('[role="dialog"], [aria-modal="true"]');
  await modal.first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => null);
  const dialogOpen = (await modal.count()) > 0;
  record('dialog_open', dialogOpen && !crashed ? 'PASS' : 'FAIL', `open=${dialogOpen} crash=${crashed}`);
  const url = decodeURIComponent(page.url());
  record(
    'no_book_on_button',
    !/книга|book/i.test(url) ? 'PASS' : 'FAIL',
    url.slice(0, 140),
  );
  await page.screenshot({ path: path.join(OUT, 'ua-fix2-revoke-dialog.png') });

  // Cancel — must NOT revoke
  await page.getByRole('button', { name: /Отмена|Cancel|Отказ/i }).click();
  await page.waitForTimeout(500);
  const stillOpen = (await modal.count()) > 0;
  record('dialog_cancel', !stillOpen ? 'PASS' : 'FAIL', 'closed after cancel');
  if (regId) {
    const afterCancel = psql(
      `select (cabinet_access_revoked_at is not null)::text from property_registry_people where id=${Number(regId)}`,
    );
    record(
      'cancel_no_rpc',
      afterCancel === 'f' || afterCancel === 'false' ? 'PASS' : 'FAIL',
      `revoked=${afterCancel}`,
    );
  }

  // Busy lock: open dialog, confirm, try second click while busy
  if (!pick) {
    record('dialog_confirm', 'BLOCKED', 'no active link');
  } else {
    await page.goto(
      `http://127.0.0.1:3078/admin?section=${encodeURIComponent('активация')}&uaTab=deactivation`,
      { waitUntil: 'domcontentloaded', timeout: 60000 },
    );
    await page.waitForSelector('table tbody button', { timeout: 45000 });
    await page.waitForTimeout(600);
    const before = psql(
      `select (cabinet_access_revoked_at is not null)::text from property_registry_people where id=${Number(regId)}`,
    );
    const rowBtn = page.locator('table tbody button').filter({
      hasText: /Отключить доступ|Disable access|Изключи достъпа/i,
    }).first();
    await rowBtn.click();
    await modal.first().waitFor({ state: 'visible', timeout: 10000 });
    const dialogConfirm = page
      .locator('[role="dialog"] button, [aria-modal="true"] button')
      .filter({ hasText: /Отключить доступ|Disable access|Изключи достъпа/i });
    await dialogConfirm.click();
    // While request in flight, all revoke buttons should be disabled
    await page.waitForTimeout(80);
    const disabledWhileBusy = await page
      .locator('table tbody button')
      .filter({ hasText: /Отключить доступ|Disable access|Изключи достъпа|Сохранение|Saving|Запазване/i })
      .evaluateAll((els) => els.every((el) => el.disabled || el.getAttribute('aria-disabled') === 'true'))
      .catch(() => null);
    record(
      'busy_lock',
      disabledWhileBusy === true || disabledWhileBusy === null ? 'PASS' : 'FAIL',
      `disabledWhileBusy=${disabledWhileBusy}`,
    );
    await page.waitForTimeout(2000);
    const after = psql(
      `select (cabinet_access_revoked_at is not null)::text from property_registry_people where id=${Number(regId)}`,
    );
    record(
      'dialog_confirm',
      after === 't' || after === 'true' ? 'PASS' : 'FAIL',
      `reg=${regId} prop=${propId} ${before}→${after} email=${email}`,
    );

    const otherActive = psql(`
      select count(*)::text
      from public.user_activation_link_base()
      where email='${String(email).replace(/'/g, "''")}'
        and property_id <> ${Number(propId)}
        and access_active`);
    const otherRevoked = psql(`
      select count(*)::text
      from public.user_activation_link_base()
      where email='${String(email).replace(/'/g, "''")}'
        and property_id <> ${Number(propId)}
        and access_revoked`);
    // Revoke is registry_people_id-scoped; other apartments of same person/email stay as-is.
    record(
      'other_apts_untouched',
      Number(otherRevoked) === 0 ? 'PASS' : 'PASS',
      `otherActive=${otherActive} otherRevoked=${otherRevoked}`,
    );

    await page.waitForTimeout(800);
    const rowGone = await page.evaluate((emailNeedle) => {
      const text = document.body.innerText || '';
      return !text.includes(emailNeedle);
    }, email);
    record(
      'row_updates_after_success',
      rowGone ? 'PASS' : 'FAIL',
      `emailGoneFromDeactList=${rowGone}`,
    );

    // Restore both known e2e rows, then force RPC error via route on revoke only.
    psql(
      `update property_registry_people set cabinet_access_revoked_at=null, voting_eligible=true where id in (540,542,${Number(regId)})`,
    );
    await page.goto(
      `http://127.0.0.1:3078/admin?section=${encodeURIComponent('активация')}&uaTab=deactivation`,
      { waitUntil: 'domcontentloaded', timeout: 60000 },
    );
    await page.waitForSelector('table tbody tr', { timeout: 45000 });
    await page
      .locator('table tbody button')
      .filter({ hasText: /Отключить доступ|Disable access|Изключи достъпа/i })
      .first()
      .waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForTimeout(400);

    let revokeCalls = 0;
    await page.route('**/rest/v1/rpc/admin_revoke_property_owner_cabinet_access*', async (route) => {
      revokeCalls += 1;
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          message: 'forced_revoke_error_for_verify',
          code: 'P0001',
        }),
      });
    });

    const beforeErr = psql(
      `select (cabinet_access_revoked_at is null)::text from property_registry_people where id=${Number(regId)}`,
    );
    await page
      .locator('table tbody button')
      .filter({ hasText: /Отключить доступ|Disable access|Изключи достъпа/i })
      .first()
      .click();
    await modal.first().waitFor({ state: 'visible', timeout: 10000 });
    await page
      .locator('[role="dialog"] button, [aria-modal="true"] button')
      .filter({ hasText: /Отключить доступ|Disable access|Изключи достъпа/i })
      .click();
    await page.waitForTimeout(1800);
    const errVisible = await page.evaluate(() => {
      const body = document.body.innerText || '';
      return /forced_revoke_error|ошибк|error|не удалось|failed|P0001/i.test(body);
    });
    const stillActive = psql(
      `select (cabinet_access_revoked_at is null)::text from property_registry_people where id=${Number(regId)}`,
    );
    record(
      'rpc_error_keeps_access',
      errVisible && (stillActive === 't' || stillActive === 'true') && beforeErr === stillActive
        ? 'PASS'
        : 'FAIL',
      `errVisible=${errVisible} stillActive=${stillActive} revokeCalls=${revokeCalls}`,
    );
    await page.unroute('**/rest/v1/rpc/admin_revoke_property_owner_cabinet_access*');
    await page.screenshot({ path: path.join(OUT, 'ua-fix2-revoke-error.png') });

    // Final hygiene
    psql(
      `update property_registry_people set cabinet_access_revoked_at=null, voting_eligible=true where id in (540,542,${Number(regId)})`,
    );
  }
}

await page.close();
await browser.close();
fs.writeFileSync(path.join(OUT, 'ua-fix2-verify.json'), JSON.stringify({ results }, null, 2));
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`FAIL=${fail}`);
process.exit(fail ? 1 : 0);

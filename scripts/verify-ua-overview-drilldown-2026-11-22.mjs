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

const n = Number(
  psql(`select count(distinct property_id) from public.user_activation_link_base() where access_active`),
);
const m = Number(psql(`select count(*) from properties`));
const pct = m > 0 ? Math.round((n * 10000) / m) / 100 : 0;
const activeLinks = Number(
  psql(`select count(*) from public.user_activation_link_base() where access_active`),
);
const activeReg = Number(
  psql(
    `select count(*) from public.user_activation_link_base() where access_active and is_registered`,
  ),
);
record(
  'formula_basis',
  'PASS',
  JSON.stringify({
    N: n,
    M: m,
    pct,
    activeLinks,
    activeRegisteredLinks: activeReg,
    whyWasZeroPct: 'old SQL required access_active AND is_registered; active links have is_registered=false',
  }),
);

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await login(page);
await page.goto(
  `http://127.0.0.1:3078/admin?section=${encodeURIComponent('активация')}&uaTab=overview`,
  { waitUntil: 'domcontentloaded', timeout: 60000 },
);
await page.waitForFunction(
  () => /из\s+\d+\s+апартамент|of\s+\d+\s+apartment|от\s+\d+\s+апартамент/i.test(document.body.innerText || ''),
  null,
  { timeout: 45000 },
);
await page.waitForTimeout(400);

const kpiText = await page.evaluate(() => document.body.innerText || '');
const pctShown = kpiText.match(/(\d+[.,]\d+|\d+)\s*%/);
const nOfM = kpiText.match(/(\d+)\s+из\s+(\d+)\s+апартамент/i);
record(
  'activation_kpi_display',
  nOfM && Number(nOfM[1]) === n && Number(nOfM[2]) === m ? 'PASS' : 'FAIL',
  JSON.stringify({ pctShown: pctShown?.[0], nOfM: nOfM?.slice(0, 3), expectedN: n, expectedM: m }),
);
await page.screenshot({ path: path.join(OUT, 'ua-overview-activation-kpi.png') });

async function goOverview() {
  const back = page.getByRole('button', { name: /К обзору|Back to overview|Към обзора/i });
  if (await back.count()) {
    await back.click();
    await page.waitForTimeout(400);
  }
  await page.waitForFunction(
    () => /из\s+\d+\s+апартамент|of\s+\d+\s+apartment/i.test(document.body.innerText || ''),
    null,
    { timeout: 15000 },
  ).catch(() => null);
}

const cards = [
  ['owners', 'Собственников'],
  ['registered', 'Зарегистрированы'],
  ['active_30', 'Активны за 30 дней'],
  ['activation', 'Активация'],
  ['links_total', 'Всего связей'],
  ['links_not_invited', 'Без приглашения'],
  ['links_invite_sent', 'Приглашение отправлено'],
  ['links_access_active', 'Доступ активен'],
];

for (const [id, aria] of cards) {
  await goOverview();
  // Metric cards use aria-label = label text; avoid section tabs with similar names.
  const card = page.locator(`button[aria-label="${aria}"]`).first();
  await card.waitFor({ state: 'visible', timeout: 10000 });
  await card.click();
  await page.waitForTimeout(600);
  const stillUa = decodeURIComponent(page.url()).includes('активация');
  const body = await page.evaluate(() => document.body.innerText || '');
  const hasBack = /К обзору|Back to overview|Към обзора/i.test(body);
  const records = body.match(/Записей:\s*(\d+)|Records:\s*(\d+)|Записи:\s*(\d+)/i);
  const count = records ? Number(records[1] || records[2] || records[3]) : null;
  const emptyOk = /Нет записей|No records|Няма записи/i.test(body);
  record(
    `drill_${id}`,
    stillUa && hasBack && (count != null || emptyOk) ? 'PASS' : 'FAIL',
    JSON.stringify({ stillUa, hasBack, count, emptyOk }),
  );
  if (id === 'activation') {
    record(
      'activation_list_is_N',
      count === n ? 'PASS' : 'FAIL',
      `listRows=${count} N=${n}`,
    );
    await page.screenshot({ path: path.join(OUT, 'ua-overview-activation-drill.png') });
    // Open book overlay from first apt row if any
    if (n > 0) {
      await page.locator('table tbody tr').first().click();
      await page.waitForTimeout(1000);
      const modal = page.locator('[role="dialog"], [aria-modal="true"]').first();
      const open = await modal.isVisible().catch(() => false);
      const url = decodeURIComponent(page.url());
      record(
        'activation_row_book_overlay',
        open && url.includes('активация') && !url.includes('книга') ? 'PASS' : 'FAIL',
        `open=${open} url=${url.slice(0, 120)}`,
      );
      await page.screenshot({ path: path.join(OUT, 'ua-overview-activation-book.png') });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      const stillDrill = /К обзору|Back to overview|Към обзора/i.test(
        await page.evaluate(() => document.body.innerText || ''),
      );
      record('after_book_still_drill', stillDrill ? 'PASS' : 'FAIL', 'kept activation drilldown');
    }
  }
  if (id === 'registered' || id === 'active_30') {
    record(
      `${id}_zero_or_list`,
      count === 0 || count > 0 ? 'PASS' : 'FAIL',
      `count=${count}`,
    );
  }
}

await browser.close();
fs.writeFileSync(
  path.join(OUT, 'ua-overview-drilldown-verify.json'),
  JSON.stringify({ results, N: n, M: m, pct }, null, 2),
);
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`FAIL=${fail}`);
process.exit(fail ? 1 : 0);

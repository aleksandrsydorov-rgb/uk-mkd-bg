/**
 * Apartment card Requests tab badge must ignore completed/rejected.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

function loadEnv(p) {
  if (!fs.existsSync(p)) return {};
  const o = {};
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    o[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return o;
}
const env = { ...loadEnv('.env.firstrun3078'), ...loadEnv('.env.local') };
const sb = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

async function waitReady(page) {
  await page
    .waitForFunction(
      () => !/Rendering\.\.\.|Compiling|Загрузка админ-панели/i.test(document.body?.innerText || ''),
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url()) && (await page.locator('input[type="email"]').count()) === 0) {
    await waitReady(page);
    return;
  }
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
  await waitReady(page);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function openCard(page, propertyId) {
  await page.goto(
    `${BASE}/admin?section=${encodeURIComponent('квартиры')}&property=${propertyId}&cardTab=${encodeURIComponent('заявки')}`,
    { waitUntil: 'domcontentloaded' },
  );
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 60000 });
  await waitReady(page);
  await page.waitForTimeout(700);
}

async function tabLabel(page) {
  const tab = shell(page).getByRole('tab', { name: /Заявки|Requests|Заявки/i }).first();
  return ((await tab.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
}

async function main() {
  const { data: props } = await sb
    .from('properties')
    .select('id, apartment_number')
    .eq('apartment_number', 1)
    .limit(5);
  const apt1 = (props || []).find((p) => Number(p.apartment_number) === 1) || (props || [])[0];
  if (!apt1) throw new Error('apt1 missing');

  const { data: reqs } = await sb
    .from('requests')
    .select('id, status, subject, property_id')
    .eq('property_id', apt1.id);
  const all = reqs || [];
  if (all.length === 0) throw new Error('apt1 has no requests to probe');
  const sample = all[0];
  const priorStatus = sample.status;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);

  // Force completed — badge must disappear while row remains.
  await sb.from('requests').update({ status: 'выполнена' }).eq('id', sample.id);
  await openCard(page, apt1.id);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 60000 });
  await waitReady(page);
  await page.waitForTimeout(800);

  let label = await tabLabel(page);
  const rowText = (
    (await shell(page).locator('button').filter({ hasText: /Течет|кран/i }).first().innerText().catch(() => '')) ||
    ''
  ).replace(/\s+/g, ' ');

  const checks = {
    completedRowVisible: /выполнена/i.test(rowText),
    noBadgeWhenCompleted: !/\d/.test(label.replace(/Заявки|Requests|Заявки/gi, '')),
    tabLabelCompleted: label,
  };

  await page.screenshot({
    path: path.join(OUT, 'apts-requests-badge-completed-1440.png'),
    fullPage: false,
  });

  // Open request still lights the badge.
  await sb.from('requests').update({ status: 'новая' }).eq('id', sample.id);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 60000 });
  await waitReady(page);
  await page.waitForTimeout(800);
  label = await tabLabel(page);
  checks.openStillBadges = /\b1\b/.test(label);
  checks.tabLabelOpen = label;

  await page.screenshot({
    path: path.join(OUT, 'apts-requests-badge-open-1440.png'),
    fullPage: false,
  });

  // Restore prior status (verify used temporary toggles).
  await sb.from('requests').update({ status: priorStatus }).eq('id', sample.id);

  const ok =
    checks.completedRowVisible && checks.noBadgeWhenCompleted && checks.openStillBadges;

  const result = {
    ok,
    sha,
    base: BASE,
    checks,
    failed: Object.entries(checks)
      .filter(([k, v]) => typeof v === 'boolean' && v === false)
      .map(([k]) => k),
    screenshots: {
      completed: 'opt/cursor-artifacts/apts-requests-badge-completed-1440.png',
      open: 'opt/cursor-artifacts/apts-requests-badge-open-1440.png',
    },
  };
  fs.writeFileSync(path.join(OUT, 'apts-requests-badge-verify.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

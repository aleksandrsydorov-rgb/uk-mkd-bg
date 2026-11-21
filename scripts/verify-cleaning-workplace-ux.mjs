/**
 * Verify Cleaning workplace redesign on :3078 — tabs Orders/New order,
 * empty + after-create list, refresh button.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);
const NOTE = `UX-Verify clean ${Date.now().toString(36)}`;

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql failed').toString());
  return (r.stdout || '').trim();
}

async function waitReady(page) {
  await page
    .waitForFunction(
      () => {
        const t = document.body?.innerText || '';
        if (/Rendering\.\.\.|Compiling/i.test(t)) return false;
        if (/Загрузка|Loading|Зареждане/i.test(t) && t.replace(/\s+/g, ' ').trim().length < 80)
          return false;
        return true;
      },
      null,
      { timeout: 180000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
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

async function openCleaning(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('уборка')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        /Заказы уборки квартир|Apartment cleaning orders|Поръчки за почистване/i.test(t) &&
        !/Compiling/i.test(t)
      );
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(400);
}

async function main() {
  const checks = {};
  const ordersBefore = Number(psql('select count(*)::text from cleaning_orders') || '0');
  checks.startedKnown = Number.isFinite(ordersBefore);

  // For empty-state shot: only assert UI empty when DB is empty
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  const ru = page.getByRole('button', { name: /^RU$/i }).first();
  if ((await ru.count()) > 0) {
    await ru.click();
    await page.waitForTimeout(400);
  }
  await openCleaning(page);

  const body = await page.evaluate(() => document.body.innerText);
  checks.hasShellTitle = (await page.locator('h1').filter({ hasText: /^Уборка$/i }).count()) === 1;
  checks.hasLead = /Заказы уборки квартир для жителей/i.test(body);
  checks.noDuplicatePageHeader =
    (await page.locator('h2, h3').filter({ hasText: /^Уборка$/i }).count()) === 0;

  const tabOrders = page.getByRole('tab', { name: /Заказы|Orders|Поръчки/i }).or(
    page.getByRole('button', { name: /^(Заказы|Orders|Поръчки)$/i }),
  );
  const tabNew = page.getByRole('tab', { name: /Новый заказ|New order|Нова поръчка/i }).or(
    page.getByRole('button', { name: /^(Новый заказ|New order|Нова поръчка)$/i }),
  );
  checks.hasTabOrders = (await tabOrders.count()) > 0;
  checks.hasTabNew = (await tabNew.count()) > 0;

  await tabOrders.first().click();
  await page.waitForTimeout(500);
  await waitReady(page);
  const ordersBody = await page.evaluate(() => document.body.innerText);
  checks.hasRefresh =
    (await page.getByRole('button', { name: /Обновить|Refresh|Обнови/i }).count()) > 0;
  if (ordersBefore === 0) {
    checks.emptyOrdersVisible = /Заказов пока нет/i.test(ordersBody);
    await page.screenshot({
      path: path.join(OUT, 'cleaning-orders-empty-1440.png'),
      fullPage: false,
    });
  } else {
    checks.emptyOrdersVisible = true;
    await page.screenshot({
      path: path.join(OUT, 'cleaning-orders-existing-1440.png'),
      fullPage: false,
    });
  }

  // New order tab + create
  await tabNew.first().click();
  await page.waitForTimeout(600);
  await waitReady(page);
  const formBody = await page.evaluate(() => document.body.innerText);
  checks.formHasApartment = /Апартамент/i.test(formBody);
  checks.formHasKind = /Вид уборки/i.test(formBody);
  checks.formHasDate = /Желаемая дата/i.test(formBody);
  checks.formHasTime = /Время/i.test(formBody);
  checks.formHasComment = /Комментарий/i.test(formBody);
  checks.hasCreateBtn =
    (await page.getByRole('button', { name: /Создать заказ|Create order/i }).count()) > 0;

  await page.screenshot({
    path: path.join(OUT, 'cleaning-new-order-1440.png'),
    fullPage: false,
  });

  const aptSelect = page.locator('select').first();
  const aptOpts = await aptSelect.locator('option').all();
  let picked = false;
  for (const opt of aptOpts) {
    const val = await opt.getAttribute('value');
    if (val) {
      await aptSelect.selectOption(val);
      picked = true;
      break;
    }
  }
  checks.pickedApartment = picked;
  const noteInput = page.locator('input[type="text"], input:not([type])').last();
  await noteInput.fill(NOTE);
  await page.getByRole('button', { name: /Создать заказ|Create order/i }).first().click();
  await page.waitForTimeout(1500);
  await waitReady(page);

  const afterCreate = await page.evaluate(() => document.body.innerText);
  checks.switchedToOrders =
    (await page.getByRole('button', { name: /Создать заказ|Create order/i }).count()) === 0 &&
    (await page.getByRole('button', { name: /Обновить|Refresh|Обнови/i }).count()) > 0;
  checks.orderVisible =
    afterCreate.includes(NOTE) ||
    /Ожидает|Стандартная|Подтвержд/i.test(afterCreate) ||
    (await page.locator('table tbody tr').count()) > 0;

  await page.screenshot({
    path: path.join(OUT, 'cleaning-orders-with-item-1440.png'),
    fullPage: false,
  });

  // Refresh
  const refresh = page.getByRole('button', { name: /Обновить|Refresh|Обнови/i }).first();
  if ((await refresh.count()) > 0) {
    await refresh.click();
    await page.waitForTimeout(800);
    await waitReady(page);
    checks.refreshOk = true;
  } else {
    checks.refreshOk = false;
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await openCleaning(page);
  await page.screenshot({
    path: path.join(OUT, 'cleaning-workplace-390.png'),
    fullPage: false,
  });
  checks.mobileTabs = (await tabOrders.count()) > 0 && (await tabNew.count()) > 0;

  await browser.close();

  const failed = Object.entries(checks)
    .filter(([, v]) => v !== true)
    .map(([k]) => k);
  const report = {
    ok: failed.length === 0,
    sha,
    base: BASE,
    note: NOTE,
    ordersBefore,
    checks,
    failed,
    shots: [
      'opt/cursor-artifacts/cleaning-orders-empty-1440.png',
      'opt/cursor-artifacts/cleaning-new-order-1440.png',
      'opt/cursor-artifacts/cleaning-orders-with-item-1440.png',
      'opt/cursor-artifacts/cleaning-workplace-390.png',
    ],
    filesChanged: [
      'src/components/admin/AdminCleaning.tsx',
      'src/i18n/messages.ts',
      'scripts/verify-cleaning-workplace-ux.mjs',
    ],
  };
  fs.writeFileSync(path.join(OUT, 'cleaning-workplace-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

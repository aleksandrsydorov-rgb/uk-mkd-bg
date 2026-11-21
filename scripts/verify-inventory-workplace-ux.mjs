/**
 * Verify Эксплуатация → Инвентарь workplace redesign on :3078.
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
const MARK = 'verify-inventory-workplace-ux';

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql failed').toString());
  return (r.stdout || '').trim();
}

function psqlId(sql) {
  const m = String(psql(sql)).match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+/,
  );
  return m ? m[0] : '';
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

async function openInventory(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('инвентарь')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Учёт имущества|Track equipment|отчет на имуществото/i.test(t) ||
          /Обзор|Overview/i.test(t)) &&
        !/Compiling/i.test(t)
      );
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(500);
}

async function main() {
  const checks = {};
  // Ensure clean start for empty overview (remove leftover seeds)
  psql(`delete from inventory_assets where name = '${MARK}' or inventory_number like 'UX-INV-%';`);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let seededAsset = null;
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openInventory(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Инвентарь$/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2').filter({ hasText: /^Инвентарь$/i }).count()) === 0;
    checks.hasLead = /Учёт имущества, расходных материалов/i.test(body);
    checks.hasRefresh = (await page.getByRole('button', { name: /^Обновить$/i }).count()) > 0;

    const tabNames = [
      'Обзор',
      'Оборудование и имущество',
      'Расходные материалы',
      'Категории',
      'Места хранения',
      'Инвентаризации',
    ];
    for (const name of tabNames) {
      checks[`tab_${name}`] = (await page.getByRole('tab', { name: new RegExp(`^${name}`) }).count()) > 0;
    }

    // Empty overview
    await page.getByRole('tab', { name: /^Обзор/ }).first().click();
    await page.waitForTimeout(400);
    const emptyBody = await page.evaluate(() => document.body.innerText);
    checks.emptyOverviewMessage = /Данных для обзора пока нет/i.test(emptyBody);
    checks.noTripleEmptyCards =
      (emptyBody.match(/Нет данных/g) || []).length === 0 ||
      !/Кому принадлежит имущество[\s\S]{0,80}Нет данных[\s\S]{0,120}По состоянию[\s\S]{0,80}Нет данных/i.test(
        emptyBody,
      );
    checks.metricsVisible =
      /Имущество на учёте/i.test(emptyBody) &&
      /Наименований расходников/i.test(emptyBody) &&
      /Низкий остаток/i.test(emptyBody) &&
      /Текущие инвентаризации/i.test(emptyBody) &&
      /На проверке:\s*0/i.test(emptyBody);
    await page.screenshot({
      path: path.join(OUT, 'inventory-overview-empty-1440.png'),
      fullPage: false,
    });

    // Seed one asset for filled overview
    const catId = psql(`select id::text from inventory_categories order by sort_order nulls last, id limit 1`);
    const adminUser = psql(`select id::text from auth.users where email='admin@e2e.local' limit 1`);
    if (catId && adminUser) {
      seededAsset = psqlId(`
        insert into inventory_assets (
          inventory_number, name, category_id, ownership_kind, condition, operational_status, created_by_email
        ) values (
          'UX-INV-${Date.now().toString(36)}',
          '${MARK}',
          '${catId}'::uuid,
          'MANAGEMENT_COMPANY',
          'good',
          'active',
          'admin@e2e.local'
        )
        returning id::text;
      `);
      checks.seededAsset = Boolean(seededAsset);
    } else {
      // Try without created_by / with different ownership values
      checks.seededAsset = false;
    }

    if (seededAsset) {
      await page.getByRole('button', { name: /^Обновить$/i }).first().click();
      await page.waitForTimeout(1200);
      await waitReady(page);
      const filled = await page.evaluate(() => document.body.innerText);
      checks.filledHidesEmpty = !/Данных для обзора пока нет/i.test(filled);
      checks.filledShowsOwnership = /Кому принадлежит имущество/i.test(filled);
      checks.filledShowsCondition = /По состоянию/i.test(filled);
      checks.filledShowsCategory = /По категориям оборудования/i.test(filled);
      checks.metricActiveAtLeast1 = /Имущество на учёте[\s\S]{0,40}[1-9]/i.test(filled);
      await page.screenshot({
        path: path.join(OUT, 'inventory-overview-filled-1440.png'),
        fullPage: false,
      });
    }

    // Switch other tabs
    for (const name of tabNames.slice(1)) {
      await page.getByRole('tab', { name: new RegExp(`^${name}`) }).first().click();
      await page.waitForTimeout(350);
      await waitReady(page);
      checks[`opened_${name}`] = true;
    }
    await page.screenshot({
      path: path.join(OUT, 'inventory-sessions-tab-1440.png'),
      fullPage: false,
    });

    // Back to overview
    await page.getByRole('tab', { name: /^Обзор/ }).first().click();
    await page.waitForTimeout(300);

    await page.setViewportSize({ width: 390, height: 844 });
    await openInventory(page);
    await page.screenshot({
      path: path.join(OUT, 'inventory-overview-empty-390.png'),
      fullPage: false,
    });
    checks.mobileOk = /Инвентарь|Учёт имущества/i.test(
      await page.evaluate(() => document.body.innerText),
    );
  } finally {
    await browser.close();
    if (seededAsset) {
      psql(`delete from inventory_assets where id = '${seededAsset}'::uuid;`);
    }
    psql(`delete from inventory_assets where name = '${MARK}' or inventory_number like 'UX-INV-%';`);
  }

  const report = {
    sha,
    checks,
    pass: Object.values(checks).every((v) => v === true),
    artifacts: [
      'opt/cursor-artifacts/inventory-overview-empty-1440.png',
      'opt/cursor-artifacts/inventory-overview-filled-1440.png',
      'opt/cursor-artifacts/inventory-sessions-tab-1440.png',
      'opt/cursor-artifacts/inventory-overview-empty-390.png',
    ],
  };
  fs.writeFileSync(path.join(OUT, 'inventory-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

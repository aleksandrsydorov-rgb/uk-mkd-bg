/**
 * Verify Эксплуатация → Рабочие задачи workplace redesign on :3078 —
 * single white panel, lead + new button, status tabs, table, empty states.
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

async function openWorkOrders(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('рабочие_задачи')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        /Внутренние задачи для уборщика|Internal tasks for cleaners|Вътрешни задачи/i.test(t) &&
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
  const counts = {
    total: Number(psql('select count(*)::text from work_orders') || '0'),
    open: Number(psql(`select count(*)::text from work_orders where status='open'`) || '0'),
    inProgress: Number(
      psql(`select count(*)::text from work_orders where status='in_progress'`) || '0',
    ),
    completed: Number(
      psql(`select count(*)::text from work_orders where status='completed'`) || '0',
    ),
    cancelled: Number(
      psql(`select count(*)::text from work_orders where status='cancelled'`) || '0',
    ),
    verifyLeft: Number(
      psql(`select count(*)::text from work_orders where instructions='verify'`) || '0',
    ),
  };
  checks.dbReadable = Number.isFinite(counts.total);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openWorkOrders(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Рабочие задачи$/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2, h3').filter({ hasText: /^Рабочие задачи$/i }).count()) === 0;
    checks.hasLead = /Внутренние задачи для уборщика и инженера/i.test(body);
    checks.hasNewButton =
      (await page.getByRole('button', { name: /\+\s*Новая задача/i }).count()) > 0;

    const tabAll = page.getByRole('tab', { name: /^Все$/i });
    const tabActive = page.getByRole('tab', { name: /^Активные$/i });
    const tabCompleted = page.getByRole('tab', { name: /^Завершённые$/i });
    const tabCancelled = page.getByRole('tab', { name: /^Отменённые$/i });
    checks.hasTabAll = (await tabAll.count()) > 0;
    checks.hasTabActive = (await tabActive.count()) > 0;
    checks.hasTabCompleted = (await tabCompleted.count()) > 0;
    checks.hasTabCancelled = (await tabCancelled.count()) > 0;

    // Completed tab
    await tabCompleted.first().click();
    await page.waitForTimeout(400);
    const completedBody = await page.evaluate(() => document.body.innerText);
    const completedRows = await page.locator('main table tbody tr').count();
    if (counts.completed === 0) {
      checks.completedEmptyOk = /Нет задач в этом статусе|Рабочих задач пока нет/i.test(
        completedBody,
      );
    } else {
      checks.completedRowsMatch = completedRows === counts.completed;
      checks.instructionsPrefix =
        /Инструкции:/i.test(completedBody) ||
        !(await page.evaluate(() =>
          [...document.querySelectorAll('main table tbody tr')].some((tr) =>
            /verify/i.test(tr.innerText),
          ),
        ));
    }
    await page.screenshot({
      path: path.join(OUT, 'work-orders-completed-1440.png'),
      fullPage: false,
    });

    // Active tab (open + in_progress)
    await tabActive.first().click();
    await page.waitForTimeout(400);
    const activeBody = await page.evaluate(() => document.body.innerText);
    const activeRows = await page.locator('main table tbody tr').count();
    const activeExpected = counts.open + counts.inProgress;
    if (activeExpected === 0) {
      checks.activeEmptyOk = /Нет задач в этом статусе/i.test(activeBody);
    } else {
      checks.activeRowsMatch = activeRows === activeExpected;
    }
    await page.screenshot({
      path: path.join(OUT, 'work-orders-active-1440.png'),
      fullPage: false,
    });

    // Cancelled
    await tabCancelled.first().click();
    await page.waitForTimeout(400);
    const cancelledRows = await page.locator('main table tbody tr').count();
    if (counts.cancelled === 0) {
      checks.cancelledEmptyOk = /Нет задач в этом статусе/i.test(
        await page.evaluate(() => document.body.innerText),
      );
    } else {
      checks.cancelledRowsMatch = cancelledRows === counts.cancelled;
    }
    await page.screenshot({
      path: path.join(OUT, 'work-orders-cancelled-1440.png'),
      fullPage: false,
    });

    // All
    await tabAll.first().click();
    await page.waitForTimeout(400);
    const allRows = await page.locator('main table tbody tr').count();
    if (counts.total === 0) {
      checks.allEmptyOk = /Рабочих задач пока нет/i.test(
        await page.evaluate(() => document.body.innerText),
      );
    } else {
      checks.allRowsMatch = allRows === counts.total;
    }
    await page.screenshot({
      path: path.join(OUT, 'work-orders-all-1440.png'),
      fullPage: false,
    });

    // New task form still opens
    await page.getByRole('button', { name: /\+\s*Новая задача/i }).first().click();
    await page.waitForTimeout(300);
    checks.createFormOpen =
      (await page.locator('form').filter({ hasText: /Название|Title|Заглавие/i }).count()) > 0;
    await page.getByRole('button', { name: /Отмена|Cancel|Отказ/i }).first().click().catch(() => {});

    await page.setViewportSize({ width: 390, height: 844 });
    await openWorkOrders(page);
    await page.screenshot({
      path: path.join(OUT, 'work-orders-all-390.png'),
      fullPage: false,
    });
    checks.mobileOk = /Рабочие задачи|Внутренние задачи/i.test(
      await page.evaluate(() => document.body.innerText),
    );
  } finally {
    await browser.close();
  }

  const report = {
    sha,
    counts,
    checks,
    pass: Object.values(checks).every((v) => v === true),
    artifacts: [
      'opt/cursor-artifacts/work-orders-all-1440.png',
      'opt/cursor-artifacts/work-orders-active-1440.png',
      'opt/cursor-artifacts/work-orders-completed-1440.png',
      'opt/cursor-artifacts/work-orders-cancelled-1440.png',
      'opt/cursor-artifacts/work-orders-all-390.png',
    ],
  };
  fs.writeFileSync(path.join(OUT, 'work-orders-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

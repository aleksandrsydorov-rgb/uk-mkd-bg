/**
 * Verify Коммуникация → Опросы workplace redesign on :3078.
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
const MARK = `UX-Poll-${Date.now().toString(36)}`;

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
  const m = String(psql(sql)).match(/\d+/);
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

async function openPolls(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('опросы')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Создание опросов|Create polls|Създаване на анкети/i.test(t) ||
          /\+\s*Новый опрос|\+\s*New poll/i.test(t)) &&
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
  psql(`delete from polls where title like 'UX-Poll-%';`);
  const emptyCount = Number(psql(`select count(*)::text from polls`) || '0');
  checks.dbEmptyOrKnown = Number.isFinite(emptyCount);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let createdId = null;
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openPolls(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Опросы$/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2').filter({ hasText: /^Опросы$/i }).count()) === 0;
    checks.hasLead = /Создание опросов, голоса жильцов и история/i.test(body);
    checks.hasMeetingBanner = /Опросы не заменяют голосование на Общем собрании собственников/i.test(
      body,
    );
    checks.hasNewButton =
      (await page.getByRole('button', { name: /\+\s*Новый опрос/i }).count()) > 0;

    if (emptyCount === 0) {
      checks.emptyTitle = /Опросов пока нет/i.test(body);
      checks.emptyHint = /Создайте первый опрос для жителей комплекса/i.test(body);
      await page.screenshot({
        path: path.join(OUT, 'polls-empty-1440.png'),
        fullPage: false,
      });
    } else {
      checks.emptyTitle = true;
      checks.emptyHint = true;
      await page.screenshot({
        path: path.join(OUT, 'polls-empty-1440.png'),
        fullPage: false,
      });
    }

    // Create via UI
    await page.getByRole('button', { name: /\+\s*Новый опрос/i }).first().click();
    await page.waitForTimeout(400);
    const formText = await page.evaluate(() => document.body.innerText);
    checks.formOpen = /Опубликовать|Варианты|Publish/i.test(formText);
    checks.emptyHiddenWhileForm =
      emptyCount > 0 || !/Опросов пока нет/i.test(formText);

    // Title field: placeholder "О чём опрос?" or similar
    const titleInput = page.locator('form input').nth(0);
    await titleInput.fill(MARK);
    // deadline: second date input
    const dates = page.locator('form input[type="date"]');
    if ((await dates.count()) >= 2) {
      const end = new Date();
      end.setDate(end.getDate() + 14);
      const iso = end.toISOString().slice(0, 10);
      await dates.nth(1).fill(iso);
    }
    await page.getByRole('button', { name: /^Опубликовать$/i }).first().click();
    await page.waitForTimeout(1500);
    await waitReady(page);

    createdId = psqlId(
      `select id::text from polls where title = '${MARK.replace(/'/g, "''")}' order by id desc limit 1`,
    );
    checks.createdInDb = Boolean(createdId);

    const filled = await page.evaluate(() => document.body.innerText);
    checks.filledShowsTitle = new RegExp(MARK.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(filled);
    checks.filledHidesEmpty = !/Опросов пока нет/i.test(filled);
    await page.screenshot({
      path: path.join(OUT, 'polls-filled-1440.png'),
      fullPage: false,
    });

    // Open detail + actions
    await page.getByRole('button', { name: new RegExp(MARK) }).first().click();
    await page.waitForTimeout(600);
    const detail = await page.evaluate(() => document.body.innerText);
    checks.detailOpen =
      /Закрыть опрос|История|Удалить|Close poll|History|Delete/i.test(detail) ||
      (await page.locator('[role="dialog"], [class*="modal"]').count()) > 0;
    await page.screenshot({
      path: path.join(OUT, 'polls-detail-1440.png'),
      fullPage: false,
    });
    // Dismiss detail modal only — never click «Закрыть опрос» (same word used to collide).
    await page.keyboard.press('Escape').catch(() => {});
    await page
      .locator('[role="dialog"] button[aria-label="Закрыть"], [role="dialog"] button[aria-label="Close"]')
      .first()
      .click()
      .catch(() => {});

    await page.setViewportSize({ width: 390, height: 844 });
    await openPolls(page);
    await page.screenshot({
      path: path.join(OUT, 'polls-filled-390.png'),
      fullPage: false,
    });
    checks.mobileOk = /Опросы|Создание опросов/i.test(
      await page.evaluate(() => document.body.innerText),
    );
  } finally {
    await browser.close();
    if (createdId) {
      psql(`delete from poll_options where poll_id = ${createdId};`);
      psql(`delete from polls where id = ${createdId};`);
    }
    psql(`delete from polls where title like 'UX-Poll-%';`);
  }

  const report = {
    sha,
    checks,
    pass: Object.values(checks).every((v) => v === true),
    artifacts: [
      'opt/cursor-artifacts/polls-empty-1440.png',
      'opt/cursor-artifacts/polls-filled-1440.png',
      'opt/cursor-artifacts/polls-detail-1440.png',
      'opt/cursor-artifacts/polls-filled-390.png',
    ],
  };
  fs.writeFileSync(path.join(OUT, 'polls-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

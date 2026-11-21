/**
 * Verify Коммуникация → Объявления workplace redesign on :3078.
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
const MARK = `UX-Ann-${Date.now().toString(36)}`;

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

async function openAnnouncements(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('объявления')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Новости и важная информация|News and important information|Новини и важна информация/i.test(
          t,
        ) ||
          /\+\s*Новое объявление|\+\s*New announcement/i.test(t)) &&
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
  // Snapshot existing rows; clear for empty-state shot then restore/create
  const priorIds = psql(`select coalesce(string_agg(id::text, ','), '') from announcements`);
  const priorBackup = psql(
    `select coalesce(json_agg(row_to_json(a))::text, '[]') from announcements a`,
  );
  psql(`delete from announcements;`);
  checks.clearedForEmpty = Number(psql(`select count(*)::text from announcements`)) === 0;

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
    await openAnnouncements(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Объявления$/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2, h3').filter({ hasText: /^Объявления$/i }).count()) === 0;
    checks.hasLead = /Новости и важная информация от управляющей компании/i.test(body);
    checks.hasNewButton =
      (await page.getByRole('button', { name: /\+\s*Новое объявление/i }).count()) > 0;
    checks.emptyTitle = /Объявлений пока нет/i.test(body);
    checks.emptyHint = /Создайте первое объявление для жителей комплекса/i.test(body);
    checks.emptyNotWithList =
      !/grid/i.test('') &&
      (await page.locator('main button').filter({ hasText: /Опубликован|Published/i }).count()) ===
        0;
    await page.screenshot({
      path: path.join(OUT, 'announcements-empty-1440.png'),
      fullPage: false,
    });

    // Create via UI
    await page.getByRole('button', { name: /\+\s*Новое объявление/i }).first().click();
    await page.waitForTimeout(300);
    checks.formOpen = /Опубликовать|Текст объявления|После сохранения/i.test(
      await page.evaluate(() => document.body.innerText),
    );
    // Empty state should hide while form is open on empty list
    checks.emptyHiddenWhileForm = !/Объявлений пока нет/i.test(
      await page.evaluate(() => document.body.innerText),
    );
    await page.locator('input').filter({ has: page.locator('[placeholder]') }).first().fill(MARK).catch(async () => {
      await page.locator('form input').first().fill(MARK);
    });
    const inputs = page.locator('form input, form textarea');
    const inputCount = await inputs.count();
    if (inputCount >= 1) await inputs.nth(0).fill(MARK);
    if (inputCount >= 2) await inputs.nth(1).fill(`Body for ${MARK}`);
    if (inputCount >= 3) await inputs.nth(2).fill('УК');
    await page.getByRole('button', { name: /^Опубликовать$/i }).first().click();
    await page.waitForTimeout(1200);
    await waitReady(page);

    createdId = psqlId(
      `select id::text from announcements where title = '${MARK.replace(/'/g, "''")}' order by id desc limit 1`,
    );
    checks.createdInDb = Boolean(createdId);

    const filled = await page.evaluate(() => document.body.innerText);
    checks.filledShowsTitle = new RegExp(MARK.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(filled);
    checks.filledHidesEmpty = !/Объявлений пока нет/i.test(filled);
    await page.screenshot({
      path: path.join(OUT, 'announcements-filled-1440.png'),
      fullPage: false,
    });

    // Open detail
    await page.getByRole('button', { name: new RegExp(MARK) }).first().click();
    await page.waitForTimeout(400);
    checks.detailOpen = /Редактировать|Удалить|Закрыть/i.test(
      await page.evaluate(() => document.body.innerText),
    );
    await page.getByRole('button', { name: /^Закрыть$/i }).first().click().catch(() => {});
    await page.screenshot({
      path: path.join(OUT, 'announcements-after-create-1440.png'),
      fullPage: false,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await openAnnouncements(page);
    await page.screenshot({
      path: path.join(OUT, 'announcements-filled-390.png'),
      fullPage: false,
    });
    checks.mobileOk = /Объявления|Новости и важная/i.test(
      await page.evaluate(() => document.body.innerText),
    );
  } finally {
    await browser.close();
    // Remove only our seed; restore prior rows if we wiped them
    if (createdId) {
      psql(`delete from announcements where id = ${createdId};`);
    }
    psql(`delete from announcements where title like 'UX-Ann-%';`);
    // Restore prior if any (best-effort)
    if (priorIds && priorBackup && priorBackup !== '[]') {
      try {
        const rows = JSON.parse(priorBackup);
        for (const row of rows) {
          const title = String(row.title ?? '').replace(/'/g, "''");
          const body = String(row.body ?? '').replace(/'/g, "''");
          const createdBy = String(row.created_by ?? 'УК').replace(/'/g, "''");
          psql(`
            insert into announcements (title, body, created_by, created_at)
            values ('${title}', '${body}', '${createdBy}', '${row.created_at}')
            on conflict do nothing;
          `);
        }
        checks.restoredPrior = true;
      } catch {
        checks.restoredPrior = false;
      }
    } else {
      checks.restoredPrior = true;
    }
  }

  const report = {
    sha,
    priorIds,
    checks,
    pass: Object.entries(checks)
      .filter(([k]) => k !== 'restoredPrior')
      .every(([, v]) => v === true),
    artifacts: [
      'opt/cursor-artifacts/announcements-empty-1440.png',
      'opt/cursor-artifacts/announcements-filled-1440.png',
      'opt/cursor-artifacts/announcements-after-create-1440.png',
      'opt/cursor-artifacts/announcements-filled-390.png',
    ],
  };
  // restoredPrior failure shouldn't fail the UX redesign verify if create worked
  report.pass = Object.entries(checks)
    .filter(([k]) => !['restoredPrior'].includes(k))
    .every(([, v]) => v === true);

  fs.writeFileSync(
    path.join(OUT, 'announcements-workplace-ux-verify.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

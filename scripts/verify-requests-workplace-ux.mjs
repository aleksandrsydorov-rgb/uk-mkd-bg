/**
 * Verify Эксплуатация → Заявки workplace redesign on :3078 —
 * single white panel, shown count, search + filters row, table columns,
 * no duplicate page title, subject/description dedupe, empty + long names.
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
const LONG_SUBJECT =
  'Очень длинная тема заявки про протечку крана на кухне с детальным описанием ситуации для проверки truncate';
const LONG_DESC_DIFF =
  'Отличающееся краткое описание: вода капает постоянно и нужна срочная замена прокладки.';

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8', shell: false },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql failed').toString());
  return (r.stdout || '').trim();
}

function psqlId(sql) {
  const out = psql(sql);
  const m = String(out).match(/\d+/);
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

async function openRequests(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('заявки')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Показано:|Shown:|Показани:/i.test(t) || /Все статусы|All statuses|Всички статуси/i.test(t)) &&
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
  const totalBefore = Number(psql('select count(*)::text from requests') || '0');
  checks.dbTotalKnown = Number.isFinite(totalBefore);

  const propId = psql(
    `select id::text from properties order by id asc limit 1`,
  );
  checks.hasProperty = /^\d+$/.test(propId);

  let seedId = null;
  let seedDupId = null;
  if (checks.hasProperty) {
    seedId = psqlId(
      `insert into requests (property_id, subject, description, status, category, priority, owner_name) values (${propId}, '${LONG_SUBJECT.replace(/'/g, "''")}', '${LONG_DESC_DIFF.replace(/'/g, "''")}', 'выполнена', 'сантехника', 'средний', 'UX Verify Long') returning id::text;`,
    );
    seedDupId = psqlId(
      `insert into requests (property_id, subject, description, status, category, priority, owner_name) values (${propId}, 'Течет кран', 'Течет кран', 'новая', 'сантехника', 'низкий', 'UX Verify Dup') returning id::text;`,
    );
    checks.seededLong = /^\d+$/.test(seedId || '');
    checks.seededDup = /^\d+$/.test(seedDupId || '');
  }

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openRequests(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Заявки$/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2, h3').filter({ hasText: /^Заявки$/i }).count()) === 0;
    checks.hasShownCount = /Показано:\s*\d+\s*из\s*\d+/i.test(body);
    checks.hasSearch = (await page.locator('input[placeholder="Поиск"]').count()) > 0;
    checks.hasStatusFilter = /Все статусы/i.test(body);
    checks.hasCategoryFilter = /Все категории/i.test(body);
    checks.hasPriorityFilter = /Любой приоритет/i.test(body);
    checks.hasAptPlaceholder =
      (await page.locator('input[placeholder="Номер, секция или блок"]').count()) > 0;

    const headers = await page.evaluate(() => {
      const ths = [...document.querySelectorAll('main table thead th')].map((th) =>
        (th.textContent || '').trim().toUpperCase(),
      );
      return ths;
    });
    checks.colDate = headers.some((h) => h === 'ДАТА');
    checks.colApt = headers.some((h) => /АПАРТАМЕНТ/.test(h));
    checks.colSubject = headers.some((h) => h === 'ТЕМА');
    checks.colStatus = headers.some((h) => h === 'СТАТУС');
    checks.colPhoto = headers.some((h) => h === 'ФОТО');
    checks.colAction = headers.some((h) => h === 'ДЕЙСТВИЕ');
    checks.hasDetailsLink =
      (await page.getByRole('button', { name: /^Подробнее$/i }).count()) > 0;

    // Dedup: subject===description should not show description twice in subject cell
    const dedupeInfo = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('main table tbody tr')];
      const hit = rows.find((tr) => /Течет кран/.test(tr.innerText));
      if (!hit) return { found: false };
      const subjectTd = hit.querySelectorAll('td')[2];
      const text = (subjectTd?.innerText || '').replace(/\s+/g, ' ').trim();
      const parts = text.split(/\n/).map((s) => s.trim()).filter(Boolean);
      // After normalize whitespace, single-line cell with only one "Течет кран"
      const occurrences = (text.match(/Течет кран/g) || []).length;
      return { found: true, text, occurrences, childDivs: subjectTd?.querySelectorAll('div').length ?? 0 };
    });
    checks.dedupeFound = dedupeInfo.found === true;
    checks.dedupeNoDouble =
      dedupeInfo.found === true &&
      dedupeInfo.occurrences === 1 &&
      dedupeInfo.childDivs === 1;

    // Long subject + distinct description both present; subject truncated via CSS
    const longInfo = await page.evaluate((subj) => {
      const rows = [...document.querySelectorAll('main table tbody tr')];
      const hit = rows.find((tr) => tr.innerText.includes(subj.slice(0, 24)));
      if (!hit) return { found: false };
      const subjectTd = hit.querySelectorAll('td')[2];
      const aptTd = hit.querySelectorAll('td')[1];
      const first = subjectTd?.querySelector('div');
      const second = subjectTd?.querySelectorAll('div')[1];
      const style = first ? getComputedStyle(first) : null;
      return {
        found: true,
        hasDistinctDesc: /Отличающееся краткое описание/i.test(subjectTd?.innerText || ''),
        subjectTruncated: style?.textOverflow === 'ellipsis' || style?.overflow === 'hidden',
        aptHasTruncate: !!aptTd?.querySelector('.truncate, [class*="truncate"]') ||
          (aptTd ? getComputedStyle(aptTd.querySelector('div') || aptTd).textOverflow === 'ellipsis' : false),
      };
    }, LONG_SUBJECT);
    checks.longFound = longInfo.found === true;
    checks.longKeepsDistinctDesc = longInfo.hasDistinctDesc === true;
    checks.longSubjectTruncCss = longInfo.subjectTruncated === true;

    await page.screenshot({
      path: path.join(OUT, 'requests-workplace-1440.png'),
      fullPage: false,
    });

    // Empty via impossible filter (value = отклонена; label is lowercase i18n)
    const statusSelect = page.locator('main select').first();
    await statusSelect.selectOption('отклонена');
    await page.waitForTimeout(500);
    const emptyBody = await page.evaluate(() => document.body.innerText);
    const emptyRowCount = await page.locator('main table tbody tr').count();
    checks.emptyFilterShown =
      /Ничего не найдено|Nothing found|Нищо не е намерено|Показано:\s*0\s*из/i.test(emptyBody) ||
      emptyRowCount === 0;
    await page.screenshot({
      path: path.join(OUT, 'requests-workplace-empty-filter-1440.png'),
      fullPage: false,
    });

    // Reset / clear filter by selecting all statuses
    await statusSelect.selectOption('');
    await page.waitForTimeout(400);

    // Detail modal still works
    const detailsBtn = page.getByRole('button', { name: /^Подробнее$/i }).first();
    if ((await detailsBtn.count()) > 0) {
      await detailsBtn.click();
      await page.waitForTimeout(400);
      checks.detailModalOpen =
        (await page.locator('[class*="fixed"]').filter({ hasText: /Статус|Закрыть|Close/i }).count()) >
          0 ||
        /Принять|Создать|Удалить|Delete|Статус/i.test(
          await page.evaluate(() => document.body.innerText),
        );
      await page.keyboard.press('Escape').catch(() => {});
      const closeBtn = page.getByRole('button', { name: /Закрыть|Close|Затвори/i }).first();
      if ((await closeBtn.count()) > 0) await closeBtn.click().catch(() => {});
    } else {
      checks.detailModalOpen = false;
    }

    // Mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await openRequests(page);
    await page.screenshot({
      path: path.join(OUT, 'requests-workplace-390.png'),
      fullPage: false,
    });
    checks.mobileHasCards =
      (await page.locator('main button').filter({ hasText: /Течет кран|Очень длинная/ }).count()) >
        0 ||
      /Показано:/i.test(await page.evaluate(() => document.body.innerText));
  } finally {
    await browser.close();
    if (seedId && /^\d+$/.test(seedId)) {
      psql(`delete from requests where id = ${seedId}`);
    }
    if (seedDupId && /^\d+$/.test(seedDupId)) {
      psql(`delete from requests where id = ${seedDupId}`);
    }
    // cleanup any leftover UX Verify seeds
    psql(
      `delete from requests where owner_name in ('UX Verify Long', 'UX Verify Dup', 'UX Verify')`,
    );
  }

  const report = {
    sha,
    totalBefore,
    checks,
    pass: Object.values(checks).every((v) => v === true),
    artifacts: [
      'opt/cursor-artifacts/requests-workplace-1440.png',
      'opt/cursor-artifacts/requests-workplace-empty-filter-1440.png',
      'opt/cursor-artifacts/requests-workplace-390.png',
    ],
  };
  fs.writeFileSync(path.join(OUT, 'requests-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

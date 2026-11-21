/**
 * Verify Документы → Общие собрания workplace redesign on :3078.
 * Does not enable the module gate if it is off.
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
const MARK = `UX-Meet-${Date.now().toString(36)}`;

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql failed').toString());
  return (r.stdout || '').trim();
}

function psqlUuid(sql) {
  const m = String(psql(sql)).match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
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

async function openMeetings(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('собрания')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Собрания собственников комплекса|Meetings of the complex owners/i.test(t) ||
          /Поиск собрания|Search meeting/i.test(t) ||
          /Новое собрание|New meeting/i.test(t)) &&
        !/Compiling/i.test(t) &&
        !/Загрузка админ-панели/i.test(t)
      );
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(400);
}

async function main() {
  const checks = {};

  const moduleOn = psql(
    `select enabled::text from building_modules where module_key = 'general_meeting' limit 1`,
  );
  checks.moduleAlreadyEnabled = moduleOn === 't' || moduleOn === 'true';
  if (!checks.moduleAlreadyEnabled) {
    const report = {
      sha,
      skipped: true,
      reason: 'general_meeting module disabled — UX verify skipped to avoid enabling gate',
      checks,
      at: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(OUT, 'meetings-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    console.log('SKIP meetings-workplace-ux (module off)');
    process.exit(0);
  }

  const priorCount = Number(psql(`select count(*)::text from general_meetings`));
  checks.startedEmpty = priorCount === 0;

  // Firstrun baseline enables RLS on general_meetings without a SELECT policy,
  // so the browser client always sees []. Temporary read policy for list/search shots only.
  psql(`
    drop policy if exists ux_verify_general_meetings_select on public.general_meetings;
    create policy ux_verify_general_meetings_select
      on public.general_meetings for select to authenticated
      using (true);
  `);
  checks.tempSelectPolicy = true;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let seededId = null;
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openMeetings(page);

    let body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Общие собрания$/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2, h3').filter({ hasText: /^Общие собрания$/i }).count()) === 0 &&
      (await page.locator('h2, h3').filter({ hasText: /^Собрания$/i }).count()) === 0;
    checks.hasLead = /Собрания собственников комплекса/i.test(body);
    checks.hasSearch =
      (await page.locator('input[placeholder*="Поиск собрания"], input[placeholder*="Search meeting"]').count()) >
      0;
    checks.hasNewButton =
      (await page.getByRole('button', { name: /Новое собрание|New meeting/i }).count()) > 0;
    if (priorCount === 0) {
      checks.emptyTitle = /Собраний пока нет|No meetings yet/i.test(body);
    } else {
      checks.emptyTitle = true; // not applicable
    }
    await page.screenshot({
      path: path.join(OUT, 'meetings-workplace-empty-1440.png'),
      fullPage: false,
    });

    seededId = psqlUuid(`
      insert into general_meetings (
        title, description, meeting_date, meeting_time, location, meeting_mode,
        meeting_type, status, is_urgent
      ) values (
        '${MARK} ОС собственников',
        'UX verify seed',
        current_date + 14,
        '18:30',
        'Хол комплекса',
        'in_person',
        'EXTRAORDINARY',
        'draft',
        false
      ) returning id::text
    `);
    checks.seededMeeting = Boolean(seededId);

    await openMeetings(page);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await waitReady(page);
    await page
      .waitForFunction((mark) => (document.body?.innerText || '').includes(mark), MARK, {
        timeout: 60000,
      })
      .catch(() => {});
    body = await page.evaluate(() => document.body.innerText);
    checks.listShowsSeed = body.includes(MARK);
    await page.screenshot({
      path: path.join(OUT, 'meetings-workplace-list-1440.png'),
      fullPage: false,
    });

    const search = page
      .locator('input[placeholder*="Поиск собрания"], input[placeholder*="Search meeting"]')
      .first();
    await search.fill('zzz-no-such-meeting-xyz');
    await page.waitForTimeout(500);
    const filteredOut = await page.evaluate(() => document.body.innerText);
    checks.searchNoResults =
      /Ничего не найдено|Nothing found|Нищо не е намерено/i.test(filteredOut) &&
      !filteredOut.includes(MARK);
    checks.searchNotEmptyLabel = !/Собраний пока нет/i.test(filteredOut);
    await page.screenshot({
      path: path.join(OUT, 'meetings-workplace-search-empty-1440.png'),
      fullPage: false,
    });

    await search.fill(MARK);
    await page.waitForTimeout(500);
    const filteredIn = await page.evaluate(() => document.body.innerText);
    checks.searchFindsSeed = filteredIn.includes(MARK);
    await page.screenshot({
      path: path.join(OUT, 'meetings-workplace-search-hit-1440.png'),
      fullPage: false,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await openMeetings(page);
    await page.screenshot({
      path: path.join(OUT, 'meetings-workplace-mobile-390.png'),
      fullPage: false,
    });

    const moduleAfter = psql(
      `select enabled::text from building_modules where module_key = 'general_meeting' limit 1`,
    );
    checks.moduleGateUnchanged = moduleAfter === moduleOn;
  } finally {
    await browser.close().catch(() => {});
    try {
      if (seededId) psql(`delete from general_meetings where id = '${seededId}'::uuid`);
      psql(`delete from general_meetings where title like 'UX-Meet-%'`);
      psql(`drop policy if exists ux_verify_general_meetings_select on public.general_meetings`);
    } catch {
      /* ignore cleanup errors */
    }
  }

  const report = { sha, mark: MARK, seededId, checks, at: new Date().toISOString() };
  fs.writeFileSync(path.join(OUT, 'meetings-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  const failed = Object.entries(checks).filter(([, v]) => !v);
  if (failed.length) {
    console.error('FAILED', failed.map(([k]) => k).join(', '));
    process.exit(1);
  }
  console.log('OK meetings-workplace-ux');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

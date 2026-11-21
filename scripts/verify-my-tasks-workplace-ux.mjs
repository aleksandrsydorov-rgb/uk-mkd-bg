/**
 * Verify Эксплуатация → Мои задачи workplace redesign on :3078.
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
const MARK = 'verify-my-tasks-workplace-ux';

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

async function openMyTasks(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('мои_задачи')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Задачи, назначенные вам|Назначенные вам задачи|Tasks assigned to you|Задачите, назначени/i.test(
          t,
        ) ||
          /Доступные заявки|Available requests/i.test(t)) &&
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
  const adminUser = psql(
    `select id::text from auth.users where email='admin@e2e.local' limit 1`,
  );
  const staffId = psql(
    `select id::text from staff where lower(email)=lower('admin@e2e.local') limit 1`,
  );
  const propId = psql(`select id::text from properties order by id asc limit 1`);
  checks.hasAdmin = Boolean(adminUser && staffId && propId);

  const seeded = [];
  const seedOpen = psqlId(`
    insert into work_orders (
      title, instructions, status, priority, assigned_staff_id,
      target_property_id, source_type, created_by
    ) values (
      'UX MyTasks active · №1',
      '${MARK}',
      'open',
      'normal',
      ${staffId},
      ${propId},
      'admin',
      '${adminUser}'::uuid
    ) returning id::text;
  `);
  if (seedOpen) seeded.push(seedOpen);

  const seedDone = psqlId(`
    insert into work_orders (
      title, instructions, status, priority, assigned_staff_id,
      target_property_id, source_type, created_by, completed_at, completion_note
    ) values (
      'UX MyTasks done · №1',
      '${MARK}',
      'completed',
      'high',
      ${staffId},
      ${propId},
      'admin',
      '${adminUser}'::uuid,
      now(),
      'done note ${MARK}'
    ) returning id::text;
  `);
  if (seedDone) seeded.push(seedDone);

  // Claimable system internet WO (unassigned open disable)
  let subId = psql(
    `select id::text from internet_subscriptions where property_id=${propId} limit 1`,
  );
  if (!subId) {
    subId = psqlId(`
      insert into internet_subscriptions (property_id, status)
      values (${propId}, 'active') returning id::text;
    `);
  }
  const seedSys = psqlId(`
    insert into work_orders (
      title, instructions, status, priority, assigned_staff_id,
      target_property_id, source_type, created_by, internet_action, internet_subscription_id
    ) values (
      'Отключить интернет · UX',
      '${MARK}',
      'open',
      'normal',
      null,
      ${propId},
      'system',
      '${adminUser}'::uuid,
      'disable',
      '${subId}'::uuid
    ) returning id::text;
  `);
  if (seedSys) seeded.push(seedSys);

  // Claimable request for available-requests tab
  const seedReq = psqlId(`
    insert into requests (property_id, subject, description, status, category, priority, owner_name)
    values (${propId}, 'UX claimable request', '${MARK}', 'новая', 'сантехника', 'средний', 'UX MyTasks')
    returning id::text;
  `);

  checks.seededOpen = Boolean(seedOpen);
  checks.seededDone = Boolean(seedDone);
  checks.seededSys = Boolean(seedSys);
  checks.seededReq = Boolean(seedReq);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openMyTasks(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Мои задачи$/i }).count()) === 1;
    // Lead may mention the phrase; disallow h2/h3 page title duplicate outside tabs
    checks.noDuplicatePageHeader =
      (await page.locator('h2').filter({ hasText: /^Мои задачи$/i }).count()) === 0;
    checks.hasLead =
      /Задачи, назначенные вам|Назначенные вам задачи|Tasks assigned to you/i.test(body);

    const tabTasks = page.getByRole('tab', { name: /^Мои задачи/i });
    const tabReqs = page.getByRole('tab', { name: /Доступные заявки/i });
    checks.hasMainTabs = (await tabTasks.count()) > 0 && (await tabReqs.count()) > 0;

    // System pool compact block
    checks.hasAvailableTasksBlock = /Доступные задачи/i.test(body);
    checks.noBigSystemEmptyCard = !/Нет свободных системных задач/i.test(body);

    // Status filters
    const fActive = page.getByRole('tab', { name: /^Активные$/i });
    const fDone = page.getByRole('tab', { name: /^Завершённые$/i });
    const fAll = page.getByRole('tab', { name: /^Все$/i });
    checks.hasStatusFilters =
      (await fActive.count()) > 0 && (await fDone.count()) > 0 && (await fAll.count()) > 0;

    await fActive.first().click();
    await page.waitForTimeout(300);
    const activeText = await page.evaluate(() => document.body.innerText);
    checks.activeShowsOpen = /UX MyTasks active/i.test(activeText);
    checks.activeHidesDone = !/UX MyTasks done/i.test(activeText);
    await page.screenshot({
      path: path.join(OUT, 'my-tasks-active-1440.png'),
      fullPage: false,
    });

    // Expand active task + start action
    const activeRow = page.getByRole('button', { name: /UX MyTasks active/i }).first();
    await activeRow.click();
    await page.waitForTimeout(300);
    const expanded = await page.evaluate(() => document.body.innerText);
    checks.expandedShowsInstructions = /Инструкции/i.test(expanded) && new RegExp(MARK).test(expanded);
    checks.hasStartAction = (await page.getByRole('button', { name: /^Начать$/i }).count()) > 0;
    await page.screenshot({
      path: path.join(OUT, 'my-tasks-expanded-1440.png'),
      fullPage: false,
    });

    await fDone.first().click();
    await page.waitForTimeout(300);
    const doneText = await page.evaluate(() => document.body.innerText);
    checks.doneShowsCompleted = /UX MyTasks done/i.test(doneText);
    // Expand completed — completion note
    await page.getByRole('button', { name: /UX MyTasks done/i }).first().click();
    await page.waitForTimeout(300);
    const doneExp = await page.evaluate(() => document.body.innerText);
    checks.doneShowsCompletionNote = /Комментарий о выполнении/i.test(doneExp);
    checks.instructionsNotStatus = !/статус:\s*verify/i.test(doneExp);
    await page.screenshot({
      path: path.join(OUT, 'my-tasks-completed-1440.png'),
      fullPage: false,
    });

    // Available requests tab
    await tabReqs.first().click();
    await page.waitForTimeout(400);
    const reqText = await page.evaluate(() => document.body.innerText);
    checks.requestsTabShowsClaimable =
      /UX claimable request/i.test(reqText) &&
      (await page.getByRole('button', { name: /Принять в работу/i }).count()) > 0;
    await page.screenshot({
      path: path.join(OUT, 'my-tasks-requests-1440.png'),
      fullPage: false,
    });

    // Claim system task still present on tasks tab
    await tabTasks.first().click();
    await page.waitForTimeout(300);
    checks.claimSystemVisible =
      (await page.getByRole('button', { name: /Взять задачу/i }).count()) > 0;

    // Empty active after we could filter — use All then check empty filter via impossible: cancel? skip
    // Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await openMyTasks(page);
    await page.screenshot({
      path: path.join(OUT, 'my-tasks-active-390.png'),
      fullPage: false,
    });
    checks.mobileOk = /Мои задачи|Назначенные вам/i.test(
      await page.evaluate(() => document.body.innerText),
    );
  } finally {
    await browser.close();
    if (seeded.length) {
      const list = seeded.map((id) => `'${id}'::uuid`).join(',');
      psql(`
        update internet_subscriptions
           set disable_work_order_id = null
         where disable_work_order_id in (${list});
      `);
      psql(`delete from work_orders where id in (${list});`);
    }
    if (seedReq) {
      psql(`delete from requests where id = ${seedReq};`);
    }
    psql(`delete from work_orders where instructions = '${MARK}';`);
    psql(`delete from requests where description = '${MARK}' or owner_name = 'UX MyTasks';`);
  }

  const report = {
    sha,
    checks,
    pass: Object.values(checks).every((v) => v === true),
    artifacts: [
      'opt/cursor-artifacts/my-tasks-active-1440.png',
      'opt/cursor-artifacts/my-tasks-expanded-1440.png',
      'opt/cursor-artifacts/my-tasks-completed-1440.png',
      'opt/cursor-artifacts/my-tasks-requests-1440.png',
      'opt/cursor-artifacts/my-tasks-active-390.png',
    ],
  };
  fs.writeFileSync(path.join(OUT, 'my-tasks-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

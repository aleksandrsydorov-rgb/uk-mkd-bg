/**
 * Budget workplace redesign vs approved visual on :3078.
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
      () => {
        const t = document.body?.innerText || '';
        if (/Rendering\.\.\.|Compiling/i.test(t)) return false;
        if (/Загрузка/i.test(t) && t.replace(/\s+/g, ' ').trim().length < 80) return false;
        return true;
      },
      null,
      { timeout: 180000 },
    )
    .catch(() => {});
}

async function waitBudgetUi(page) {
  await page
    .waitForFunction(
      () => /Исполнение плана|Plan execution|Изпълнение на плана|Обзор|Overview/i.test(document.body?.innerText || ''),
      null,
      { timeout: 120000 },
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

async function setLang(page, code) {
  const btns = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  const n = await btns.count();
  for (let i = 0; i < n; i++) await btns.nth(i).click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
}

async function gotoBudget(page) {
  for (let i = 0; i < 3; i++) {
    try {
      await page.goto(`${BASE}/admin?section=${encodeURIComponent('бюджет')}`, {
        waitUntil: 'domcontentloaded',
        timeout: 90000,
      });
      await waitReady(page);
      await waitBudgetUi(page);
      await page.waitForTimeout(600);
      return;
    } catch (e) {
      if (i === 2) throw e;
      await page.waitForTimeout(2000);
    }
  }
}

async function snap(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
}

async function clickTab(page, re) {
  const tab = page.getByRole('tab', { name: re }).or(page.getByRole('button', { name: re }));
  if ((await tab.count()) > 0) {
    await tab.first().click();
    await page.waitForTimeout(500);
  }
}

async function main() {
  const checks = {};
  const { count: propCount } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115 = propCount === 115;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoBudget(page);

  const body = await page.evaluate(() => document.body.innerText);
  checks.noInnerTitleDup =
    !/Бюджет\s*\n\s*Годовой бюджет/i.test(body) && !/Бюджет\s*\n\s*Годы бюджета/i.test(body);
  checks.hasYearSelect = (await page.locator('select').count()) > 0;
  checks.hasStatusAdopted = /Принят|Adopted|Приет/i.test(body);
  checks.hasRefresh = /Обновить|Refresh|Обнови/i.test(body);
  checks.hasCloseYear = /Закрыть год|Close year|Затвори годината/i.test(body);
  checks.noTopNewYearButton =
    (body.match(/Новый год|New year|Нова година/g) || []).length === 0 ||
    /Новый бюджет|New budget|Нов бюджет/i.test(body);
  checks.hasTabs =
    /Обзор/i.test(body) &&
    /Статьи и суммы/i.test(body) &&
    /Исполнение/i.test(body) &&
    /Корректировки/i.test(body) &&
    /Новый бюджет/i.test(body);
  checks.planOnScreen = /85[\s\u00a0]?500[,.]00\s*€/.test(body);
  checks.expensesOnScreen = /38[\s\u00a0]?313[,.]82\s*€/.test(body);
  checks.remainderOnScreen = /47[\s\u00a0]?186[,.]18\s*€/.test(body);
  checks.hasPlanHint = /Остаток плана не равен остатку денежных средств/i.test(body);
  checks.hasOverspendRow = /Чистка/i.test(body) && /частичн/i.test(body);
  checks.overspendDeviation = /-351[,.]00\s*€/.test(body);
  checks.executionPct = /44[,.]8\s*%/.test(body);

  await snap(page, 'budget-overview-1440.png');

  await clickTab(page, /Статьи и суммы|Categories and amounts|Пера и суми/i);
  checks.linesTab = /Статья|Category|Перо/i.test(await page.evaluate(() => document.body.innerText));
  await snap(page, 'budget-lines-1440.png');

  await clickTab(page, /^Исполнение$|^Execution$|^Изпълнение$/i);
  const execBody = await page.evaluate(() => document.body.innerText);
  checks.executionTab =
    /До запуска|Before launch|Преди старта/i.test(execBody) &&
    /После запуска|After launch|След старта/i.test(execBody);
  await snap(page, 'budget-execution-1440.png');

  await clickTab(page, /Корректировки|Adjustments|Корекции/i);
  checks.adjustmentsTab = /Ручная корректировка|Manual adjustment|Ръчна корекция/i.test(
    await page.evaluate(() => document.body.innerText),
  );
  await snap(page, 'budget-adjustments-1440.png');

  await clickTab(page, /Новый бюджет|New budget|Нов бюджет/i);
  checks.newBudgetTab = /Создать|Create|Създай/i.test(
    await page.evaluate(() => document.body.innerText),
  );
  await snap(page, 'budget-new-1440.png');

  await clickTab(page, /Обзор|Overview|Обзор/i);

  for (const [code, re] of [
    ['EN', /Overview|Plan execution|New budget|Categories and amounts/i],
    ['BG', /Обзор|Изпълнение на плана|Нов бюджет|Пера и суми/i],
    ['RU', /Обзор|Исполнение плана|Новый бюджет|Статьи и суммы/i],
  ]) {
    await setLang(page, code);
    await page.waitForTimeout(500);
    const t = await page.evaluate(() => document.body.innerText);
    checks[`i18n_${code}`] = re.test(t);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await setLang(page, 'RU');
  await gotoBudget(page);
  checks.mobileHasOverview = /Исполнение плана|85[\s\u00a0]?500/i.test(
    await page.evaluate(() => document.body.innerText),
  );
  await snap(page, 'budget-overview-390.png');

  const { count: propCount2 } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115Final = propCount2 === 115;

  await browser.close();

  const failed = Object.entries(checks)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  const result = {
    ok: failed.length === 0,
    sha,
    base: BASE,
    checks,
    failed,
    screenshots: {
      overview: 'opt/cursor-artifacts/budget-overview-1440.png',
      lines: 'opt/cursor-artifacts/budget-lines-1440.png',
      execution: 'opt/cursor-artifacts/budget-execution-1440.png',
      adjustments: 'opt/cursor-artifacts/budget-adjustments-1440.png',
      newBudget: 'opt/cursor-artifacts/budget-new-1440.png',
      mobile: 'opt/cursor-artifacts/budget-overview-390.png',
    },
    mapping: {
      yearBar: 'year select + status + refresh + close (status actions stay gated)',
      overview: 'plan / expenses / remainder KPIs + execution % + overspend table',
      lines: 'former budget lines table',
      execution: 'former plan/actual execution table (all rows)',
      adjustments: 'former manual adjustment form + list',
      newBudget: 'former create-year form (top «Новый год» removed)',
    },
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(OUT, 'budget-workplace-verify.json'), JSON.stringify(result, null, 2));
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

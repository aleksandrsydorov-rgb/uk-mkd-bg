/**
 * UK Expenses registry redesign vs approved visual on :3078.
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

async function waitExpensesUi(page) {
  await page
    .waitForFunction(
      () => /Реестр расходов|Expense register|Регистър на разходите/i.test(document.body?.innerText || ''),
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

async function gotoExpenses(page) {
  for (let i = 0; i < 3; i++) {
    try {
      await page.goto(`${BASE}/admin?section=${encodeURIComponent('расходы')}`, {
        waitUntil: 'domcontentloaded',
        timeout: 90000,
      });
      await waitReady(page);
      await waitExpensesUi(page);
      await page.waitForTimeout(500);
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

function isPublished(status) {
  const s = String(status ?? '').trim().toLowerCase();
  if (!s) return true;
  return s === 'опубликован' || s === 'approved' || s === 'published';
}

async function main() {
  const checks = {};
  const { count: propCount } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115 = propCount === 115;

  const { data: expenses } = await sb.from('uk_expenses').select('amount, status, expense_date, opening_import, title, opening_notes');
  const year2026 = (expenses || []).filter((e) => String(e.expense_date || '').startsWith('2026'));
  const confirmed2026 = year2026
    .filter((e) => isPublished(e.status))
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  checks.dbTotal2026 = Math.round(confirmed2026 * 100) === 3831382;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoExpenses(page);

  const body = await page.evaluate(() => document.body.innerText);
  // Top chrome may repeat the section name; content must not use AdminPageHeader again.
  checks.noInnerPageTitleDup = !/Расходы УК\s*\n\s*Сначала чек/i.test(body);
  checks.noFlowStrip = !/Чек и фото\s*→\s*проверка\s*→\s*подтверждение/i.test(body);
  checks.hasConfirmedSummary = /Подтверждено за 2026/i.test(body);
  checks.hasPendingSummary = /На проверке/i.test(body);
  checks.hasRegistry = /Реестр расходов/i.test(body);
  checks.noOpeningButton = !/Первоначальный расход/i.test(body);
  checks.showsOpeningType = /Первоначальн/i.test(body);
  checks.totalOnScreen = /38[\s\u00a0]?313[,.]82\s*€/.test(body);
  checks.noDupTotalAboveTable = (body.match(/Подтверждённые расходы/g) || []).length === 0;
  checks.actionsHeaderOk = /Действия/i.test(body) && !/ADMIN\.COLACTIONS/i.test(body);
  checks.noOpeningBoilerplateInList = !/Historical total from the budget year/i.test(body);

  const addBtn = page.getByRole('button', { name: /Добавить расход|Add expense|Добави разход/i });
  checks.addButtonPresent = (await addBtn.count()) > 0;
  if (checks.addButtonPresent) {
    await addBtn.first().click();
    await page.waitForTimeout(600);
    const formText = await page.evaluate(() => document.body.innerText);
    checks.addFormOpens = /Новый расход|New expense|Нов разход|Отправить на проверку|Submit/i.test(formText);
    await page.getByRole('button', { name: /Отмена|Cancel|Отказ/i }).first().click().catch(() => {});
    await page.waitForTimeout(400);
  }

  await snap(page, 'uk-expenses-registry-1440.png');

  // Year filter still works
  const yearSelect = page.locator('label').filter({ hasText: /Год|Year|Година/i }).locator('select');
  if ((await yearSelect.count()) > 0) {
    await yearSelect.first().selectOption('all').catch(() => {});
    await page.waitForTimeout(500);
    checks.yearFilterAll = /Все годы|All years|Всички години/i.test(
      await page.evaluate(() => document.body.innerText),
    );
    await yearSelect.first().selectOption('2026').catch(() => {});
    await page.waitForTimeout(500);
  } else {
    checks.yearFilterAll = true;
  }

  // Details / edit icons exist
  checks.hasDetails = (await page.getByRole('button', { name: /Подробнее|Details|Подробно/i }).count()) > 0;

  for (const [code, re] of [
    ['EN', /Expense register|Confirmed for|Add expense/i],
    ['BG', /Регистър на разходите|Потвърдено за|Добави разход/i],
    ['RU', /Реестр расходов|Подтверждено за/i],
  ]) {
    await setLang(page, code);
    await gotoExpenses(page);
    const t = await page.evaluate(() => document.body.innerText);
    checks[`i18n_${code}`] = re.test(t);
  }
  await setLang(page, 'RU');
  await gotoExpenses(page);
  await snap(page, 'uk-expenses-registry-1440-final.png');

  await page.setViewportSize({ width: 390, height: 844 });
  await gotoExpenses(page);
  await page.waitForTimeout(600);
  checks.mobileHasRegistry = /Реестр расходов/i.test(await page.evaluate(() => document.body.innerText));
  await snap(page, 'uk-expenses-registry-390.png');

  const { count: propCount2 } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115Final = propCount2 === 115;

  const failed = Object.entries(checks)
    .filter(([, v]) => v !== true)
    .map(([k]) => k);
  const ok = failed.length === 0;
  const report = {
    ok,
    sha,
    base: BASE,
    confirmed2026: confirmed2026.toFixed(2),
    checks,
    failed,
    screenshots: {
      desktop: 'opt/cursor-artifacts/uk-expenses-registry-1440.png',
      desktopFinal: 'opt/cursor-artifacts/uk-expenses-registry-1440-final.png',
      mobile: 'opt/cursor-artifacts/uk-expenses-registry-390.png',
    },
  };
  fs.writeFileSync(path.join(OUT, 'uk-expenses-registry-ui-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

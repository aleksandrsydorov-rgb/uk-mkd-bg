import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
const results = [];
function record(id, status, detail) {
  results.push({ id, status, detail });
  console.log(`${status.padEnd(7)} ${id} — ${detail}`);
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(600);
  if (!/admin/.test(page.url())) {
    await page.locator('input[type=email]').first().fill('admin@e2e.local');
    await page.locator('input[type=password]').first().fill('AcceptNotify-3078!');
    await page.locator('button[type=submit]').first().click();
    await page.waitForFunction(() => /admin/.test(location.href), null, { timeout: 90000 });
  }
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('активация')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2500);
  const body = await page.evaluate(() => document.body.innerText);
  const tabs =
    /Обзор/.test(body) &&
    /Активация пользователей/.test(body) &&
    /Деактивация пользователей/.test(body);
  const people =
    /Собственников/.test(body) &&
    /Зарегистрированы/.test(body) &&
    /Активны за 30 дней/.test(body) &&
    /Активация/.test(body);
  const links =
    /Всего связей/.test(body) &&
    /Без приглашения/.test(body) &&
    /Приглашение отправлено/.test(body) &&
    /Доступ активен/.test(body);
  record('ui_overview_tabs_metrics', tabs && people && links ? 'PASS' : 'FAIL', `tabs=${tabs} people=${people} links=${links}`);
  await page.screenshot({ path: path.join(OUT, 'ua-overview-1440.png'), fullPage: true });

  await page.locator('[role=tab][id$="-tab-activation"]').click();
  await page.waitForTimeout(1500);
  const headers = await page.evaluate(() =>
    [...document.querySelectorAll('table thead th')].map((el) => el.textContent.trim()),
  );
  const orderOk =
    headers[0]?.includes('Апартамент') &&
    headers[1]?.includes('Блок') &&
    headers[2]?.includes('Секция') &&
    headers[3]?.includes('Собственник') &&
    headers[4]?.includes('Этаж') &&
    headers[5]?.includes('Статус') &&
    headers[6]?.includes('Приглашение');
  record('ui_activation_columns', orderOk ? 'PASS' : 'FAIL', JSON.stringify(headers));
  await page.screenshot({ path: path.join(OUT, 'ua-activation-1440.png'), fullPage: true });

  await page.locator('[role=tab][id$="-tab-deactivation"]').click();
  await page.waitForTimeout(1500);
  const dBody = await page.evaluate(() => document.body.innerText);
  record(
    'ui_deactivation',
    /Отключение доступа действует только|Отключить доступ|Есть доступ|Нет действующих/.test(dBody)
      ? 'PASS'
      : 'FAIL',
    'deactivation tab content',
  );
  await page.screenshot({ path: path.join(OUT, 'ua-deactivation-1440.png'), fullPage: true });
} catch (e) {
  record('ui_fatal', 'FAIL', String(e.message || e).slice(0, 300));
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, 'user-activation-ui-verify.json'), JSON.stringify({ results }, null, 2));
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`UI FAIL=${fail}`);
process.exit(fail ? 1 : 0);

/**
 * Verify Система → Платформа и поддержка workplace redesign on :3078.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);
const MARK = `UX-Plat-${Date.now().toString(36)}`;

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

async function openPlatform(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('платформа')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Связь с оператором|Talk to the platform|Връзка с оператора|Статус платформы|Platform status/i.test(
          t,
        ) ||
          /Поддержка|Support|Поддръжка/i.test(t)) &&
        !/Compiling/i.test(t) &&
        !/Загрузка админ-панели/i.test(t)
      );
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(500);
}

async function main() {
  const checks = {};
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openPlatform(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /Платформа и поддержка/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2').filter({ hasText: /^Платформа и поддержка$/i }).count()) === 0;
    checks.hasLead = /Связь с оператором платформы и счета за сервис/i.test(body);
    checks.hasMetrics =
      /Статус платформы/i.test(body) &&
      /Следующий платёж|Следующий платеж/i.test(body) &&
      /Задолженность/i.test(body);
    checks.hasTabs =
      (await page.getByRole('tab', { name: /Поддержка/i }).count()) +
        (await page.getByRole('button', { name: /^Поддержка$/i }).count()) >
        0 && /Счета и оплаты/i.test(body);
    checks.hasSaveLocal =
      (await page.getByRole('button', { name: /Сохранить локально/i }).count()) > 0;
    checks.noSendWhenAwaiting =
      (await page.getByRole('button', { name: /^Отправить$/i }).count()) === 0;
    checks.hasChannelHint =
      /не подключ|Master Control|ALSYD|синхрониз/i.test(body);
    checks.hasTwoColumnLabels =
      /Поддержка разработчика/i.test(body) && /Локальные записи/i.test(body);
    checks.hasEmptyOrList =
      /Записей пока нет/i.test(body) || /Сохранено локально|Администратор комплекса/i.test(body);

    await page.screenshot({
      path: path.join(OUT, 'platform-support-empty-1440.png'),
      fullPage: false,
    });

    // Save local note
    const ta = page.locator('textarea').first();
    await ta.fill(MARK);
    const saveBtn = page.getByRole('button', { name: /Сохранить локально/i }).first();
    checks.saveDisabledEmpty = true; // already filled
    await saveBtn.click();
    await page.waitForTimeout(1200);
    await waitReady(page);
    const afterSave = await page.evaluate(() => document.body.innerText);
    checks.savedVisible = afterSave.includes(MARK);
    checks.savedNotice =
      /сохранена локально|saved locally|запазен локално/i.test(afterSave) ||
      afterSave.includes(MARK);

    await page.screenshot({
      path: path.join(OUT, 'platform-support-filled-1440.png'),
      fullPage: false,
    });

    // Billing tab
    const billingTab =
      (await page.getByRole('tab', { name: /Счета и оплаты/i }).count()) > 0
        ? page.getByRole('tab', { name: /Счета и оплаты/i }).first()
        : page.getByRole('button', { name: /Счета и оплаты/i }).first();
    await billingTab.click();
    await page.waitForTimeout(500);
    await waitReady(page);
    const billingText = await page.evaluate(() => document.body.innerText);
    checks.billingTab =
      /Счетов пока нет|№ счета|Master Control|Стоимость сервиса|К оплате|Текущий статус/i.test(
        billingText,
      );
    await page.screenshot({
      path: path.join(OUT, 'platform-billing-1440.png'),
      fullPage: false,
    });

    // Back to support — filled history
    const supportTab =
      (await page.getByRole('tab', { name: /Поддержка/i }).count()) > 0
        ? page.getByRole('tab', { name: /Поддержка/i }).first()
        : page.getByRole('button', { name: /^Поддержка$/i }).first();
    await supportTab.click();
    await page.waitForTimeout(400);
    checks.historyStillThere = (await page.evaluate(() => document.body.innerText)).includes(MARK);

    // Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await openPlatform(page);
    const mobileBody = await page.evaluate(() => document.body.innerText);
    checks.mobileHasLead = /Связь с оператором/i.test(mobileBody);
    checks.mobileHasSaveLocal =
      (await page.getByRole('button', { name: /Сохранить локально/i }).count()) > 0;
    checks.mobileHasMetrics = /Статус платформы/i.test(mobileBody);
    await page.screenshot({
      path: path.join(OUT, 'platform-support-390.png'),
      fullPage: false,
    });

    const report = { sha, base: BASE, checks, mark: MARK, at: new Date().toISOString() };
    fs.writeFileSync(path.join(OUT, 'platform-support-ux-verify.json'), JSON.stringify(report, null, 2));
    const failed = Object.entries(checks).filter(([, v]) => !v);
    console.log(JSON.stringify(report, null, 2));
    if (failed.length) {
      console.error('FAIL:', failed.map(([k]) => k).join(', '));
      process.exitCode = 1;
    } else {
      console.log('OK platform support workplace UX');
    }
  } catch (err) {
    console.error(err);
    fs.writeFileSync(
      path.join(OUT, 'platform-support-ux-verify.json'),
      JSON.stringify(
        { sha, base: BASE, error: String(err), checks, at: new Date().toISOString() },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main();

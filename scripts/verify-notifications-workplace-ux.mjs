/**
 * Verify Система → Уведомления workplace redesign on :3078.
 * Does not send extra test emails — only inspects UI and real connection/history state.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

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

async function openNotify(page, tab = 'overview') {
  const qs = `section=${encodeURIComponent('уведомления')}&tab=${encodeURIComponent(tab)}`;
  await page.goto(`${BASE}/admin?${qs}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Почта комплекса|Complex email|Поща на комплекса/i.test(t) ||
          /Обзор|Overview|Преглед/i.test(t)) &&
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
    await openNotify(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Уведомления$/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2').filter({ hasText: /^Уведомления$/i }).count()) === 0;
    checks.hasLead = /Почта комплекса, события уведомлений и история отправок/i.test(body);
    checks.hasTabs =
      /Обзор/i.test(body) &&
      /Настройки/i.test(body) &&
      /Шаблоны/i.test(body) &&
      /История отправок/i.test(body);
    checks.hasEmailCol = /Электронная почта/i.test(body);
    checks.hasSendCheck = /Проверка отправки/i.test(body);
    checks.hasProvider = /Провайдер/i.test(body) && /Lettermint/i.test(body);
    checks.hasKeyState = /Ключ/i.test(body) && /(сохранён|не сохранён)/i.test(body);
    checks.noTokenLeak = !/lm_[a-zA-Z0-9]{8,}/.test(body) && !/sk_live|Bearer\s+[A-Za-z0-9]/.test(body);
    checks.hasRecentSection = /Последние отправки/i.test(body);
    checks.hasAllHistoryLink =
      (await page.getByRole('button', { name: /Вся история/i }).count()) > 0;
    checks.hasEmptyOrRows =
      /Отправок пока нет/i.test(body) ||
      (await page.locator('table tbody tr').count()) > 0;
    checks.hasTestControls =
      (await page.getByRole('button', { name: /Отправить тестовое письмо/i }).count()) > 0 ||
      (await page.getByRole('button', { name: /Сохранить|Включить/i }).count()) > 0 ||
      /Project API|токен|token/i.test(body);

    // Test send button disabled state without recipient (when connected view)
    const testBtn = page.getByRole('button', { name: /Отправить тестовое письмо/i }).first();
    if ((await testBtn.count()) > 0) {
      checks.testButtonPresent = true;
      const enabledEmpty = await testBtn.isEnabled();
      checks.testButtonDisabledWithoutRecipient = enabledEmpty === false;
    } else {
      checks.testButtonPresent = false;
      checks.testButtonDisabledWithoutRecipient = true; // form/edit mode instead
    }

    await page.screenshot({
      path: path.join(OUT, 'notifications-overview-1440.png'),
      fullPage: false,
    });

    // Tab: settings
    await openNotify(page, 'settings');
    const settingsText = await page.evaluate(() => document.body.innerText);
    checks.settingsTab =
      /групп|событи|personal|личн|после регистрации|After registration|модул/i.test(
        settingsText,
      ) || /Сохранить изменения|Save changes/i.test(settingsText);
    await page.screenshot({
      path: path.join(OUT, 'notifications-settings-1440.png'),
      fullPage: false,
    });

    // Tab: templates
    await openNotify(page, 'templates');
    const tplText = await page.evaluate(() => document.body.innerText);
    checks.templatesTab =
      /Шаблон|Template|Тема|Subject|болгарск|Bulgarian/i.test(tplText);
    await page.screenshot({
      path: path.join(OUT, 'notifications-templates-1440.png'),
      fullPage: false,
    });

    // Tab: history + «Вся история» from overview
    await openNotify(page, 'overview');
    const histLink = page.getByRole('button', { name: /Вся история/i }).first();
    if ((await histLink.count()) > 0) {
      await histLink.click();
      await page.waitForTimeout(600);
      await waitReady(page);
    } else {
      await openNotify(page, 'history');
    }
    await page
      .waitForFunction(() => /tab=history/.test(location.search), null, { timeout: 10000 })
      .catch(() => {});
    const histText = await page.evaluate(() => document.body.innerText);
    checks.historyTab =
      /История|History|Получатель|Recipient|Статус|Status/i.test(histText);
    checks.historyUrl =
      /tab=history/.test(page.url()) ||
      (await page.evaluate(() => new URLSearchParams(location.search).get('tab') === 'history'));
    await page.screenshot({
      path: path.join(OUT, 'notifications-history-1440.png'),
      fullPage: false,
    });

    // Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await openNotify(page);
    const mobileBody = await page.evaluate(() => document.body.innerText);
    checks.mobileHasLead = /Почта комплекса/i.test(mobileBody);
    checks.mobileHasTabs =
      /Обзор/i.test(mobileBody) && /Настройки/i.test(mobileBody);
    // Tab labels should not be truncated mid-word in accessible names
    const tabNames = await page.evaluate(() => {
      const nodes = [
        ...document.querySelectorAll('[role="tab"], nav a, nav button'),
      ];
      return nodes.map((n) => (n.getAttribute('aria-label') || n.textContent || '').trim()).filter(Boolean);
    });
    checks.mobileTabLabelsIntact =
      tabNames.some((n) => /Обзор/i.test(n)) &&
      tabNames.some((n) => /Настройки/i.test(n)) &&
      !tabNames.some((n) => /Обзо…|Настро…|Шабл…/.test(n));
    await page.screenshot({
      path: path.join(OUT, 'notifications-overview-390.png'),
      fullPage: false,
    });

    const report = { sha, base: BASE, checks, at: new Date().toISOString() };
    fs.writeFileSync(path.join(OUT, 'notifications-ux-verify.json'), JSON.stringify(report, null, 2));
    const failed = Object.entries(checks).filter(([, v]) => !v);
    console.log(JSON.stringify(report, null, 2));
    if (failed.length) {
      console.error('FAIL:', failed.map(([k]) => k).join(', '));
      process.exitCode = 1;
    } else {
      console.log('OK notifications workplace UX');
    }
  } catch (err) {
    console.error(err);
    fs.writeFileSync(
      path.join(OUT, 'notifications-ux-verify.json'),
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

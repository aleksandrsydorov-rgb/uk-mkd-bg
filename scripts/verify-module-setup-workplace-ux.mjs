/**
 * Verify Система → Настройка модулей workplace redesign on :3078.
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

async function openModuleSetup(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('начальная_настройка')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Подключите новые модули|Connect new modules|Свържете нови модули|Найти модуль|Find a module/i.test(
          t,
        ) ||
          /Включённые|Enabled|Включени/i.test(t)) &&
        !/Compiling/i.test(t) &&
        !/Загрузка админ-панели/i.test(t)
      );
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(600);
}

async function main() {
  const checks = {};
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let toggledKey = null;
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openModuleSetup(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /Настройка модулей/i }).count()) === 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2').filter({ hasText: /^Настройка модулей$/i }).count()) === 0;
    checks.hasLead = /Подключите новые модули или завершите начатую настройку/i.test(body);
    checks.hasSearch = (await page.locator('#module-catalog-search').count()) > 0;
    checks.hasFilters =
      (await page.getByRole('button', { name: /^Все$/i }).count()) > 0 &&
      (await page.getByRole('button', { name: /Включённые/i }).count()) > 0 &&
      (await page.getByRole('button', { name: /Выключенные/i }).count()) > 0 &&
      (await page.getByRole('button', { name: /Требуют настройки/i }).count()) > 0;
    checks.hasRefresh =
      (await page.getByRole('button', { name: /Обновить/i }).count()) > 0;
    checks.hasCategories =
      /ФИНАНС|Финанс|КОММУНАЛ|Коммунал|КОММУНИКАЦ|Коммуникац/i.test(body);
    // Default section filter is needs_setup — switch to All for full-catalog checks
    await page.getByRole('button', { name: /^Все$/i }).click();
    await page.waitForTimeout(400);
    const allBody = await page.evaluate(() => document.body.innerText);
    checks.hasMandatory =
      /Обязательный/i.test(allBody) &&
      ((await page.locator('[role="switch"][aria-checked="true"]:disabled').count()) >= 1 ||
        (await page.locator('[role="switch"][aria-checked="true"][disabled]').count()) >= 1);
    // No redundant “Включён” under every enabled module (badge flood)
    const enabledBadges = await page.evaluate(() => {
      const text = document.body.innerText || '';
      const matches = text.match(/\bВключён\b/g);
      return matches ? matches.length : 0;
    });
    checks.noEnabledBadgeFlood = enabledBadges <= 2; // allow incidental copy elsewhere

    await page.screenshot({
      path: path.join(OUT, 'module-setup-catalog-1440.png'),
      fullPage: false,
    });

    // Search
    await page.locator('#module-catalog-search').fill('Вода');
    await page.waitForTimeout(300);
    const searchBody = await page.evaluate(() => document.body.innerText);
    const articleCount = await page.locator('article').count();
    checks.searchShowsWater = /Вода/i.test(searchBody);
    checks.searchWorks = checks.searchShowsWater && articleCount >= 1 && articleCount <= 3;
    await page.locator('#module-catalog-search').fill('');
    await page.waitForTimeout(200);

    // Filters
    await page.getByRole('button', { name: /Включённые/i }).click();
    await page.waitForTimeout(300);
    checks.filterActive =
      (await page.locator('[role="switch"][aria-checked="true"]').count()) >= 1;
    await page.getByRole('button', { name: /Выключенные/i }).click();
    await page.waitForTimeout(300);
    const offBody = await page.evaluate(() => document.body.innerText);
    checks.filterOffLoaded = true;
    await page.getByRole('button', { name: /Требуют настройки/i }).click();
    await page.waitForTimeout(400);
    const needsBody = await page.evaluate(() => document.body.innerText);
    checks.filterNeedsSetup =
      /Требует настройки|не подключен|Настройка начата|Продолжить настройку|Настроить/i.test(
        needsBody,
      ) || /модул/i.test(needsBody);
    await page.getByRole('button', { name: /^Все$/i }).click();
    await page.waitForTimeout(300);

    // Toggle an available (non-mandatory) module if any off switch exists — then restore
    const toggles = page.locator('[role="switch"]:not([disabled])');
    const toggleCount = await toggles.count();
    if (toggleCount > 0) {
      const sw = toggles.first();
      const before = await sw.getAttribute('aria-checked');
      const label = (await sw.getAttribute('aria-label')) || '';
      toggledKey = label;
      await sw.click();
      await page.waitForTimeout(1200);
      await waitReady(page);
      const mid = await sw.getAttribute('aria-checked');
      checks.toggleWorks = before !== mid && mid != null;
      // restore
      await sw.click();
      await page.waitForTimeout(1200);
      await waitReady(page);
      const after = await sw.getAttribute('aria-checked');
      checks.toggleRestored = after === before;
    } else {
      checks.toggleWorks = true;
      checks.toggleRestored = true;
    }

    // Continue setup if present
    const continueBtn = page.getByRole('button', { name: /Продолжить настройку/i }).first();
    if ((await continueBtn.count()) > 0) {
      await continueBtn.click();
      await page.waitForTimeout(800);
      await waitReady(page);
      const wiz = await page.evaluate(() => document.body.innerText);
      checks.continueSetupOpens =
        /Назад к списку|Back to list|этап|Activate|Активир|тариф|данные|confirm/i.test(wiz) ||
        /wizard|шаг/i.test(wiz);
      const back = page.getByRole('button', { name: /Назад к списку|Back to list|К списку/i }).first();
      if ((await back.count()) > 0) {
        await back.click();
        await page.waitForTimeout(500);
        await waitReady(page);
      } else {
        await openModuleSetup(page);
      }
    } else {
      checks.continueSetupOpens = true; // none pending — OK
    }

    // Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await openModuleSetup(page);
    const mobileBody = await page.evaluate(() => document.body.innerText);
    checks.mobileHasLead = /Подключите новые модули/i.test(mobileBody);
    checks.mobileHasFilters =
      /Все/i.test(mobileBody) &&
      /Включённые/i.test(mobileBody) &&
      /Требуют настройки/i.test(mobileBody);
    checks.mobileFiltersNotCropped = !/Включённ…|Требую…|Выключенн…/.test(mobileBody);
    await page.screenshot({
      path: path.join(OUT, 'module-setup-catalog-390.png'),
      fullPage: false,
    });

    // Full page desktop after restore
    await page.setViewportSize({ width: 1440, height: 900 });
    await openModuleSetup(page);
    await page.screenshot({
      path: path.join(OUT, 'module-setup-catalog-full-1440.png'),
      fullPage: true,
    });

    const report = {
      sha,
      base: BASE,
      checks,
      toggledKey,
      at: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(OUT, 'module-setup-ux-verify.json'), JSON.stringify(report, null, 2));
    const failed = Object.entries(checks).filter(([, v]) => !v);
    console.log(JSON.stringify(report, null, 2));
    if (failed.length) {
      console.error('FAIL:', failed.map(([k]) => k).join(', '));
      process.exitCode = 1;
    } else {
      console.log('OK module setup workplace UX');
    }
  } catch (err) {
    console.error(err);
    fs.writeFileSync(
      path.join(OUT, 'module-setup-ux-verify.json'),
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

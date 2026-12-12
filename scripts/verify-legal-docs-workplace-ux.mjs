/**
 * Verify Документы → Правила и документы workplace redesign on :3078.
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

async function openLegal(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('правни')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Вступает в силу|Effective from|В сила от/i.test(t) ||
          /Редакции|Revisions|История подтверждений|Acknowledgement/i.test(t)) &&
        !/Compiling/i.test(t) &&
        !/Загрузка админ-панели/i.test(t)
      );
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(500);
}

async function clickNamed(page, names) {
  for (const name of names) {
    const tab = page.getByRole('tab', { name });
    if ((await tab.count()) > 0) {
      await tab.first().click();
      return true;
    }
    const btn = page.getByRole('button', { name });
    if ((await btn.count()) > 0) {
      await btn.first().click();
      return true;
    }
  }
  return false;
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
    await openLegal(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /Правила и документы|Rules and documents|Правила и документи/i }).count()) >=
      1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2').filter({ hasText: /^Правила и документы$/i }).count()) === 0;
    checks.hasEffectiveField =
      /Вступает в силу|Effective from|В сила от/i.test(body) &&
      (await page.locator('input[type="date"]').count()) > 0;
    checks.hasModeToggle =
      (await page.getByRole('button', { name: /Редакции|Revisions/i }).count()) > 0 &&
      (await page.getByRole('button', { name: /История подтверждений|Acknowledgement history/i }).count()) >
        0;

    const kindLabels = [
      [/Файлы cookie|Cookies|Бисквитки/i, 'cookies'],
      [/Правила внутреннего|Internal rules|Правилник/i, 'rules'],
      [/Данные оператора|Operator|оператора/i, 'operator'],
      [/Условия использования|Terms of use|Условия за ползване/i, 'terms'],
      [/Защита персональных|Personal data|личните данни/i, 'privacy'],
    ];
    let kindsOk = true;
    for (const [re] of kindLabels) {
      const tab = page.getByRole('tab', { name: re });
      const btn = page.getByRole('button', { name: re });
      if ((await tab.count()) + (await btn.count()) < 1) kindsOk = false;
    }
    checks.hasAllKinds = kindsOk;

    // Open terms
    checks.switchedToTerms = await clickNamed(page, [
      /Условия использования/i,
      /Terms of use/i,
      /Условия за ползване/i,
    ]);
    await page.waitForTimeout(500);
    let text = await page.evaluate(() => document.body.innerText);
    checks.termsActions =
      /Новый черновик|New draft|Нова чернова/i.test(text) &&
      /Новая редакция на основе предыдущей|New revision from the previous|Нова редакция от предишната/i.test(
        text,
      );
    checks.hasVisitorRow = /Текст, который видит посетитель сейчас|Text a visitor sees now|Текст за посетителя/i.test(
      text,
    );
    checks.hasOwnerRow =
      /Редакция, которую собственник должен принять|Revision an owner must accept|Редакция, която собственикът/i.test(
        text,
      );
    // Same revision may appear in both rows — still two role labels
    const visitorMatches = (text.match(/Текст, который видит посетитель сейчас/g) || []).length;
    const ownerMatches = (text.match(/Редакция, которую собственник должен принять/g) || []).length;
    checks.rolesAreSeparateLabels = visitorMatches >= 1 && ownerMatches >= 1;

    await page.screenshot({
      path: path.join(OUT, 'legal-docs-workplace-editions-1440.png'),
      fullPage: false,
    });

    // Switch other kinds
    let switchOk = true;
    for (const [re] of kindLabels) {
      const ok = await clickNamed(page, [re]);
      if (!ok) switchOk = false;
      await page.waitForTimeout(250);
    }
    checks.kindSwitchOk = switchOk;

    // Cookies likely empty owner row
    await clickNamed(page, [/Файлы cookie|Cookies|Бисквитки/i]);
    await page.waitForTimeout(400);
    text = await page.evaluate(() => document.body.innerText);
    checks.cookiesEmptyOrFilled =
      /Нет редакции для принятия|No revision that owners must accept|Няма редакция за приемане|Нет опубликованного текста|No published text|Няма публикуван текст|Черновик|Draft|revision|редакц/i.test(
        text,
      );
    await page.screenshot({
      path: path.join(OUT, 'legal-docs-workplace-cookies-1440.png'),
      fullPage: false,
    });

    // Registry mode
    await page.getByRole('button', { name: /История подтверждений|Acknowledgement history/i }).click();
    await page.waitForTimeout(500);
    text = await page.evaluate(() => document.body.innerText);
    checks.registryMode =
      /Собственник или апартамент|Owner or apartment|Показать|Apply|Выгрузить|Export/i.test(text);
    await page.screenshot({
      path: path.join(OUT, 'legal-docs-workplace-registry-1440.png'),
      fullPage: false,
    });

    // Back to editions + terms for filled shot
    await page.getByRole('button', { name: /^Редакции$|^Revisions$/i }).click();
    await page.waitForTimeout(300);
    await clickNamed(page, [/Условия использования|Terms of use|Условия за ползване/i]);
    await page.waitForTimeout(400);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await openLegal(page);
    await page.screenshot({
      path: path.join(OUT, 'legal-docs-workplace-mobile-390.png'),
      fullPage: false,
    });
  } finally {
    await browser.close().catch(() => {});
  }

  const report = { sha, checks, at: new Date().toISOString() };
  fs.writeFileSync(path.join(OUT, 'legal-docs-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  const failed = Object.entries(checks).filter(([, v]) => !v);
  if (failed.length) {
    console.error('FAILED', failed.map(([k]) => k).join(', '));
    process.exit(1);
  }
  console.log('OK legal-docs-workplace-ux');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

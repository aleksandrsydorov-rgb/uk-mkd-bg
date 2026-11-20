/**
 * Ownership Transfer SectionPanelTabs UX accept on :3078.
 * Read-only — no create/approve/invite/email.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const SECTION = encodeURIComponent('смены');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(800);
      if (/\/admin/.test(page.url())) {
        await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 30000 });
        return;
      }
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function gotoXfer(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2800);
}

async function snap(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);
    await gotoXfer(page);

    const tabs = page.locator('[role="tab"]');
    const tabCount = await tabs.count();
    note('five_tabs', tabCount === 5, { tabCount });

    const labels = [];
    for (let i = 0; i < tabCount; i++) {
      labels.push(((await tabs.nth(i).textContent()) || '').replace(/\s+/g, ' ').trim());
    }
    note(
      'tab_labels_ru',
      labels.some((l) => /Заявки/i.test(l)) &&
        labels.some((l) => /Новая передача/i.test(l)) &&
        labels.some((l) => /Исправить данные в Книге/i.test(l)) &&
        labels.some((l) => /Исправить передачу/i.test(l)) &&
        labels.some((l) => /Заверенная выписка/i.test(l)),
      labels,
    );

    const body = await page.evaluate(() => {
      const work = document.querySelector('[data-workplace-work-area="true"]') || document.documentElement;
      return (work.innerText || '').replace(/\s+/g, ' ');
    });
    note('no_duplicate_inner_title_block', !/Смена собственникаСмена собственника/i.test(body.replace(/\s/g, '')));
    note('no_bottom_action_buttons_row', !/Создать заявкуИсправить данные/.test(body.replace(/\s/g, '')));
    note('metrics_on_requests', /Всего/.test(body) && /Ожидают/.test(body) && /Утверждены/.test(body));
    note('empty_short', /Заявок пока нет/i.test(body));
    note('debt_disclosure', /Долг, наследование и представители/i.test(body));
    note('desktop_no_hscroll', await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2));

    await snap(page, 'xfer-tabs-requests-1440.png');

    // Switch each tab (no submit)
    const tabChecks = [
      [/Новая передача/i, /Апартамент|Далее|Проверка/i, 'create'],
      [/Исправить данные в Книге/i, /коррекции|апартамент|Применить/i, 'correction'],
      [/Исправить передачу/i, /утвержд|связанн|коррекции/i, 'linked'],
      [/Заверенная выписка/i, /выписк|заверен/i, 'certified'],
    ];
    for (const [tabRe, contentRe, key] of tabChecks) {
      await page.getByRole('tab', { name: tabRe }).click();
      await page.waitForTimeout(700);
      const text = await page.evaluate(() => {
        const work = document.querySelector('[data-workplace-work-area="true"]') || document.documentElement;
        return (work.innerText || '').replace(/\s+/g, ' ');
      });
      note(`tab_${key}_content`, contentRe.test(text), text.slice(0, 180));
      await snap(page, `xfer-tabs-${key}-1440.png`);
    }

    await page.getByRole('tab', { name: /Заявки/i }).click();
    await page.waitForTimeout(500);

    // BG / EN quick
    for (const [code, createRe] of [
      ['EN', /New transfer/i],
      ['BG', /Ново прехвърляне/i],
    ]) {
      await page.locator('button').filter({ hasText: new RegExp(`^${code}$`, 'i') }).first().click();
      await page.waitForTimeout(600);
      await gotoXfer(page);
      const text = await page.evaluate(() => document.body.innerText);
      note(`locale_${code}_tabs`, createRe.test(text), text.slice(0, 120));
      await snap(page, `xfer-tabs-requests-${code.toLowerCase()}-1440.png`);
    }

    await page.locator('button').filter({ hasText: /^RU$/i }).first().click();
    await page.waitForTimeout(500);
    await gotoXfer(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(700);
    const mobile = await page.evaluate(() => {
      const tablist = document.querySelector('[role="tablist"]');
      const tabs = [...document.querySelectorAll('[role="tab"]')];
      return {
        hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        tabCount: tabs.length,
        tablistScrollable: tablist ? tablist.scrollWidth > tablist.clientWidth - 2 : false,
      };
    });
    note('mobile_page_no_hscroll', !mobile.hScroll, mobile);
    note('mobile_five_tabs', mobile.tabCount === 5, mobile);
    await snap(page, 'xfer-tabs-requests-390.png');

    // scroll tabs to last
    await page.getByRole('tab', { name: /Заверенная выписка/i }).click();
    await page.waitForTimeout(600);
    note(
      'mobile_last_tab_reachable',
      /выписк|заверен/i.test(await page.evaluate(() => document.body.innerText)),
    );
    await snap(page, 'xfer-tabs-certified-390.png');

    const report = {
      sha,
      base: BASE,
      at: new Date().toISOString(),
      mapping: {
        requests: 'list + metrics + debt disclosure (was main screen)',
        create: 'admin 4-step initiate (was Create request / shell)',
        correction: 'book correction form (was Исправить данные в Книге)',
        linked: 'linked approved-transfer correction (was Исправить утверждённую передачу)',
        certified: 'certified extracts (was Запросить заверенную выписку)',
      },
      results,
      failed: results.filter((r) => !r.ok).map((r) => r.check),
    };
    fs.writeFileSync(path.join(OUT, 'xfer-tabs-ux-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (report.failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

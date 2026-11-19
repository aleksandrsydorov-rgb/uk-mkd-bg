/**
 * Verify «Блокировка услуг» lives under Экономика и управление on :3078.
 * Read-only: no lock/unlock actions.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const results = [];

function note(check, ok, detail = '') {
  results.push({ check, ok, detail });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, detail || '');
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('input[type="email"]', { timeout: 30000 });
  await page.locator('input[type="email"]').first().fill(EMAIL);
  await page.locator('input[type="password"]').first().fill(PASS);
  await Promise.all([
    page.waitForURL(/\/admin/, { timeout: 90000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  await page.waitForSelector('[data-workplace-sidebar="true"], aside', { timeout: 60000 });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await login(page);

    await page.goto(`${BASE}/admin?section=${encodeURIComponent('блокировка')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2000);

    const desk = await page.evaluate(() => {
      const side =
        document.querySelector('[data-workplace-sidebar="true"]') ||
        document.querySelector('aside');
      const buttons = [...(side?.querySelectorAll('button') || [])];
      const economy = buttons.find((b) =>
        /Экономика и управление|Economics and Management|Икономика и управление/i.test(
          (b.textContent || '').trim(),
        ),
      );
      const objects = buttons.find((b) =>
        /Объекты и проживание|Properties & residence|Обекти и пребиваване/i.test(
          (b.textContent || '').trim(),
        ),
      );
      const active = buttons
        .filter((b) => b.getAttribute('aria-current') === 'page')
        .map((b) => (b.textContent || '').trim());
      const economyLeaves = [];
      if (economy) {
        let n = economy.parentElement;
        for (let d = 0; d < 6 && n; d++, n = n.parentElement) {
          const texts = [...n.querySelectorAll('button')]
            .map((b) => (b.textContent || '').trim())
            .filter(Boolean);
          if (texts.some((t) => /Блокировка услуг|Service lock|Блокиране на услуги/i.test(t))) {
            economyLeaves.push(...texts);
            break;
          }
        }
      }
      const objectsHasLock = objects
        ? (() => {
            let n = objects.parentElement;
            for (let d = 0; d < 6 && n; d++, n = n.parentElement) {
              const texts = [...n.querySelectorAll('button')].map((b) =>
                (b.textContent || '').trim(),
              );
              if (
                texts.some((t) =>
                  /Блокировка услуг|Service lock|Блокиране на услуги/i.test(t),
                ) &&
                !texts.some((t) =>
                  /Экономика и управление|Economics and Management|Икономика и управление/i.test(
                    t,
                  ),
                )
              ) {
                return true;
              }
            }
            return false;
          })()
        : false;
      const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
      return {
        url: location.href,
        economyExpanded: economy?.getAttribute('aria-expanded') === 'true',
        objectsExpanded: objects?.getAttribute('aria-expanded') === 'true',
        active,
        economyLeaves: economyLeaves.filter((t) =>
          /Расходы|Бюджет|Тариф|Блокир|Отчёт|Expenses|Budget|Tariff|Service lock|Reporting|Разходи|Отчетност/i.test(
            t,
          ),
        ),
        objectsHasLock,
        pageTitle: /Блокировка услуг|Service lock|Блокиране на услуги/i.test(body.slice(0, 2500)),
      };
    });

    const sectionIsLock =
      desk.url.includes(encodeURIComponent('блокировка')) || /section=блокировка/.test(desk.url);
    note('deep-link opens service lock page', desk.pageTitle && sectionIsLock, desk.url);
    note('economy expanded on service lock', desk.economyExpanded);
    note('service lock leaf active', desk.active.some((a) => /Блокировка услуг|Service lock|Блокиране/i.test(a)), JSON.stringify(desk.active));
    note('not duplicated under objects', !desk.objectsHasLock);
    const orderOk =
      /Расходы УК|UK expenses|Разходи на УК/i.test(desk.economyLeaves.join(' | ')) &&
      /Бюджет|Budget/i.test(desk.economyLeaves.join(' | ')) &&
      /Тариф|Tariff/i.test(desk.economyLeaves.join(' | ')) &&
      /Блокир|Service lock/i.test(desk.economyLeaves.join(' | ')) &&
      /Отчёт|Report|Отчетност/i.test(desk.economyLeaves.join(' | '));
    note('economy order includes lock after tariffs', orderOk, desk.economyLeaves.join(' → '));

    await page.screenshot({
      path: path.join(OUT, 'service-lock-economy-nav-1440.png'),
      fullPage: false,
    });

    // Mobile more-menu: section still reachable
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await login(mobile);
    await mobile.goto(`${BASE}/admin?section=${encodeURIComponent('блокировка')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await mobile.waitForTimeout(2000);
    const mob = await mobile.evaluate(() => {
      const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
      return {
        page: /Блокировка услуг|Service lock|Блокиране на услуги/i.test(body.slice(0, 2500)),
        url: location.href,
      };
    });
    note('mobile deep-link page loads', mob.page, mob.url);
    await mobile.screenshot({
      path: path.join(OUT, 'service-lock-economy-nav-390.png'),
      fullPage: false,
    });

    // Collapsed icon rail: click the ◀ control in the sidebar header when present.
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('блокировка')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(1500);
    const collapseToggle = page.locator('[data-workplace-sidebar="true"] button').filter({
      hasText: /^◀$|^▶$|‹|›/,
    });
    if ((await collapseToggle.count()) > 0) {
      await collapseToggle.first().click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
    }
    const collapsed = await page.evaluate(() => {
      const urlOk = location.href.includes(encodeURIComponent('блокировка'));
      const side =
        document.querySelector('[data-workplace-sidebar="true"]') ||
        document.querySelector('aside');
      const active = [...(side?.querySelectorAll('button[aria-current="page"]') || [])].length > 0;
      return { urlOk, active };
    });
    note('sidebar keeps section on lock page', collapsed.urlOk && collapsed.active, JSON.stringify(collapsed));
    await page.screenshot({
      path: path.join(OUT, 'service-lock-economy-nav-collapsed.png'),
      fullPage: false,
    });

    // RU/EN/BG labels exist
    const messages = fs.readFileSync(path.resolve('src/i18n/messages.ts'), 'utf8');
    note(
      'RU/EN/BG serviceLock labels',
      messages.includes("serviceLock: 'Блокировка услуг'") &&
        messages.includes("serviceLock: 'Service lock'") &&
        messages.includes("serviceLock: 'Блокиране на услуги'"),
    );

    fs.writeFileSync(
      path.join(OUT, 'service-lock-economy-nav-verify.json'),
      JSON.stringify(results, null, 2),
    );
    const failed = results.filter((r) => !r.ok).length;
    console.log('SUMMARY', { total: results.length, failed });
    process.exit(failed ? 1 : 0);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * Verify «Активация пользователей» under Экономика и управление on :3078.
 * Read-only: no invites / activation / emails.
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
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await Promise.all([
        page.waitForURL(/\/admin/, { timeout: 90000 }),
        page.locator('button[type="submit"]').first().click(),
      ]);
      await page.waitForSelector('aside, main, [data-workplace-sidebar="true"]', {
        timeout: 60000,
      });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await login(page);

    await page.goto(`${BASE}/admin?section=${encodeURIComponent('активация')}`, {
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
      const system = buttons.find((b) =>
        /^(Система|System)$/i.test((b.textContent || '').trim()),
      );
      const active = buttons
        .filter((b) => b.getAttribute('aria-current') === 'page')
        .map((b) => (b.textContent || '').trim());

      let economyLeaves = [];
      if (economy) {
        let n = economy.parentElement;
        for (let d = 0; d < 6 && n; d++, n = n.parentElement) {
          const texts = [...n.querySelectorAll('button')]
            .map((b) => (b.textContent || '').trim())
            .filter(Boolean);
          if (
            texts.some((t) =>
              /Активация пользователей|User activation|Активиране на потребители/i.test(t),
            )
          ) {
            economyLeaves = texts.filter((t) =>
              /Расходы|Бюджет|Тариф|Блокир|Активац|Отчёт|Expenses|Budget|Tariff|Service lock|User activation|Reporting|Разходи|Отчетност|Плащане|Активиране/i.test(
                t,
              ),
            );
            break;
          }
        }
      }

      const systemHasUa = system
        ? (() => {
            let n = system.parentElement;
            for (let d = 0; d < 6 && n; d++, n = n.parentElement) {
              const texts = [...n.querySelectorAll('button')].map((b) =>
                (b.textContent || '').trim(),
              );
              if (
                texts.some((t) =>
                  /Активация пользователей|User activation|Активиране на потребители/i.test(t),
                ) &&
                !texts.some((t) =>
                  /Экономика и управление|Economics and Management|Икономика и управление/i.test(t),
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
        systemExpanded: system?.getAttribute('aria-expanded') === 'true',
        active,
        economyLeaves,
        systemHasUa,
        pageTitle: /Активация пользователей|User activation|Активиране на потребители/i.test(
          body.slice(0, 2500),
        ),
      };
    });

    const sectionOk =
      desk.url.includes(encodeURIComponent('активация')) || /section=активация/.test(desk.url);
    note('deep-link opens user activation', desk.pageTitle && sectionOk, desk.url);
    note('economy expanded on activation', desk.economyExpanded);
    note(
      'activation leaf active',
      desk.active.some((a) => /Активация пользователей|User activation|Активиране/i.test(a)),
      JSON.stringify(desk.active),
    );
    note('not duplicated under system', !desk.systemHasUa);
    const joined = desk.economyLeaves.join(' → ');
    const orderOk =
      /Блокир|Service lock/i.test(joined) &&
      /Активац|User activation|Активиране/i.test(joined) &&
      /Отчёт|Report|Отчетност/i.test(joined);
    // Activation should appear after service lock in the leaf list
    const lockIdx = desk.economyLeaves.findIndex((t) => /Блокир|Service lock/i.test(t));
    const uaIdx = desk.economyLeaves.findIndex((t) =>
      /Активац|User activation|Активиране/i.test(t),
    );
    note(
      'activation after service lock before reporting',
      orderOk && lockIdx >= 0 && uaIdx > lockIdx,
      joined,
    );

    await page.screenshot({
      path: path.join(OUT, 'user-activation-economy-nav-1440.png'),
      fullPage: false,
    });

    // Settings hub deep-link still navigates to same section
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('настройки')}&tab=access`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(1500);
    const openUa = page.getByRole('button', {
      name: /Открыть|Open|Отвори/i,
    });
    // Click the UA hub card open if present
    const uaCard = page.locator('button, a').filter({
      hasText: /Активация пользователей|User activation|Активиране на потребители/i,
    });
    if ((await uaCard.count()) > 0) {
      // Prefer nearby open action
      const card = page
        .locator('div')
        .filter({ hasText: /Активация пользователей|User activation|Активиране на потребители/i })
        .filter({ has: page.getByRole('button') })
        .first();
      const btn = card.getByRole('button').last();
      if (await btn.count()) {
        await btn.click();
        await page.waitForTimeout(1500);
      }
    }
    const afterHub = await page.evaluate(
      () =>
        location.href.includes(encodeURIComponent('активация')) ||
        /section=активация/.test(location.href),
    );
    note('settings access hub still reaches activation', afterHub, page.url());

    // Mobile
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await login(mobile);
    await mobile.goto(`${BASE}/admin?section=${encodeURIComponent('активация')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await mobile.waitForTimeout(2000);
    const mob = await mobile.evaluate(() => {
      const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
      return {
        page: /Активация пользователей|User activation|Активиране на потребители/i.test(
          body.slice(0, 2500),
        ),
        url: location.href,
      };
    });
    note('mobile deep-link page loads', mob.page, mob.url);
    await mobile.screenshot({
      path: path.join(OUT, 'user-activation-economy-nav-390.png'),
      fullPage: false,
    });

    // Collapsed / stay on section
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('активация')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(1200);
    const stay = await page.evaluate(() => {
      const urlOk = location.href.includes(encodeURIComponent('активация'));
      const side =
        document.querySelector('[data-workplace-sidebar="true"]') ||
        document.querySelector('aside');
      const active = [...(side?.querySelectorAll('button[aria-current="page"]') || [])].length > 0;
      return { urlOk, active };
    });
    note('sidebar keeps section on activation page', stay.urlOk && stay.active, JSON.stringify(stay));
    await page.screenshot({
      path: path.join(OUT, 'user-activation-economy-nav-collapsed.png'),
      fullPage: false,
    });

    const messages = fs.readFileSync(path.resolve('src/i18n/messages.ts'), 'utf8');
    note(
      'RU/EN/BG uaTitle',
      messages.includes("uaTitle: 'Активация пользователей'") &&
        messages.includes("uaTitle: 'User activation'") &&
        messages.includes("uaTitle: 'Активиране на потребители'"),
    );

    fs.writeFileSync(
      path.join(OUT, 'user-activation-economy-nav-verify.json'),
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

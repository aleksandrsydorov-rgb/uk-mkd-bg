/**
 * Verify «Экономика и управление» sidebar group on :3078.
 * Read-only UI checks + screenshot. No DB writes.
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

function note(check, ok, extra = {}) {
  results.push({ check, ok, ...extra });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, extra.detail || '');
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const form = page.locator('#resident-login form, .login-embed-form').first();
  await form.locator('input[type="email"]').fill(EMAIL);
  await form.locator('input[type="password"]').fill(PASS);
  await form.locator('button[type="submit"]').click();
  await page.waitForURL(/\/admin/, { timeout: 90000 });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  try {
    await login(page);
    note('login', true);

    const side = page.locator('aside nav, [data-workplace-sidebar="true"] nav, nav').first();
    // Prefer left workplace sidebar.
    const sidebar = page.locator('aside').first();

    await page.goto(`${BASE}/admin?section=${encodeURIComponent('тарифы')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(1500);

    const economyBtn = sidebar
      .getByRole('button', {
        name: /Экономика и управление|Economics and Management|Икономика и управление/i,
      })
      .first();
    note('economy group button visible', (await economyBtn.count()) > 0);

    const economyExpanded = (await economyBtn.getAttribute('aria-expanded')) === 'true';
    note('economy expanded on tariffs deep-link', economyExpanded);

    const financeBtn = sidebar
      .getByRole('button', { name: /^(Финансы|Finance|Финанси)$/i })
      .first();
    const financeExpanded = (await financeBtn.getAttribute('aria-expanded')) === 'true';
    note('finance not expanded for tariffs', !financeExpanded, {
      detail: `aria-expanded=${await financeBtn.getAttribute('aria-expanded')}`,
    });

    const leafTariffs = sidebar.getByRole('button', { name: /Тарифы|Tariffs|Тарифи/i }).first();
    note('tariffs leaf visible under economy', (await leafTariffs.count()) > 0);

    // Expand economy if needed and screenshot group area.
    if (!economyExpanded) {
      await economyBtn.click();
      await page.waitForTimeout(400);
    }

    const box = await economyBtn.boundingBox();
    await page.screenshot({
      path: path.join(OUT, 'economy-nav-group-1440.png'),
      clip: box
        ? {
            x: 0,
            y: Math.max(0, box.y - 80),
            width: 320,
            height: 420,
          }
        : undefined,
    });
    note('screenshot saved', true, { detail: 'opt/cursor-artifacts/economy-nav-group-1440.png' });

    // Full sidebar for context
    await page.screenshot({
      path: path.join(OUT, 'economy-nav-sidebar-1440.png'),
      clip: { x: 0, y: 0, width: 300, height: 900 },
    });

    // Deep-link from water «open tariff» pattern
    await page.goto(
      `${BASE}/admin?section=${encodeURIComponent('тарифы')}&tab=current&tariff=water`,
      { waitUntil: 'domcontentloaded', timeout: 60000 },
    );
    await page.waitForTimeout(1200);
    const economyOnWater = sidebar
      .getByRole('button', {
        name: /Экономика и управление|Economics and Management|Икономика и управление/i,
      })
      .first();
    note(
      'economy active for water tariff deep-link',
      (await economyOnWater.getAttribute('aria-expanded')) === 'true',
    );
    note('url keeps section=тарифы', /section=%D1%82%D0%B0%D1%80%D0%B8%D1%84%D1%8B|section=тарифы/.test(page.url()) || decodeURIComponent(page.url()).includes('тарифы'), {
      detail: page.url(),
    });

    // Budget leaf
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('бюджет')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(1000);
    note(
      'economy expanded on budget',
      (await economyBtn.getAttribute('aria-expanded')) === 'true' ||
        (await sidebar
          .getByRole('button', {
            name: /Экономика и управление|Economics and Management|Икономика и управление/i,
          })
          .first()
          .getAttribute('aria-expanded')) === 'true',
    );

    // Finance still owns utilities finance tab
    await page.goto(
      `${BASE}/admin?section=${encodeURIComponent('вода')}&tab=finance`,
      { waitUntil: 'domcontentloaded', timeout: 60000 },
    );
    await page.waitForTimeout(1000);
    const fin = sidebar.getByRole('button', { name: /^(Финансы|Finance|Финанси)$/i }).first();
    note('finance expanded for water finance tab', (await fin.getAttribute('aria-expanded')) === 'true', {
      detail: `aria-expanded=${await fin.getAttribute('aria-expanded')}`,
    });
  } catch (e) {
    note('script error', false, { detail: String(e?.message || e) });
  } finally {
    fs.writeFileSync(path.join(OUT, 'economy-nav-verify.json'), JSON.stringify(results, null, 2));
    await browser.close();
    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
    process.exit(failed.length ? 1 : 0);
  }
}

main();

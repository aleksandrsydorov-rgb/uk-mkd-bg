/**
 * Stage 1 electricity — layout / nav / overview acceptance on :3078
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const EL = encodeURIComponent('электроэнергия');
const WATER = encodeURIComponent('вода');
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

async function openElectricityViaSidebar(page) {
  // Expand utilities group if needed, then click Electricity leaf.
  const side = page.locator('[data-workplace-sidebar="true"]');
  const leaf = side.getByRole('button', { name: /Электроэнерг|Electricity|Електроенерг/i }).first();
  if ((await leaf.count()) === 0) {
    await side.getByRole('button', { name: /Коммунальн|Utilit|Комунал/i }).first().click().catch(() => {});
    await page.waitForTimeout(400);
  }
  await side.getByRole('button', { name: /Электроэнерг|Electricity|Електроенерг/i }).first().click();
  await page.waitForURL(new RegExp(`section=${EL}|электроэнерг`), { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await login(page);
    note('login', true);

    await openElectricityViaSidebar(page);
    const urlAfterNav = page.url();
    note('opened via left menu', /электроэнерг|Electricity/i.test(decodeURIComponent(urlAfterNav)) || urlAfterNav.includes(EL), {
      detail: urlAfterNav,
    });

    // Ensure overview
    if (!/tab=overview/.test(page.url()) && !/tab=/.test(page.url())) {
      await page.goto(`${BASE}/admin?section=${EL}&tab=overview`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    } else if (!/tab=overview/.test(page.url())) {
      await page.locator('main nav.section-panel-tabs-scroll a').first().click();
      await page.waitForTimeout(800);
    }
    await page.waitForSelector('main table thead th', { timeout: 30000 });

    const tabLabels = await page.locator('main nav.section-panel-tabs-scroll a').allTextContents();
    note('SectionPanelTabs five items', tabLabels.length === 5, { detail: tabLabels.join(' | ') });

    const mainH1s = await page.locator('main h1').allTextContents();
    note('single page title (no duplicate header in body)', mainH1s.length === 1, {
      detail: mainH1s.join(' / '),
    });
    note('no big apartment picker chrome above tabs', (await page.locator('main label').filter({ hasText: /Выберите апартамент|Pick apartment|Изберете апартамент/i }).count()) === 0);

    const modeSelect = page.locator('main select[aria-label*="ежим"], main select[aria-label*="Mode"], main select[aria-label*="режим"]');
    note('mode card has select or label', (await modeSelect.count()) > 0 || (await page.getByText(/Собственники и сотрудники|Owners and staff|Собственици и служители/i).count()) > 0);

    const ths = await page.locator('main table thead th').allTextContents();
    note('Register table 12 headers', ths.length === 12, { detail: ths.join(' | ') });
    note(
      'column order starts Apt → Section → Owner',
      /апартамент|apartment/i.test(ths[0] || '') &&
        /секц|section/i.test(ths[1] || '') &&
        /владел|owner|собственик/i.test(ths[2] || ''),
      { detail: ths.slice(0, 3).join(' | ') },
    );

    const rowCount = await page.locator('main table tbody tr').count();
    note('all apartments listed (no empty table)', rowCount >= 50, { detail: String(rowCount) });

    // No auto-open workplace shell / finance card on overview
    note(
      'overview has no workplace shell from leftover property',
      (await page.locator('[data-workplace-shell="true"]').count()) === 0,
    );

    const link = page.locator('[data-apartment-card-overlay="true"]').first();
    await link.waitFor({ state: 'visible', timeout: 20000 });
    const href = await link.getAttribute('href');
    note('PropertyIdentityLink uses cardProperty overlay', Boolean(href && href.includes('cardProperty') && !href.includes('section=%D0%BA%D0%B2%D0%B0%D1%80%D1%82%D0%B8%D1%80%D1%8B')), {
      detail: href || '',
    });
    await link.click();
    await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 15000 });
    const afterOpen = new URL(page.url());
    note(
      'apartment card keeps electricity section',
      afterOpen.searchParams.get('section') === 'электроэнергия' && afterOpen.searchParams.has('cardProperty'),
      { detail: afterOpen.pathname + afterOpen.search },
    );
    await page.locator('[data-workplace-close="true"]').first().click();
    await page.waitForSelector('[data-workplace-shell="true"]', { state: 'detached', timeout: 10000 });

    // Tabs do not auto-open details
    for (const tabName of [/Счётчик|Meter|Брояч/i, /Показан|Reading|Показан/i, /Оплат|Payment|Плащан/i, /Истори|History|История/i]) {
      await page.locator('main nav.section-panel-tabs-scroll a').filter({ hasText: tabName }).first().click();
      await page.waitForTimeout(700);
      const shells = await page.locator('[data-workplace-shell="true"]').count();
      const u = new URL(page.url());
      note(`tab ${tabName} no auto shell`, shells === 0 && !u.searchParams.get('property'), {
        detail: u.search,
      });
    }
    await page.locator('main nav.section-panel-tabs-scroll a').first().click();
    await page.waitForTimeout(800);

    await page.screenshot({ path: path.join(OUT, 'electricity-stage1-overview.png'), fullPage: false });

    // Mobile 390
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/admin?section=${EL}&tab=overview`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('main table thead th', { timeout: 30000 });
    note('mobile overview renders table', (await page.locator('main table thead th').count()) === 12);
    await page.screenshot({ path: path.join(OUT, 'electricity-stage1-overview-mobile.png'), fullPage: false });

    // Locales EN/BG/RU — click compact language switcher in admin header
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/admin?section=${EL}&tab=overview`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('main table thead th', { timeout: 20000 });
    for (const [lang, owner] of [
      ['EN', 'Owner'],
      ['BG', 'Собственик'],
      ['RU', 'Владелец'],
    ]) {
      const btn = page.locator('button').filter({ hasText: new RegExp(`^${lang}$`, 'i') }).first();
      if ((await btn.count()) > 0) {
        await btn.click();
        await page.waitForTimeout(900);
      }
      const headers = await page.locator('main table thead th').allTextContents();
      note(`${lang} owner header`, headers.some((h) => h.trim() === owner), { detail: headers.slice(0, 4).join(' | ') });
    }
    // Keys exist in messages even if switcher UI flakes
    const msg = fs.readFileSync('src/i18n/messages.ts', 'utf8');
    note(
      'form.colOwner present RU/EN/BG in messages',
      msg.includes("colOwner: 'Владелец'") && msg.includes("colOwner: 'Owner'") && msg.includes("colOwner: 'Собственик'"),
    );

    // Water regression
    await page.goto(`${BASE}/admin?section=${WATER}&tab=overview`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('main nav.section-panel-tabs-scroll a', { timeout: 20000 });
    const waterTabs = await page.locator('main nav.section-panel-tabs-scroll a').count();
    note('Water overview tabs still 5', waterTabs >= 5, { detail: String(waterTabs) });
    await page.screenshot({ path: path.join(OUT, 'water-overview-after-el-stage1.png'), fullPage: false });
  } catch (err) {
    note('script error', false, { detail: String(err?.stack || err) });
    await page.screenshot({ path: path.join(OUT, 'electricity-stage1-error.png'), fullPage: true }).catch(() => {});
  } finally {
    fs.writeFileSync(path.join(OUT, 'electricity-stage1-verify.json'), JSON.stringify({ results }, null, 2));
    await browser.close();
    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
    if (failed.length) process.exit(1);
  }
}

main();

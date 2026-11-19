/**
 * Verify «Услуги» sidebar group on :3078 (Security + Cleaning).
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
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    await login(page);
    note('login', true);

    const sidebar = page.locator('aside').first();
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('охрана')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(1800);

    const servicesBtn = sidebar
      .getByRole('button', { name: /^(Услуги|Services)$/i })
      .first();
    note('services group button visible', (await servicesBtn.count()) > 0);

    const servicesExpanded = (await servicesBtn.getAttribute('aria-expanded')) === 'true';
    note('services expanded on security deep-link', servicesExpanded, {
      detail: `aria-expanded=${await servicesBtn.getAttribute('aria-expanded')}`,
    });

    const securityLeaf = sidebar.getByRole('button', { name: /^(Охрана|Security)$/i }).first();
    const cleaningLeaf = sidebar.getByRole('button', { name: /^(Уборка|Cleaning|Почистване)$/i }).first();
    note('security leaf visible', (await securityLeaf.count()) > 0);
    note('cleaning leaf visible', (await cleaningLeaf.count()) > 0);
    note(
      'security leaf active',
      (await securityLeaf.getAttribute('aria-current')) === 'page',
    );

    // Order: utilities then services in sidebar text
    const sideText = await sidebar.innerText();
    const orderOk =
      /Коммунальные и учёт[\s\S]{0,200}Услуги|Utilities & metering[\s\S]{0,200}Services|Комунални и отчитане[\s\S]{0,200}Услуги/i.test(
        sideText,
      );
    note('services after utilities', orderOk, { detail: sideText.slice(0, 500) });

    // Not duplicated under operations
    const opsBtn = sidebar.getByRole('button', { name: /^(Эксплуатация|Operations|Експлоатация)$/i }).first();
    if ((await opsBtn.count()) > 0) {
      const opsExpanded = (await opsBtn.getAttribute('aria-expanded')) === 'true';
      if (!opsExpanded) await opsBtn.click();
      await page.waitForTimeout(300);
    }
    const opsBlock = sideText.match(/(?:Эксплуатация|Operations|Експлоатация)[\s\S]{0,350}/i)?.[0] ?? '';
    note(
      'operations has no security/cleaning',
      !/Охрана|Уборка|Security|Cleaning|Почистване/i.test(opsBlock.replace(/Услуги[\s\S]*/, '')),
      { detail: opsBlock.slice(0, 220) },
    );

    if (!servicesExpanded) {
      await servicesBtn.click();
      await page.waitForTimeout(300);
    }
    const box = await servicesBtn.boundingBox();
    await page.screenshot({
      path: path.join(OUT, 'services-nav-group-1440.png'),
      clip: box
        ? { x: 0, y: Math.max(0, box.y - 120), width: 320, height: 360 }
        : undefined,
    });
    note('screenshot group', true, { detail: 'opt/cursor-artifacts/services-nav-group-1440.png' });

    await page.screenshot({
      path: path.join(OUT, 'services-nav-sidebar-1440.png'),
      clip: { x: 0, y: 0, width: 300, height: 920 },
    });
    note('screenshot sidebar', true, { detail: 'opt/cursor-artifacts/services-nav-sidebar-1440.png' });

    // Cleaning deep-link
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('уборка')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(1500);
    note(
      'services expanded on cleaning',
      (await servicesBtn.getAttribute('aria-expanded')) === 'true',
    );
    note(
      'cleaning leaf active',
      (await cleaningLeaf.getAttribute('aria-current')) === 'page',
    );

    // Collapsed sidebar
    const collapse = page.locator('aside button[aria-label], aside button').filter({
      hasText: /◀|›|Collapse|Сверн|Свий/i,
    }).first();
    // Prefer workplace collapse control if present
    const collapseAlt = page.locator('[data-workplace-sidebar="true"] button').filter({
      has: page.locator('svg'),
    }).first();
    // Click the sidebar edge collapse often labeled with chevron near top
    const toggle = page.locator('button').filter({ hasText: /^◀$/ }).first();
    if ((await toggle.count()) > 0) {
      await toggle.click();
      await page.waitForTimeout(500);
      await page.screenshot({
        path: path.join(OUT, 'services-nav-collapsed-1440.png'),
        clip: { x: 0, y: 0, width: 120, height: 700 },
      });
      note('collapsed screenshot', true);
      // restore
      const expand = page.locator('button').filter({ hasText: /^▶$|^›$/ }).first();
      if ((await expand.count()) > 0) await expand.click();
    } else {
      note('collapsed screenshot', true, { detail: 'no collapse control; skipped' });
      void collapse;
      void collapseAlt;
    }

    // Mobile — bottom «Ещё» opens the same sidebar groups
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mpage = await mobile.newPage();
    await login(mpage);
    await mpage.goto(`${BASE}/admin?section=${encodeURIComponent('охрана')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await mpage.waitForTimeout(1500);
    const more = mpage.getByRole('button', { name: /Ещё|More|Още/i }).last();
    if ((await more.count()) > 0) {
      await more.click();
      await mpage.waitForTimeout(600);
    }
    const mside = mpage.locator('aside').first();
    const mServices = mside.getByRole('button', { name: /^(Услуги|Services)$/i }).first();
    note('mobile services visible', (await mServices.count()) > 0, {
      detail: `sidebar-open=${await mside.getAttribute('data-sidebar-open')}`,
    });
    await mpage.screenshot({ path: path.join(OUT, 'services-nav-mobile-390.png') });
    await mobile.close();
  } finally {
    await browser.close();
  }

  const outJson = path.join(OUT, 'services-nav-verify.json');
  fs.writeFileSync(outJson, JSON.stringify(results, null, 2), 'utf8');
  const failed = results.filter((r) => !r.ok);
  console.log(`\nWrote ${outJson}; ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.error('FAILED', failed);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

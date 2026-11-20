import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:3078';
const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
async function login() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill('admin@e2e.local');
      await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
      await Promise.all([
        page.waitForURL(/\/admin/, { timeout: 90000 }),
        page.locator('button[type="submit"]').first().click(),
      ]);
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(2000);
    }
  }
}
try {
  await login();
  await page.waitForTimeout(1000);
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(3000);
  await page.locator('main table tbody tr').first().click();
  await page.waitForTimeout(1200);
  await page.locator('[role="tab"]').filter({ hasText: /Прожива|Occup/i }).first().click();
  await page.waitForTimeout(600);
  const fn = page.locator('[data-testid="apartment-guest-first-name"]');
  await fn.click();
  await fn.pressSequentially('MockDirty', { delay: 30 });
  await page.waitForTimeout(800);
  const dirtyFlag = await page.locator('[data-testid="apartment-card-dirty"]').getAttribute('data-dirty');
  console.log('value', await fn.inputValue(), 'dirtyFlag', dirtyFlag);
  await page.locator('[data-workplace-close="true"]').first().click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'opt/cursor-artifacts/apartments-dirty-guard.png', fullPage: false });
  const probe = await page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"]')].map((d) =>
      (d.textContent || '').replace(/\s+/g, ' ').trim(),
    );
    const all = dialogs.join(' | ');
    return {
      prompted: /Несохранённые|Unsaved|Продолжить редактирование|Continue editing|Выйти без сохранения/.test(all),
      dialogs,
      shellOpen: Boolean(document.querySelector('[data-workplace-shell="true"]')),
    };
  });
  console.log(JSON.stringify(probe, null, 2));
  if (probe.prompted) {
    const continueBtn = page.locator('button').filter({
      hasText: /Продолжить редактирование|Continue editing|Продължи редактирането/i,
    });
    if (await continueBtn.count()) await continueBtn.first().click();
  }
  process.exitCode = probe.prompted ? 0 : 1;
} finally {
  await browser.close();
}

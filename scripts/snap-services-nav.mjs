import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const BASE = 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const SEC = encodeURIComponent('охрана');

async function login(page) {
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
      await page.waitForTimeout(1500);
    }
  }
}

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
await login(page);
await page.goto(`${BASE}/admin?section=${SEC}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);
const side = page.locator('aside').first();
const svc = side.getByRole('button', { name: /^(Услуги|Services)$/i }).first();
if ((await svc.getAttribute('aria-expanded')) !== 'true') await svc.click();
await page.waitForTimeout(400);
await page.screenshot({
  path: path.join(OUT, 'services-nav-sidebar-1440.png'),
  clip: { x: 0, y: 0, width: 300, height: 920 },
});
const box = await svc.boundingBox();
await page.screenshot({
  path: path.join(OUT, 'services-nav-group-1440.png'),
  clip: box ? { x: 0, y: Math.max(0, box.y - 100), width: 320, height: 280 } : undefined,
});
await page.locator('button', { hasText: '◀' }).first().click();
await page.waitForTimeout(400);
await page.screenshot({
  path: path.join(OUT, 'services-nav-collapsed-1440.png'),
  clip: { x: 0, y: 0, width: 90, height: 700 },
});

const m = await browser.newContext({ viewport: { width: 390, height: 844 } });
const mp = await m.newPage();
await login(mp);
await mp.goto(`${BASE}/admin?section=${SEC}`, { waitUntil: 'domcontentloaded' });
await mp.waitForTimeout(1500);
// Mobile bottom bar "More" opens sidebar
const more = mp.getByRole('button', { name: /Ещё|More|Още|меню|Menu/i }).first();
if (await more.count()) {
  await more.click();
  await mp.waitForTimeout(600);
} else {
  await mp.evaluate(() => {
    const btns = [...document.querySelectorAll('button')];
    const hit = btns.find((b) => /ещё|more|още/i.test((b.textContent || '').trim()));
    hit?.click();
  });
  await mp.waitForTimeout(600);
}
console.log('sidebar-open', await mp.locator('aside').getAttribute('data-sidebar-open'));
const svcMobile = mp.locator('aside').getByRole('button', { name: /Услуги|Services/i });
console.log('services', await svcMobile.count());
if ((await svcMobile.count()) && (await svcMobile.first().getAttribute('aria-expanded')) !== 'true') {
  await svcMobile.first().click();
  await mp.waitForTimeout(300);
}
await mp.screenshot({ path: path.join(OUT, 'services-nav-mobile-390.png') });
await browser.close();
console.log('done');

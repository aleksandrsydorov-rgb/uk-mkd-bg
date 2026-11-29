import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:3078';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(BASE);
await page.fill('input[type=email]', 'cleaner.stand@e2e.local');
await page.fill('input[type=password]', 'Clean-Stand-3078!aA1');
await page.click('button[type=submit]');
await page.waitForTimeout(3500);
console.log('url1', page.url());
await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
console.log('url2', page.url());
const buttons = page.getByRole('button', { name: 'BG' });
const n = await buttons.count();
for (let i = 0; i < n; i++) {
  await buttons.nth(i).click({ force: true });
  await page.waitForTimeout(700);
}
const t = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
console.log(t.slice(0, 280));
await page.screenshot({ path: 'tmp-staff-final-acceptance/bg-cleaner.png', fullPage: true });
await browser.close();
const ok = /Преглед|Моите задачи/i.test(t);
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:3078';
const out = 'tmp-staff-final-acceptance';
const users = [
  [
    'accountant',
    'accountant.acl@e2e.local',
    'Acc-Acl-3078!aA1',
    '/admin',
    [/Преглед|Моите настройки|Финанси|Икономика/i],
  ],
  [
    'cleaner',
    'cleaner.stand@e2e.local',
    'Clean-Stand-3078!aA1',
    '/admin',
    [/Преглед|Моите задачи|Моите настройки/i],
  ],
  [
    'gardener',
    'gardener.stand@e2e.local',
    'Gard-Fm$Bv#ziqXL3RWngubja',
    '/admin',
    [/Преглед|Моите задачи|Мои разходи|Моите настройки/i],
  ],
  [
    'guard',
    'guard.stand@e2e.local',
    'Guard-Stand-3078!aA1',
    '/guard',
    [/смяна|Отвори|Изход|Кабинет охрана/i],
  ],
];

const browser = await chromium.launch({ headless: true });
const results = [];
for (const [key, email, pass, home, needles] of users) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', pass);
  await page.click('button[type=submit]');
  await page.waitForTimeout(2500);
  await page.goto(BASE + home, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const bg = page.getByRole('button', { name: 'BG' });
  const n = await bg.count();
  for (let i = 0; i < Math.min(n, 2); i++) {
    await bg.nth(i).click({ force: true }).catch(() => null);
    await page.waitForTimeout(600);
  }
  await page.waitForTimeout(800);
  const text = await page.locator('body').innerText();
  const ok = needles.some((r) => r.test(text));
  await page.screenshot({ path: path.join(out, `bg-${key}.png`), fullPage: true });
  results.push({ key, ok, buttons: n, sample: text.slice(0, 180).replace(/\s+/g, ' ') });
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(out, 'BG-RETEST.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);

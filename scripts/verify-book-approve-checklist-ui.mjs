/**
 * Book approve checklist i18n + area decimals + share breakdown on :3078.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(700);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('книга')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(1200);

  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    for (const tr of rows) {
      if (/Апартамент №1|Apartment #1/.test(tr.innerText) && /A\s*\/\s*1|A \/ 1/.test(tr.innerText)) {
        tr.click();
        return;
      }
    }
    for (const tr of rows) {
      if (tr.innerText.includes('№1') || /^\s*1\b/.test(tr.innerText)) {
        tr.click();
        return;
      }
    }
    rows[0]?.click();
  });
  await page.waitForTimeout(2000);

  const body = await page.locator('body').innerText();
  const rawKeyVisible = /shares_must_sum_100/.test(body);
  const localizedShare =
    /Сумма долей собственников должна быть 100%\.\s*Сейчас указано 90%/.test(body) ||
    /Owner shares must add up to 100%\.\s*Currently 90%/.test(body) ||
    /Сборът на дяловете на собствениците трябва да е 100%\.\s*Сега е посочено 90%/.test(body);
  const legacyOk =
    /Доступ сохранён|Access preserved|Достъпът е запазен/.test(body) &&
    /сохранён с прежней схемы|preserved from the previous|запазен от предишната/.test(body);
  const areaRu = /60,62\s*м²/.test(body) || /60,62\s*m²/.test(body);
  const livingRu = /46,83\s*м²/.test(body) || /46,83\s*m²/.test(body);
  const breakdown =
    /Иван Тестов:\s*50%/.test(body) &&
    (/ПППППППП\s*РРРРРРР:\s*40%/.test(body) || /ПППППППП.*40%/.test(body));
  const gapOk = /Недостаёт до 100%:\s*10%|Short of 100%:\s*10%|Липсват до 100%:\s*10%/.test(body);
  const approveDisabled = await page
    .getByRole('button', { name: /Утвердить карточку|Approve card|Утвърди картата/i })
    .isDisabled()
    .catch(() => true);

  // Click the shares issue → should open Owners and land near share fields
  const shareBtn = page.getByRole('button', {
    name: /Сумма долей собственников должна быть 100%|Owner shares must add up to 100%|Сборът на дяловете/i,
  });
  let jumpedOwners = false;
  if (await shareBtn.count()) {
    await shareBtn.first().click();
    await page.waitForTimeout(900);
    jumpedOwners =
      (await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).getAttribute('aria-selected')) ===
        'true' ||
      (await page.locator('[data-book-field="ownership_share_percent"]').count()) > 0;
  }

  const shot = path.join(OUT, 'book-approve-checklist-shares-1440.png');
  // Go back to characteristics view for the checklist shot if needed
  await page.getByRole('tab', { name: /Характеристики|Characteristics/i }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: shot, fullPage: false });

  // Scan checklist for any remaining raw-looking codes (snake_case issue keys)
  const checklistText = await page.evaluate(() => {
    const blocks = [...document.querySelectorAll('div')].filter((el) =>
      /Для утверждения заполните|Fill in for approval|За утвърждаване попълнете/.test(el.textContent || ''),
    );
    return blocks[0]?.innerText || '';
  });
  const rawCodeHits = [
    ...checklistText.matchAll(/\b[a-z]+(?:_[a-z0-9]+)+\b/g),
  ].map((m) => m[0]).filter((k) =>
    /required|must_|forbidden|invalid_|mismatch|shares_|sole_|shared_|legal_|owner_|entity_|mixed_/.test(k),
  );

  const report = {
    rawKeyVisible,
    localizedShare,
    legacyOk,
    areaRu,
    livingRu,
    breakdown,
    gapOk,
    approveDisabled,
    jumpedOwners,
    rawCodeHits: [...new Set(rawCodeHits)],
    shot,
  };
  fs.writeFileSync(path.join(OUT, 'book-approve-checklist-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();

  const ok =
    !rawKeyVisible &&
    localizedShare &&
    legacyOk &&
    areaRu &&
    livingRu &&
    breakdown &&
    gapOk &&
    approveDisabled &&
    jumpedOwners &&
    rawCodeHits.length === 0;
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

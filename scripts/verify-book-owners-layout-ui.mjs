/**
 * Property Book Owners tab layout — view/edit, sole+multi, RU/EN/BG, 1440/390.
 * No real ownership/access/mail changes (edit opened then cancelled).
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function openApt(page, n) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('книга')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(800);
  await page.evaluate((apt) => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return (
        (t.includes(`№${apt}`) || t.includes(`№ ${apt}`) || new RegExp(`№\\s*${apt}\\b`).test(t)) &&
        /A\s*\/\s*1|Секция А|Section A|Секция A/.test(t)
      );
    });
    (hit || rows[0])?.click();
  }, n);
  await page.waitForTimeout(1500);
}

async function setLang(page, code) {
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  if (await btn.count()) {
    await btn.first().click();
    await page.waitForTimeout(500);
  }
}

function analyzeOwners(body) {
  // Section titles use CSS text-transform:uppercase → innerText may be ALL CAPS.
  return {
    hasSummaryType: /Тип собственности|Ownership type|Тип собственост/i.test(body),
    hasSummaryShares: /Сумма долей|Sum of apartment ownership|Сума на дяловете/i.test(body),
    hasSummaryCount: /Собственников|^Owners$|Собственици/im.test(body) || /Собственников\s*\n\s*\d/i.test(body),
    hasOwnerData: /Данные собственника|OWNER DETAILS|Данни на собственика|ДАННЫЕ СОБСТВЕННИКА|ДАННИ НА СОБСТВЕНИКА/i.test(
      body,
    ),
    hasContacts:
      /Контакты и доступ|Contacts and access|Контакти и достъп|КОНТАКТЫ И ДОСТУП|КОНТАКТИ И ДОСТЪП/i.test(
        body,
      ),
    hasShareInApt: /Доля в апартаменте|Share in apartment|Дял в апартамента/i.test(body),
    hasVote: /Вес голоса|Vote weight|Тегло на гласа/i.test(body),
    hasIdealLine:
      /Документированные идеальные части собственника|Owner documented ideal|Документирани идеални части на собственика/i.test(
        body,
      ),
    hasAccessEmailChange:
      /Изменить email для доступа|Change access email|Промени email за достъп|Change email for access/i.test(
        body,
      ),
    hasInviteOnOwners: /Отправить приглашение|Send invitation|Изпрати покана/.test(body),
    inventedFromEmailLocal:
      /aleksandr\s+sydorov/i.test(body) && !/Ябковск|Elena|Елена|Jakbov/i.test(body),
  };
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);

  // Apt 6 — sole approved (mock visual)
  await setLang(page, 'RU');
  await openApt(page, 6);
  await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).click();
  await page.waitForTimeout(600);
  const dialog = page.locator('[role="dialog"]');
  const ownersRoot = page.locator('[data-book-field="owners"]');
  const body6 = await ownersRoot.innerText();
  const a6 = analyzeOwners(body6);
  const overflow6 = await dialog.evaluate((el) => {
    const scroller = el.querySelector('[data-card-scroll], .overflow-auto, .overflow-y-auto') || el;
    return scroller.scrollWidth > scroller.clientWidth + 2;
  });
  const shot6 = path.join(OUT, `book-owners-apt6-view-1440-${sha}.png`);
  await page.screenshot({ path: shot6, fullPage: false });

  // Edit then cancel (no save)
  const editBtn = page
    .locator('button[aria-label*="Редакт"], button[aria-label*="Edit"], button[aria-label*="Редакт"]')
    .first();
  let editOpened = false;
  if (await editBtn.count()) {
    await editBtn.click();
    await page.waitForTimeout(500);
    editOpened = true;
  }
  const body6edit = await ownersRoot.innerText();
  const editHasSections =
    /Данные собственника|OWNER DETAILS|ДАННЫЕ СОБСТВЕННИКА|Owner details|Данни/i.test(body6edit) &&
    /Контакты и доступ|КОНТАКТЫ И ДОСТУП|Contacts and access|Контакти/i.test(body6edit);
  const editLockedShare =
    /только через передачу|only through|само чрез предаване|Composition changes/i.test(body6edit) ||
    (await dialog.locator('input[data-book-field="ownership_share_percent"][readonly], input[data-book-field="ownership_share_percent"][disabled]').count()) >
      0;
  const shot6e = path.join(OUT, `book-owners-apt6-edit-1440-${sha}.png`);
  await page.screenshot({ path: shot6e, fullPage: false });
  const cancel = page.getByRole('button', { name: /Отмена|Cancel|Отказ/i });
  if (await cancel.count()) await cancel.click().catch(() => {});
  await page.waitForTimeout(400);

  // Mobile 390
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).click().catch(() => {});
  await page.waitForTimeout(400);
  const mobileOverflow = await dialog.evaluate((el) => el.scrollWidth > el.clientWidth + 4);
  const shot390 = path.join(OUT, `book-owners-apt6-view-390-${sha}.png`);
  await page.screenshot({ path: shot390, fullPage: false });

  // EN / BG
  await page.setViewportSize({ width: 1440, height: 900 });
  await setLang(page, 'EN');
  await openApt(page, 6);
  await page.getByRole('tab', { name: /Owners|Собственники|Собственици/i }).click();
  await page.waitForTimeout(500);
  const aEn = analyzeOwners(await ownersRoot.innerText());
  const shotEn = path.join(OUT, `book-owners-apt6-view-en-1440-${sha}.png`);
  await page.screenshot({ path: shotEn, fullPage: false });

  await setLang(page, 'BG');
  await openApt(page, 6);
  await page.getByRole('tab', { name: /Собственици|Owners|Собственники/i }).click();
  await page.waitForTimeout(500);
  const aBg = analyzeOwners(await ownersRoot.innerText());
  const shotBg = path.join(OUT, `book-owners-apt6-view-bg-1440-${sha}.png`);
  await page.screenshot({ path: shotBg, fullPage: false });

  // Multi-owner apt №1 (legacy) — view only, no edit/save
  await setLang(page, 'RU');
  await openApt(page, 1);
  await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).click();
  await page.waitForTimeout(600);
  const body1 = await ownersRoot.innerText();
  const ownerBlocks = await ownersRoot
    .locator('.overflow-hidden.border, [class*="overflow-hidden"]')
    .count();
  const multiNames =
    /Иван/i.test(body1) &&
    (/ППП|РРР/i.test(body1) ||
      (body1.match(/Доля в апартаменте|Share in apartment|Дял в апартамента/gi) || []).length >= 2);
  const shotMulti = path.join(OUT, `book-owners-apt1-multi-1440-${sha}.png`);
  await page.screenshot({ path: shotMulti, fullPage: false });

  // Opening owners tab must not enqueue mail (ignore tab label «Приглашения»).
  const noInviteToast = !/письм[оа].*очеред|email was queued|поставено в опашката|invitation link copied/i.test(
    body6 + body1,
  );

  const ok =
    a6.hasSummaryType &&
    a6.hasSummaryShares &&
    a6.hasOwnerData &&
    a6.hasContacts &&
    a6.hasShareInApt &&
    a6.hasVote &&
    a6.hasIdealLine &&
    a6.hasAccessEmailChange &&
    !a6.hasInviteOnOwners &&
    !a6.inventedFromEmailLocal &&
    !overflow6 &&
    !mobileOverflow &&
    editOpened &&
    editHasSections &&
    editLockedShare &&
    aEn.hasOwnerData &&
    aBg.hasOwnerData &&
    multiNames &&
    noInviteToast;

  const report = {
    ok,
    sha,
    properties_expected: 115,
    apt6: { ...a6, overflowX: overflow6, editOpened, editHasSections, editLockedShare },
    mobile390: { overflowX: mobileOverflow },
    en: aEn,
    bg: aBg,
    multiApt1: { multiNames, ownerBlocksApprox: ownerBlocks },
    noInviteToast,
    shots: {
      apt6_view_1440: path.resolve(shot6),
      apt6_edit_1440: path.resolve(shot6e),
      apt6_view_390: path.resolve(shot390),
      apt6_en: path.resolve(shotEn),
      apt6_bg: path.resolve(shotBg),
      apt1_multi: path.resolve(shotMulti),
    },
  };
  fs.writeFileSync(path.join(OUT, 'book-owners-layout-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

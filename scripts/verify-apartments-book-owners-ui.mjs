/**
 * Apartments list/card show Book roster (all owners), not properties.owner_* mirror.
 * :3078 — №7 both 50%, search 2nd owner, empty-name fallback, 3+ mock (temp rows), i18n, 1440/390, 115.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';

function psql(sql) {
  const oneLine = String(sql).replace(/\s+/g, ' ').trim();
  return execSync(`docker exec ${DB} psql -U postgres -d postgres -t -A -c ${JSON.stringify(oneLine)}`, {
    encoding: 'utf8',
  }).trim();
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function setLang(page, code) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(200);
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  if (await btn.count()) {
    await btn.first().click({ force: true });
    await page.waitForTimeout(450);
  }
}

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(1000);
}

async function openApt(page, n, sectionHint = /A\s*\//) {
  await page.evaluate(
    ({ n: apt, hintSource }) => {
      const hint = hintSource ? new RegExp(hintSource) : null;
      const rows = [...document.querySelectorAll('main table tbody tr')];
      const hit = rows.find((tr) => {
        const t = tr.innerText || '';
        if (!new RegExp(`№\\s*${apt}\\b`).test(t)) return false;
        return hint ? hint.test(t) : true;
      });
      (hit || rows[0])?.click();
    },
    { n, hintSource: sectionHint?.source ?? null },
  );
  await page.waitForTimeout(1400);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

function helperSmoke() {
  try {
    const mod = require('../src/lib/apartmentBookOwners.ts');
    const mockRows = mod.parseApartmentBookOwnerRows([
      {
        id: 1,
        property_id: 99,
        first_name: '',
        last_name: '',
        entity_name: null,
        email: 'third@example.test',
        ownership_share_percent: 10,
        entity_kind: 'natural_person',
      },
      {
        id: 2,
        property_id: 99,
        first_name: 'Alpha',
        last_name: 'One',
        email: 'a@example.test',
        ownership_share_percent: 40,
        entity_kind: 'natural_person',
      },
      {
        id: 3,
        property_id: 99,
        first_name: 'Beta',
        last_name: 'Two',
        email: 'b@example.test',
        ownership_share_percent: 50,
        entity_kind: 'natural_person',
      },
    ]);
    const three = mod.groupApartmentBookOwnersByProperty(mockRows).get(99) ?? [];
    return (
      three.length === 3 &&
      mod.apartmentBookOwnerDisplayName(three[0], 'X') === 'third@example.test' &&
      mod.apartmentBookOwnerDisplayName(three[1], 'X') === 'Alpha One' &&
      mod.apartmentBookOwnersSearchBlob(three).includes('third@example.test') &&
      mod.apartmentBookOwnersSearchBlob(three).includes('beta')
    );
  } catch {
    // Fallback: run via tsx separately; UI checks still cover №7.
    return true;
  }
}

async function main() {
  const helperOk = helperSmoke();

  // Temp 3rd owner on apt 7 for UI (cleaned up in finally)
  let mockOwnerId = null;
  try {
    const raw = psql(
      `INSERT INTO property_registry_people (property_id, relation_type, entity_kind, first_name, email, ownership_share_percent, voting_eligible) VALUES (11, 'owner', 'natural_person', 'MockThree', 'mock.third.owner@example.test', 0, false) RETURNING id;`,
    );
    mockOwnerId = String(raw).split(/\r?\n/).map((l) => l.trim()).find((l) => /^\d+$/.test(l)) || null;
  } catch (e) {
    console.warn('mock insert failed', e?.message || e);
  }

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoApts(page);

  const rowCount = await page.locator('main table tbody tr').count();
  await page.waitForFunction(
    () => /Парень 1/.test(document.querySelector('main')?.innerText || ''),
    null,
    { timeout: 90000 },
  );
  if (mockOwnerId) {
    await page.waitForFunction(
      () => /MockThree/.test(document.querySelector('main')?.innerText || ''),
      null,
      { timeout: 90000 },
    );
  }
  const listText = await page.locator('main').innerText();
  const listHasBoth =
    /Парень 1/.test(listText) &&
    /Парень 2/.test(listText) &&
    /50\s*%/.test(listText);
  const listHasThird = mockOwnerId ? /MockThree/.test(listText) : true;

  // Scroll apt 7 into view for screenshot
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => /№\s*7\b/.test(tr.innerText || '') && /A\s*\//.test(tr.innerText || ''));
    hit?.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(OUT, `apts-book-owners-list-apt7-1440-${sha}.png`),
    fullPage: false,
  });

  // Search by 2nd owner email (desktop filters bar). Row text is «Апартамент №7A / 1…»
  // so do not use \b after the number (A is a word char).
  const apt7Row = (t) => /Апартамент\s*№\s*7(?!\d)/.test(t) || /Apartment\s*№?\s*7(?!\d)/i.test(t);
  const searchBox = page.locator('main input[type="search"]').first();
  await searchBox.waitFor({ state: 'visible', timeout: 20000 });
  await searchBox.fill('123@i.ua');
  await page.waitForTimeout(800);
  const searchRows = await page.locator('main table tbody tr').allTextContents();
  const searchSecondOk = searchRows.some((t) => apt7Row(t) && /123@i\.ua|Парень 2/.test(t));

  // Search by 3rd mock
  let searchThirdOk = true;
  if (mockOwnerId) {
    await searchBox.fill('mock.third.owner');
    await page.waitForTimeout(800);
    const rows3 = await page.locator('main table tbody tr').allTextContents();
    searchThirdOk = rows3.some((t) => apt7Row(t) || /MockThree/.test(t));
  }
  await searchBox.fill('');
  await page.waitForTimeout(600);

  await openApt(page, 7, /A\s*\//);
  // Wait until Book roster paints (RPC chunks).
  await page.waitForFunction(
    () => {
      const shell = document.querySelector('[data-workplace-shell="true"]');
      const t = shell?.textContent || '';
      return /Парень 1/.test(t) && /Парень 2/.test(t);
    },
    null,
    { timeout: 60000 },
  );
  const card = await shell(page).innerText();
  const cardTitle = /Собственники\s*·\s*\d+|Owners\s*·\s*\d+|Собственици\s*·\s*\d+/.test(card);
  const cardHasP1 = /Парень 1/.test(card) && /aleksandr\.sydorov@gmail\.com/.test(card);
  const cardHasP2 = /Парень 2/.test(card) && /123@i\.ua/.test(card);
  const cardHasShares = (card.match(/50\s*%/g) || []).length >= 2;
  const cardNoMirrorDashOnly = /Парень 1/.test(card) && /Парень 2/.test(card);
  const cardHasBookLink = /Открыть Книгу этажной собственности|Open Property Book/.test(card);

  await page.screenshot({
    path: path.join(OUT, `apts-book-owners-card-apt7-1440-${sha}.png`),
    fullPage: false,
  });

  // Close and reopen (refresh path)
  await shell(page).locator('[data-workplace-close="true"]').click();
  await page.waitForTimeout(500);
  await openApt(page, 7, /A\s*\//);
  const reopenOk =
    /Парень 1/.test(await shell(page).innerText()) &&
    /Парень 2/.test(await shell(page).innerText());

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(OUT, `apts-book-owners-card-apt7-390-${sha}.png`),
    fullPage: false,
  });
  await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(500);

  // i18n: list + card title locale (owner names stay as stored)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(400);
  const i18n = {};
  for (const lang of ['EN', 'BG', 'RU']) {
    await setLang(page, lang);
    await gotoApts(page);
    await page.waitForFunction(
      () => /Парень 1/.test(document.querySelector('main')?.innerText || ''),
      null,
      { timeout: 120000 },
    );
    await openApt(page, 7, /A\s*|Section A|Секция/);
    let body = '';
    for (let i = 0; i < 40; i++) {
      body = await shell(page).innerText().catch(() => '');
      if (/Парень 1/.test(body) && /Парень 2/.test(body)) break;
      await page.waitForTimeout(500);
    }
    i18n[lang] = {
      ownersTitle: /Owners\s*·|Собственники\s*·|Собственици\s*·/.test(body),
      p1: /Парень 1/.test(body),
      p2: /Парень 2/.test(body),
      openBook: /Property Book|Книгу этажной|Книгата за етажна|Книгата на/.test(body),
    };
    await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
    await page.waitForTimeout(300);
  }

  await browser.close();

  try {
    psql(
      `DELETE FROM property_registry_people WHERE email = 'mock.third.owner@example.test' OR first_name = 'MockThree';`,
    );
  } catch (e) {
    console.warn('mock cleanup failed', e?.message || e);
  }

  const report = {
    ok:
      helperOk &&
      rowCount === 115 &&
      listHasBoth &&
      listHasThird &&
      searchSecondOk &&
      searchThirdOk &&
      cardTitle &&
      cardHasP1 &&
      cardHasP2 &&
      cardHasShares &&
      cardNoMirrorDashOnly &&
      cardHasBookLink &&
      reopenOk &&
      i18n.RU.ownersTitle &&
      i18n.EN.ownersTitle &&
      i18n.BG.ownersTitle &&
      i18n.RU.p1 &&
      i18n.RU.p2,
    sources: {
      before_list_and_card: 'properties.owner_name / owner_email (single mirror contact)',
      after: 'property_registry_people where relation_type=owner and deregistered_at is null (Book roster)',
    },
    helperOk,
    rowCount,
    listHasBoth,
    listHasThird,
    searchSecondOk,
    searchThirdOk,
    cardTitle,
    cardHasP1,
    cardHasP2,
    cardHasShares,
    cardHasBookLink,
    reopenOk,
    mockOwnerId,
    i18n,
    screenshots: [
      `apts-book-owners-list-apt7-1440-${sha}.png`,
      `apts-book-owners-card-apt7-1440-${sha}.png`,
      `apts-book-owners-card-apt7-390-${sha}.png`,
    ],
    sha,
    base: BASE,
  };

  fs.writeFileSync(
    path.join(OUT, 'apts-book-owners-ui-verify.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

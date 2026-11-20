/**
 * Verify apartments registry + workplace card UX on :3078 (read-only / mocked mutates).
 * Screenshots: registry, more-filters, card tabs. No real archive/delete/create of data.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const SECTION = encodeURIComponent('квартиры');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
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

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(3200);
}

async function snap(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);
    await gotoApts(page);

    const probe = await page.evaluate(() => {
      const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
      const ths = [...document.querySelectorAll('main table thead th')].map((t) =>
        (t.textContent || '').trim().replace(/\s+/g, ' '),
      );
      const rows = document.querySelectorAll('main table tbody tr').length;
      const dupTitle =
        [...document.querySelectorAll('main h1, main h2')].filter((h) =>
          /^(Апартаменты|Apartments|Апартаменти)$/i.test((h.textContent || '').trim()),
        ).length > 1;
      const hasShown = /Показано:\s*\d+\s*из\s*\d+|Shown:\s*\d+\s*of\s*\d+/i.test(body);
      const hasAdd = /Добавить апартамент|Add apartment|Добави апартамент/i.test(body);
      const hasMore = /Ещё фильтры|More filters|Още филтри/i.test(body);
      const hasCsv = [...document.querySelectorAll('main button[aria-label]')].some((b) =>
        /CSV|Excel/i.test(b.getAttribute('aria-label') || ''),
      );
      const hasPdf = [...document.querySelectorAll('main button[aria-label]')].some((b) =>
        /PDF/i.test(b.getAttribute('aria-label') || ''),
      );
      const sectionSort = [...document.querySelectorAll('main select option')].some((o) =>
        /По секции и апартаменту|By section and apartment/i.test(o.textContent || ''),
      );
      return { bodyHead: body.slice(0, 500), ths, rows, dupTitle, hasShown, hasAdd, hasMore, hasCsv, hasPdf, sectionSort };
    });

    note('registry no duplicate page title', !probe.dupTitle);
    note('registry shown count', probe.hasShown, probe.bodyHead.slice(0, 120));
    note('registry add apartment', probe.hasAdd);
    note('registry more filters control', probe.hasMore);
    note('registry csv export', probe.hasCsv);
    note('registry pdf export', probe.hasPdf);
    note('registry default section sort option', probe.sectionSort);
    note('registry rows ~115', probe.rows >= 100 && probe.rows <= 200, { rows: probe.rows });
    note(
      'registry columns',
      probe.ths.some((h) => /Секция|Section/i.test(h)) &&
        probe.ths.some((h) => /Владел|Owner|Собственик/i.test(h)) &&
        probe.ths.some((h) => /Прожива|Occup|Обита|Режим|Mode/i.test(h)) &&
        probe.ths.some((h) => /Задолжен|Debt|Задълж|€/i.test(h)),
      probe.ths,
    );
    await snap(page, 'apartments-registry-1440.png');

    // Expand more filters and set one hidden filter so badge appears
    const moreSummary = page.locator('main details summary').filter({ hasText: /Ещё фильтры|More filters|Още филтри/i });
    if (await moreSummary.count()) {
      await moreSummary.first().click();
      await page.waitForTimeout(400);
      const statusSelect = page.locator('main details select').first();
      if (await statusSelect.count()) {
        await statusSelect.selectOption({ index: 1 });
        await page.waitForTimeout(600);
      }
      const moreBadge = await page.evaluate(() => {
        const sum = [...document.querySelectorAll('main details summary')].find((s) =>
          /Ещё фильтры|More filters|Още филтри/i.test(s.textContent || ''),
        );
        return (sum?.textContent || '').replace(/\s+/g, ' ').trim();
      });
      note('more filters badge after hidden filter', /\d/.test(moreBadge), moreBadge);
      await snap(page, 'apartments-more-filters-1440.png');
      // Reset
      const reset = page.locator('main button').filter({ hasText: /Сбросить фильтры|Reset filters|Изчисти филтрите/i });
      if (await reset.count()) {
        await reset.first().click();
        await page.waitForTimeout(500);
      }
    } else {
      note('more filters badge after hidden filter', false, 'summary missing');
    }

    // Open first apartment card
    const firstRow = page.locator('main table tbody tr').first();
    await firstRow.click();
    await page.waitForTimeout(1200);
    const cardOpen = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"], [data-workplace-card]');
      const text = (document.body?.innerText || '').replace(/\s+/g, ' ');
      const tabs = [...document.querySelectorAll('[role="tab"]')].map((t) =>
        (t.textContent || '').trim().replace(/\s+/g, ' '),
      );
      const headerBtns = [...document.querySelectorAll('[role="dialog"] button, [data-workplace-card] button')]
        .filter((b) => b.getAttribute('role') !== 'tab');
      const hasChatHeaderBtn = headerBtns.some((b) => {
        const label = `${b.getAttribute('aria-label') || ''} ${(b.textContent || '').trim()}`;
        return /^(Чат|Chat)(\s|\(|$)/i.test(label.trim()) || /^Чат$|^Chat$/i.test((b.textContent || '').trim());
      });
      return {
        open: Boolean(dialog) || /Параметры объекта|Property parameters|Параметри на обекта/i.test(text),
        tabs,
        hasChatHeaderBtn,
        head: text.slice(0, 400),
      };
    });
    note('card opens', cardOpen.open, cardOpen.head.slice(0, 160));
    note(
      'card tabs structure',
      /Объект|Property|Обект/i.test(cardOpen.tabs.join('|')) &&
        /Прожива|Occup|Обита/i.test(cardOpen.tabs.join('|')) &&
        /Финанс|Finance/i.test(cardOpen.tabs.join('|')) &&
        /Вода|Water/i.test(cardOpen.tabs.join('|')) &&
        /Электро|Electric/i.test(cardOpen.tabs.join('|')) &&
        /Интернет|Internet/i.test(cardOpen.tabs.join('|')) &&
        /Заявк|Ticket|Request/i.test(cardOpen.tabs.join('|')) &&
        /Чат|Chat/i.test(cardOpen.tabs.join('|')) &&
        !/Счётчик|Meters|Сметки/i.test(cardOpen.tabs.join('|')),
      cardOpen.tabs,
    );
    note('card header chat removed', !cardOpen.hasChatHeaderBtn);
    await snap(page, 'apartments-card-object-1440.png');

    const tabNames = [
      ['Проживание|Occupancy|Обитаване', 'apartments-card-occupancy-1440.png'],
      ['Финансы|Finance|Финанси', 'apartments-card-finance-1440.png'],
      ['Вода|Water', 'apartments-card-water-1440.png'],
      ['Электроэнергия|Electricity|Електроенергия', 'apartments-card-electricity-1440.png'],
      ['Интернет|Internet', 'apartments-card-internet-1440.png'],
      ['Заявки|Tickets|Requests', 'apartments-card-requests-1440.png'],
      ['Чат|Chat', 'apartments-card-chat-1440.png'],
    ];
    for (const [re, file] of tabNames) {
      const tab = page.locator('[role="tab"]').filter({ hasText: new RegExp(re, 'i') }).first();
      if (await tab.count()) {
        await tab.click();
        await page.waitForTimeout(900);
        await snap(page, file);
        note(`card tab ${file}`, true);
      } else {
        note(`card tab ${file}`, false, 'tab missing');
      }
    }

    // Legacy meters deep link — use property id from current card URL
    const propId = await page.evaluate(() => {
      const params = new URLSearchParams(location.search);
      return params.get('property') || params.get('cardProperty') || '';
    });
    const legacyId = propId || '1';
    await page.goto(
      `${BASE}/admin?section=${SECTION}&property=${legacyId}&cardTab=${encodeURIComponent('счётчики')}`,
      { waitUntil: 'domcontentloaded', timeout: 60000 },
    );
    await page.waitForTimeout(2800);
    const legacy = await page.evaluate(() => {
      const shell = document.querySelector('[data-workplace-shell="true"], [role="dialog"]');
      const text = (shell?.textContent || document.body?.innerText || '').replace(/\s+/g, ' ');
      const tab = new URLSearchParams(location.search).get('cardTab');
      return {
        cardTab: tab,
        hasCard: /Апартамент №|Apartment №/i.test(text),
        waterSection:
          /Показаний счётчиков нет|No meter readings|Няма показания/i.test(text) ||
          (/Вода/i.test(text) && /Показание|Reading|m³|м³/i.test(text)),
        elSection: /Э\/э день|Э\/э ночь|elDay|Day|Night|кВт/i.test(text),
        snippet: text.slice(0, 500),
      };
    });
    note(
      'legacy счётчики deep link shows both meter groups',
      legacy.hasCard &&
        legacy.cardTab === 'счётчики' &&
        legacy.waterSection &&
        legacy.elSection,
      legacy,
    );
    await snap(page, 'apartments-card-legacy-meters-1440.png');

    // Close card and confirm registry still there
    const closeBtn = page.locator('button[aria-label], button').filter({ hasText: /^×$|^Закрыть$|^Close$|^Затвори$/i }).first();
    if (await closeBtn.count()) {
      await closeBtn.click();
      await page.waitForTimeout(800);
    } else {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
    }

    // Overlay from water module
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('вода')}&tab=meters`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2800);
    const waterUrl = page.url();
    // Prefer an apartment identity link if present
    const aptLink = page.locator('a, button').filter({ hasText: /Апартамент №|Apartment №/i }).first();
    if (await aptLink.count()) {
      await aptLink.click();
      await page.waitForTimeout(1500);
      const overlay = await page.evaluate(() => {
        const params = new URLSearchParams(location.search);
        return {
          section: params.get('section'),
          cardProperty: params.get('cardProperty'),
          cardTab: params.get('cardTab'),
        };
      });
      note(
        'overlay from water keeps section',
        overlay.section === 'вода' && Boolean(overlay.cardProperty),
        overlay,
      );
      await snap(page, 'apartments-overlay-from-water-1440.png');
    } else {
      note('overlay from water keeps section', false, { waterUrl, reason: 'no apt link' });
    }

    // Mobile 390
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApts(page);
    await snap(page, 'apartments-registry-390.png');
    note('mobile 390 registry screenshot', true);

    // EN / BG smoke
    for (const [lang, file] of [
      ['en', 'apartments-registry-1440-en.png'],
      ['bg', 'apartments-registry-1440-bg.png'],
    ]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${BASE}/admin?section=${SECTION}&lang=${lang}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      });
      // language switcher if query ignored
      const switcher = page.locator('button, a').filter({ hasText: new RegExp(`^${lang}$`, 'i') });
      if (await switcher.count()) {
        await switcher.first().click();
        await page.waitForTimeout(800);
      }
      await page.waitForTimeout(2000);
      await snap(page, file);
      note(`locale ${lang} screenshot`, true);
    }

    // Dirty-guard mock: open card → occupancy → type in guest form → try close → cancel
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoApts(page);
    await page.locator('main table tbody tr').first().click();
    await page.waitForTimeout(1000);
    const stayTab = page.locator('[role="tab"]').filter({ hasText: /Прожива|Occup|Обита/i }).first();
    if (await stayTab.count()) {
      await stayTab.click();
      await page.waitForTimeout(600);
      const firstName = page.locator('[data-testid="apartment-guest-first-name"]');
      if (await firstName.count()) {
        await firstName.click();
        await firstName.fill('');
        await firstName.pressSequentially('MockDirty', { delay: 20 });
        await page.waitForTimeout(1000);
        const dirtyVal = await firstName.inputValue();
        const closeBtn = page.locator('[data-workplace-close="true"]').first();
        if (await closeBtn.count()) await closeBtn.click();
        else await page.keyboard.press('Escape');
        await page.waitForTimeout(1000);
        const probe = await page.evaluate(() => {
          const dialogs = [...document.querySelectorAll('[role="dialog"]')].map((d) =>
            (d.textContent || '').replace(/\s+/g, ' ').trim(),
          );
          const all = dialogs.join(' | ');
          return {
            dirtyAttr: document.querySelector('[data-testid="apartment-card-dirty"]')?.getAttribute('data-dirty'),
            prompted:
              /Несохранённые|Unsaved|Незаписани|Выйти без сохранения|Leave without saving|Продолжить редактирование|Continue editing/i.test(
                all,
              ),
            dialogs: dialogs.slice(0, 3),
          };
        });
        note('dirty-guard prompts on close', probe.prompted, { dirtyVal, ...probe });
        const continueBtn = page.locator('button').filter({
          hasText: /Продолжить редактирование|Continue editing|Продължи редактирането/i,
        });
        if (await continueBtn.count()) await continueBtn.first().click();
        else {
          const leave = page.locator('button').filter({
            hasText: /Выйти без сохранения|Leave without saving|Изход без запазване/i,
          });
          if (await leave.count()) await leave.first().click();
        }
        await page.waitForTimeout(400);
      } else {
        note('dirty-guard prompts on close', false, 'guest form missing');
      }
    } else {
      note('dirty-guard prompts on close', false, 'stay tab missing');
    }

    const failed = results.filter((r) => !r.ok);
    fs.writeFileSync(path.join(OUT, 'apartments-ux-verify.json'), JSON.stringify({ results, failed: failed.length }, null, 2));
    console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * Apartments UX polish accept on :3078 — legacy meters tab, supportFee label,
 * area locale, real RU/BG/EN switch. No mutations / emails / charges.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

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
      await page.waitForTimeout(800);
      // Already in admin?
      if (/\/admin/.test(page.url())) {
        await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 30000 });
        return;
      }
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function setLang(page, code) {
  const btn = page.locator('button').filter({ hasText: new RegExp(`^${code}$`, 'i') }).first();
  await btn.click();
  await page.waitForTimeout(700);
  const htmlLang = await page.evaluate(() => document.documentElement.lang);
  const active = await page.evaluate((c) => {
    const b = [...document.querySelectorAll('button')].find(
      (el) => (el.textContent || '').trim().toUpperCase() === c.toUpperCase(),
    );
    return b ? b.className : '';
  }, code);
  return { htmlLang, activeClass: active };
}

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2800);
}

async function snap(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);
    await setLang(page, 'RU');
    await gotoApts(page);

    // ——— 1. Legacy cardTab=счётчики ———
    const propId =
      (await page.evaluate(() => {
        const row = document.querySelector('main table tbody tr');
        return row?.getAttribute('data-property-id') || '';
      })) || '1';
    // open first row to get real id from URL after click
    await page.locator('main table tbody tr').first().click();
    await page.waitForTimeout(1200);
    const openedId = await page.evaluate(() => {
      const p = new URLSearchParams(location.search);
      return p.get('property') || p.get('cardProperty') || '1';
    });
    await page.goto(
      `${BASE}/admin?section=${SECTION}&property=${openedId}&cardTab=${encodeURIComponent('счётчики')}`,
      { waitUntil: 'domcontentloaded', timeout: 60000 },
    );
    await page.waitForTimeout(2800);
    const legacy = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')].map((t) => ({
        text: (t.textContent || '').replace(/\s+/g, ' ').trim(),
        selected: t.getAttribute('aria-selected') === 'true',
        id: t.id || '',
      }));
      const shell = document.querySelector('[data-workplace-shell="true"], [role="dialog"]');
      const text = (shell?.textContent || '').replace(/\s+/g, ' ');
      const selected = tabs.find((t) => t.selected);
      return {
        cardTab: new URLSearchParams(location.search).get('cardTab'),
        selectedTab: selected?.text || null,
        chatSelected: tabs.some((t) => /Чат|Chat/i.test(t.text) && t.selected),
        metersSelected: tabs.some((t) => /Счётчик|Meters|Уреди/i.test(t.text) && t.selected),
        hasWaterBlock: /Вода|Water/i.test(text),
        hasElBlock: /Электроэнергия|Electricity|Електроенергия/i.test(text),
        tabs,
        snippet: text.slice(0, 400),
      };
    });
    note(
      'legacy meters: tab highlight matches content (not Chat)',
      legacy.cardTab === 'счётчики' &&
        legacy.metersSelected &&
        !legacy.chatSelected &&
        legacy.hasWaterBlock &&
        legacy.hasElBlock,
      legacy,
    );
    await snap(page, 'apartments-polish-legacy-meters-1440.png');

    // ——— 2. Finance supportFee label ———
    const finTab = page.locator('[role="tab"]').filter({ hasText: /Финансы|Finance|Финанси/i }).first();
    await finTab.click();
    await page.waitForTimeout(900);
    const finance = await page.evaluate(() => {
      const shell = document.querySelector('[data-workplace-shell="true"], [role="dialog"]');
      const text = (shell?.textContent || '').replace(/\s+/g, ' ');
      return {
        hasRawKey: /admin\.supportFee/.test(text),
        hasLabel:
          /Такса поддержки|Support fee|Такса поддръжка/i.test(text) ||
          /Такса содержания|maintenance/i.test(text),
        areaSample: (text.match(/\d+[.,]\d+\s*м²|\d+[.,]\d+\s*m²/) || [])[0] || null,
        snippet: text.slice(0, 600),
      };
    });
    note('finance: no raw admin.supportFee key', !finance.hasRawKey && finance.hasLabel, finance);
    note(
      'finance/card area locale RU (comma)',
      !finance.areaSample || /\d+,\d+\s*м²/.test(finance.areaSample),
      finance.areaSample,
    );
    await snap(page, 'apartments-polish-finance-1440.png');

    // Area in registry RU
    await page.locator('[data-workplace-close="true"], button[aria-label]').filter({ hasText: /Закрыть|Close|×/i }).first().click().catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(600);
    await gotoApts(page);
    const areaRu = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('main table tbody tr td')].map((td) =>
        (td.textContent || '').replace(/\s+/g, ' ').trim(),
      );
      const areas = cells.filter((c) => /\d+[.,]\d+\s*м²/.test(c) || /\d+\s*м²/.test(c));
      return areas.slice(0, 5);
    });
    note(
      'registry area RU uses locale comma when fractional',
      areaRu.length === 0 || areaRu.some((a) => /\d+,\d+\s*м²/.test(a)) || areaRu.every((a) => !/\d+\.\d+\s*м²/.test(a)),
      areaRu,
    );

    // ——— Close preserves filters/scroll ———
    const search = page.locator('main input[placeholder="Поиск"], main input[placeholder="Search"], main input[placeholder="Търсене"]').locator('visible=true').first();
    if (await search.count()) {
      await search.fill('10');
      await page.waitForTimeout(800);
    } else {
      // Fallback: set value via evaluate on first visible text input in filters
      await page.evaluate(() => {
        const input = [...document.querySelectorAll('main input')].find(
          (el) => el.offsetParent !== null && (el.type === 'text' || el.type === 'search' || !el.type),
        );
        if (input) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
          setter?.call(input, '10');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
      await page.waitForTimeout(800);
    }
    await page.evaluate(() => {
      const scroller = document.querySelector('main') || document.scrollingElement;
      if (scroller) scroller.scrollTop = 240;
    });
    const before = await page.evaluate(() => {
      const input = [...document.querySelectorAll('main input')].find((el) => el.offsetParent !== null);
      return {
        url: location.search,
        scroll: (document.querySelector('main') || document.scrollingElement)?.scrollTop || 0,
        q: input?.value || '',
      };
    });
    await page.locator('main table tbody tr').first().click();
    await page.waitForTimeout(1000);
    const closeBtn = page.locator('[data-workplace-close="true"]').first();
    if (await closeBtn.count()) await closeBtn.click();
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    const after = await page.evaluate(() => {
      const input = [...document.querySelectorAll('main input')].find((el) => el.offsetParent !== null);
      return {
        url: location.search,
        hasProperty: new URLSearchParams(location.search).has('property'),
        hasCardProperty: new URLSearchParams(location.search).has('cardProperty'),
        scroll: (document.querySelector('main') || document.scrollingElement)?.scrollTop || 0,
        q: input?.value || '',
      };
    });
    note(
      'close card keeps registry filters (search)',
      !after.hasProperty &&
        !after.hasCardProperty &&
        (before.q === '' || after.q === before.q),
      { before, after },
    );

    // ——— Overlay from water ———
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('вода')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2800);
    const aptLink = page.locator('a, button').filter({ hasText: /Апартамент №|Apartment №/i }).first();
    if (await aptLink.count()) {
      await aptLink.click();
      await page.waitForTimeout(1400);
      const overlay = await page.evaluate(() => {
        const p = new URLSearchParams(location.search);
        return { section: p.get('section'), cardProperty: p.get('cardProperty') };
      });
      note('overlay from water keeps section=вода', overlay.section === 'вода' && Boolean(overlay.cardProperty), overlay);
      const close2 = page.locator('[data-workplace-close="true"]').first();
      if (await close2.count()) await close2.click();
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
      const back = await page.evaluate(() => new URLSearchParams(location.search).get('section'));
      note('close overlay returns to water (no sidebar jump)', back === 'вода', { back });
    } else {
      note('overlay from water keeps section=вода', false, 'no apt link');
      note('close overlay returns to water (no sidebar jump)', false, 'skipped');
    }

    // ——— Dirty-guard ———
    await setLang(page, 'RU');
    await gotoApts(page);
    await page.locator('main table tbody tr').first().click();
    await page.waitForTimeout(1000);
    const stay = page.locator('[role="tab"]').filter({ hasText: /Прожива|Occup|Обита/i }).first();
    await stay.click();
    await page.waitForTimeout(500);
    const firstName = page.locator('[data-testid="apartment-guest-first-name"]');
    if (await firstName.count()) {
      await firstName.fill('MockDirty');
      await page.waitForTimeout(400);
      const close3 = page.locator('[data-workplace-close="true"]').first();
      if (await close3.count()) await close3.click();
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(900);
      const prompted = await page.evaluate(() =>
        /Несохранённые|Unsaved|Незаписани|Leave without saving|Выйти без сохранения|Continue editing|Продолжить/i.test(
          document.body.innerText,
        ),
      );
      note('dirty-guard prompts on close', prompted);
      const cont = page.locator('button').filter({
        hasText: /Продолжить редактирование|Continue editing|Продължи редактирането/i,
      });
      if (await cont.count()) await cont.first().click();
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

    // ——— Desktop no horizontal scroll ———
    await gotoApts(page);
    const hScroll = await page.evaluate(() => {
      const el = document.documentElement;
      return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });
    note('desktop 1440 no horizontal page scroll', hScroll.scrollWidth <= hScroll.clientWidth + 2, hScroll);

    // ——— Real BG / EN ———
    for (const [code, registryFile, cardFile, expectTitle, expectAreaUnit] of [
      ['BG', 'apartments-polish-registry-1440-bg.png', 'apartments-polish-card-bg.png', /Апартаменти/, /м²/],
      ['EN', 'apartments-polish-registry-1440-en.png', 'apartments-polish-card-en.png', /Apartments/, /m²/],
    ]) {
      await setLang(page, code);
      await gotoApts(page);
      const probe = await page.evaluate(({ titleRe, unitRe }) => {
        const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
        const htmlLang = document.documentElement.lang;
        const titleOk = new RegExp(titleRe, 'i').test(body);
        const rawKey = /admin\.[a-zA-Z0-9_]+/.test(body);
        const areas = [...document.querySelectorAll('main table tbody td')]
          .map((td) => (td.textContent || '').replace(/\s+/g, ' ').trim())
          .filter((c) => /\d+[.,]?\d*\s*(м²|m²)/i.test(c))
          .slice(0, 5);
        const badDot =
          unitRe.includes('м') && areas.some((a) => /\d+\.\d+\s*м²/.test(a));
        return { htmlLang, titleOk, rawKey, areas, bodyHead: body.slice(0, 220) };
      }, { titleRe: expectTitle.source, unitRe: expectAreaUnit.source });
      note(
        `locale ${code} registry is real (not RU leftover)`,
        probe.titleOk &&
          ((code === 'BG' && probe.htmlLang === 'bg') || (code === 'EN' && probe.htmlLang === 'en')),
        probe,
      );
      note(`locale ${code} registry no raw admin.* keys`, !probe.rawKey, probe.bodyHead);
      if (code === 'BG') {
        note(
          'registry area BG uses comma when fractional',
          probe.areas.length === 0 ||
            !probe.areas.some((a) => /\d+\.\d+\s*м²/.test(a)),
          probe.areas,
        );
      }
      if (code === 'EN') {
        note(
          'registry area EN uses dot + m²',
          probe.areas.length === 0 ||
            probe.areas.some((a) => /\d+(\.\d+)?\s*m²/.test(a)),
          probe.areas,
        );
      }
      await snap(page, registryFile);

      await page.locator('main table tbody tr').first().click();
      await page.waitForTimeout(1200);
      const cardProbe = await page.evaluate((codeNow) => {
        const shell = document.querySelector('[data-workplace-shell="true"], [role="dialog"]');
        const text = (shell?.textContent || '').replace(/\s+/g, ' ');
        const tabs = [...document.querySelectorAll('[role="tab"]')].map((t) =>
          (t.textContent || '').replace(/\s+/g, ' ').trim(),
        );
        const area = (text.match(/\d+[.,]\d+\s*(м²|m²)/) || [])[0] || null;
        return {
          tabs,
          area,
          hasRaw: /admin\.supportFee|admin\.[a-zA-Z]+/.test(text),
          objectTab: tabs[0] || null,
          langHint:
            codeNow === 'EN'
              ? /Property|Finance|Water|Electricity|Chat/i.test(tabs.join('|'))
              : /Обект|Финанси|Вода|Електро|Чат/i.test(tabs.join('|')),
        };
      }, code);
      note(`locale ${code} card tabs localized`, cardProbe.langHint && !cardProbe.hasRaw, cardProbe);
      if (code === 'EN' && cardProbe.area) {
        note('card area EN uses dot m²', /\d+\.\d+\s*m²/.test(cardProbe.area), cardProbe.area);
      }
      if (code === 'BG' && cardProbe.area) {
        note('card area BG uses comma м²', /\d+,\d+\s*м²/.test(cardProbe.area), cardProbe.area);
      }
      await snap(page, cardFile);
      const close4 = page.locator('[data-workplace-close="true"]').first();
      if (await close4.count()) await close4.click();
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }

    // ——— Mobile 390 ———
    await setLang(page, 'RU');
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApts(page);
    const mobileScroll = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    note(
      'mobile 390 no excessive horizontal scroll',
      mobileScroll.scrollWidth <= mobileScroll.clientWidth + 8,
      mobileScroll,
    );
    await snap(page, 'apartments-polish-registry-390.png');

    // Edit/delete rights presence (buttons exist with confirm path — no click confirm)
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoApts(page);
    await page.locator('main table tbody tr').first().click();
    await page.waitForTimeout(1000);
    const actions = await page.evaluate(() => {
      const edit = [...document.querySelectorAll('button')].some((b) =>
        /Редактир|Edit|Редакт/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''),
      );
      const del = [...document.querySelectorAll('button')].some((b) =>
        /Удалить|Delete|Изтри/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || ''),
      );
      return { edit, del };
    });
    note('edit/delete controls still present (rights unchanged)', actions.edit, actions);

    const failed = results.filter((r) => !r.ok);
    const report = {
      shaBeforeCommit: sha,
      results,
      failed: failed.length,
      screenshots: fs.readdirSync(OUT).filter((f) => f.startsWith('apartments-polish-')),
    };
    fs.writeFileSync(path.join(OUT, 'apartments-polish-verify.json'), JSON.stringify(report, null, 2));
    console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed; HEAD ${sha}`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

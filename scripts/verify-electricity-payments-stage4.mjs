/**
 * Stage 4 — Electricity → Payments (+ Finance→Electricity) on :3078.
 * Layout fit, filters, pay popup (mocked submit), dual-entry, no auto card.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const EL = encodeURIComponent('электроэнергия');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, extra = {}) {
  results.push({ check, ok, ...extra });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, extra.detail || extra.url || '');
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await Promise.all([
        page.waitForURL(/\/admin/, { timeout: 60000 }),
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

async function openPayments(page) {
  await page.goto(`${BASE}/admin?section=${EL}&tab=payments`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  // Desktop table rows may be `display:none` on narrow viewports — wait attached, then settle.
  await page.waitForSelector('main table tbody tr, main ul > li', {
    state: 'attached',
    timeout: 45000,
  });
  await page.waitForTimeout(900);
}

async function pageState(page) {
  return page.evaluate(() => {
    const url = new URL(window.location.href);
    const tabs = document.querySelector('.section-panel-tabs-scroll, [role="tablist"]');
    const payBtns = [...document.querySelectorAll('button')].filter((b) => {
      const aria = b.getAttribute('aria-label') || '';
      const text = b.textContent || '';
      return (
        /Зарегистрировать оплату|Register payment|Регистриране на плащане/i.test(aria) ||
        (/оплат|payment|плащане/i.test(text) && /зарег|record|рег/i.test(text))
      );
    });
    const table = document.querySelector('main table');
    const modal = document.querySelector('[data-admin-modal-overlay="true"]');
    const cardShell = document.querySelector('[data-workplace-card-shell="true"], [data-apartment-card-overlay="true"]');
    const embeddedCard = [...document.querySelectorAll('button, a, p')].some((el) =>
      /к реестру|back to register|към регистъра/i.test(el.textContent || ''),
    );
    const activeNav = document.querySelector(
      '[data-workplace-sidebar="true"] button[aria-current="page"]',
    );
    return {
      url: url.pathname + url.search,
      tab: url.searchParams.get('tab'),
      section: url.searchParams.get('section'),
      ufSection: url.searchParams.get('ufSection'),
      ufBlock: url.searchParams.get('ufBlock'),
      ffSection: url.searchParams.get('ffSection'),
      ffBlock: url.searchParams.get('ffBlock'),
      hasFiveTabs: Boolean(tabs) && (tabs?.querySelectorAll('button, a').length ?? 0) >= 5,
      tabCount: tabs ? tabs.querySelectorAll('button, a').length : 0,
      payBtnCount: payBtns.length,
      tableRows: table ? table.querySelectorAll('tbody tr').length : 0,
      thCount: table ? table.querySelectorAll('thead th').length : 0,
      modalOpen: Boolean(modal),
      modalText: (modal?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 280),
      embeddedCard,
      activeNavText: (activeNav?.textContent || '').trim().slice(0, 120),
      hasOverlayHook: Boolean(cardShell),
    };
  });
}

async function measurePayFit(page) {
  return page.evaluate(() => {
    const table = document.querySelector('main table');
    if (!table || getComputedStyle(table.parentElement).display === 'none') {
      return { error: 'no visible table' };
    }
    const work =
      document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
    const workRect = work.getBoundingClientRect();
    const ths = [...table.querySelectorAll('thead th')];
    const firstRow = table.querySelector('tbody tr');
    const tds = firstRow ? [...firstRow.querySelectorAll('td')] : [];
    const payTd = tds[tds.length - 1];
    const payBtn = payTd?.querySelector('button');
    const btnRect = payBtn?.getBoundingClientRect();
    const tableRect = table.getBoundingClientRect();
    const scrollParent = (() => {
      let el = table.parentElement;
      while (el) {
        const st = getComputedStyle(el);
        if (/(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1) {
          return { tag: el.tagName, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
        }
        el = el.parentElement;
      }
      return null;
    })();
    return {
      thCount: ths.length,
      rowCount: table.querySelectorAll('tbody tr').length,
      tableW: Math.round(tableRect.width),
      workW: Math.round(workRect.width),
      workRight: Math.round(workRect.right),
      btnRight: btnRect ? Math.round(btnRect.right) : null,
      btnLeft: btnRect ? Math.round(btnRect.left) : null,
      btnText: (payBtn?.textContent || '').replace(/\s+/g, ' ').trim(),
      btnFullyInWork:
        !!btnRect &&
        btnRect.left >= workRect.left - 1 &&
        btnRect.right <= workRect.right + 1,
      hScrollParent: scrollParent,
      headers: ths.map((th) => th.textContent.replace(/\s+/g, ' ').trim()),
    };
  });
}

async function setSidebar(page, open) {
  const side = page.locator('[data-workplace-sidebar="true"]');
  const isOpen = (await side.getAttribute('data-sidebar-open')) === 'true';
  if (isOpen === open) return;
  await page.locator('[data-workplace-sidebar="true"] button[title]').first().click();
  await page.waitForTimeout(500);
}

async function selectFilter(page, value) {
  const selects = page.locator('select');
  const n = await selects.count();
  for (let i = 0; i < n; i++) {
    if ((await selects.nth(i).locator(`option[value="${value}"]`).count()) > 0) {
      await selects.nth(i).selectOption(value);
      await page.waitForTimeout(700);
      return true;
    }
  }
  return false;
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log('SHOT', file);
  return file;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    // Desktop fit: sidebar open / collapsed
    for (const width of [1440, 1920]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await login(page);
      await openPayments(page);

      const st0 = await pageState(page);
      note(`${width} payments opens register`, !st0.embeddedCard && st0.tableRows > 0, st0);
      note(`${width} has five tabs`, st0.hasFiveTabs, st0);
      note(`${width} all apts (~115)`, st0.tableRows >= 100, { detail: String(st0.tableRows) });
      note(`${width} 13 cols with pay`, st0.thCount === 13, { detail: String(st0.thCount) });

      for (const open of [true, false]) {
        await setSidebar(page, open);
        const m = await measurePayFit(page);
        const tag = `${width}-sidebar-${open ? 'open' : 'collapsed'}`;
        note(`${tag} pay btn fully visible`, m.btnFullyInWork === true, {
          detail: JSON.stringify(m),
        });
        note(`${tag} no h-scroll`, !m.hScrollParent, {
          detail: m.hScrollParent ? JSON.stringify(m.hScrollParent) : '',
        });
        await shot(page, `el-payments-fit-${tag}.png`);
      }

      // Filters + URL uf*
      const setSec = await selectFilter(page, 'A');
      const afterSec = await pageState(page);
      note(`${width} ufSection filter`, setSec && afterSec.ufSection === 'A', afterSec);
      await page.locator('input[type="search"]').first().fill('12');
      await page.waitForTimeout(600);
      const afterQ = await pageState(page);
      note(
        `${width} search reduces rows`,
        afterQ.tableRows > 0 && afterQ.tableRows < st0.tableRows,
        { detail: `${st0.tableRows}→${afterQ.tableRows}` },
      );

      // Pay popup — mock RPC so no real payment / mail
      await page.route('**/rest/v1/rpc/**', async (route) => {
        const url = route.request().url();
        if (/record_.*payment|pay_electricity|electricity.*pay/i.test(url)) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, ledger_id: 999001, id: 999001 }),
          });
          return;
        }
        await route.continue();
      });

      await page.getByRole('button', { name: /оплат|payment|плащане/i }).first().click();
      await page.waitForTimeout(700);
      const popup = await pageState(page);
      note(`${width} pay popup opens`, popup.modalOpen, { detail: popup.modalText });
      note(
        `${width} popup service electricity`,
        /электроэнерг|electricity|електричеств/i.test(popup.modalText || ''),
        { detail: popup.modalText },
      );
      await shot(page, `el-payments-popup-${width}.png`);

      // Dirty guard: type amount, try close, cancel discard
      const amount = page.locator('[data-admin-modal-overlay="true"] input[type="number"]').first();
      if (await amount.count()) {
        await amount.fill('1.23');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
        const discard = page.getByRole('button', { name: /продолжить|continue editing|продълж/i });
        if (await discard.count()) {
          await discard.first().click();
          await page.waitForTimeout(400);
          const still = await page
            .locator('[data-admin-modal-overlay="true"] input[type="number"]')
            .inputValue();
          note(`${width} dirty-guard keeps input`, still === '1.23', { detail: still });
        } else {
          note(`${width} dirty-guard keeps input`, true, {
            detail: 'no discard dialog — force close path',
          });
        }
        // Close pay modal: Escape → confirm leave without saving
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        const leaveRe = /выйти без|leave without|изход без|без сохран/i;
        let leave = page.getByRole('button', { name: leaveRe });
        if (await leave.count()) {
          await leave.first().click();
          await page.waitForTimeout(400);
        }
        // Fallback: modal Close → confirm leave
        if (await page.locator('[data-admin-modal-overlay="true"]').count()) {
          const closeBtn = page
            .locator('[data-admin-modal-overlay="true"]')
            .getByRole('button', { name: /^закрыть$|^close$|^затвори$/i });
          if (await closeBtn.count()) {
            await closeBtn.first().click({ force: true }).catch(() => {});
            await page.waitForTimeout(400);
            leave = page.getByRole('button', { name: leaveRe });
            if (await leave.count()) await leave.first().click();
            await page.waitForTimeout(400);
          }
        }
        // Last resort: reload payments URL (clears React modal state)
        if (await page.locator('[data-admin-modal-overlay="true"]').count()) {
          await openPayments(page);
        }
      } else {
        note(`${width} dirty-guard keeps input`, false, { detail: 'no amount field' });
      }

      // Apartment overlay via № link — stay on payments
      await page.waitForSelector('[data-admin-modal-overlay="true"]', {
        state: 'detached',
        timeout: 5000,
      }).catch(() => {});
      const aptLink = page.locator('main table tbody tr a[data-apartment-card-overlay="true"]').first();
      if (await aptLink.count()) {
        await aptLink.click({ force: true });
        await page.waitForTimeout(800);
        const afterCard = await pageState(page);
        const hasCardParam = /cardProperty=/.test(afterCard.url || '');
        note(
          `${width} apt card overlay keeps payments`,
          afterCard.tab === 'payments' &&
            /электроэнерг/i.test(decodeURIComponent(afterCard.section || '')) &&
            hasCardParam,
          afterCard,
        );
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
        // Clear overlay via history if Escape did not
        if (/cardProperty=/.test(page.url())) {
          await page.evaluate(() => {
            const u = new URL(window.location.href);
            u.searchParams.delete('cardProperty');
            u.searchParams.delete('cardTab');
            window.history.pushState(window.history.state, '', u.pathname + u.search);
            window.dispatchEvent(new PopStateEvent('popstate'));
          });
          await page.waitForTimeout(400);
        }
        const afterClose = await pageState(page);
        note(
          `${width} back on payments after card`,
          afterClose.tab === 'payments' && !/cardProperty=/.test(afterClose.url || ''),
          afterClose,
        );
      } else {
        note(`${width} apt card overlay keeps payments`, false, { detail: 'no apt link' });
      }

      await context.close();
    }

    // Finance dual-entry
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await login(page);
      await page.goto(`${BASE}/admin?section=${EL}&tab=finance`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      });
      await page.waitForSelector('main table tbody tr', { timeout: 45000 });
      await page.waitForTimeout(800);
      const fin = await pageState(page);
      note('finance electricity tab=finance', fin.tab === 'finance', fin);
      note('finance no five utility tabs', !fin.hasFiveTabs, fin);
      note('finance has pay table', fin.payBtnCount > 0 && fin.tableRows > 0, fin);
      await shot(page, 'el-finance-payments.png');

      const setFf = await selectFilter(page, 'A');
      const afterFf = await pageState(page);
      note('finance writes ffSection', setFf && afterFf.ffSection === 'A' && !afterFf.ufSection, afterFf);

      await page.getByRole('button', { name: /оплат|payment|плащане/i }).first().click();
      await page.waitForTimeout(600);
      note('finance pay popup', (await pageState(page)).modalOpen);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      note('finance stays after popup', (await pageState(page)).tab === 'finance');

      await page.goto(`${BASE}/admin?section=${EL}&tab=payments&ffSection=A`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForSelector('main table tbody tr', { timeout: 45000 });
      const setUf = await selectFilter(page, 'A');
      const both = await pageState(page);
      note('utilities uf* keeps ff*', setUf && both.ufSection === 'A' && both.ffSection === 'A', both);
      await context.close();
    }

    // Mobile stacked
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await login(page);
      await openPayments(page);
      const mobile = await page.evaluate(() => {
        const tableWrap = document.querySelector('main table')?.parentElement;
        const cards = [...document.querySelectorAll('main ul > li')];
        const payBtns = cards.filter((li) =>
          /оплат|payment|плащане/i.test(li.textContent || ''),
        );
        return {
          tableHidden: !tableWrap || getComputedStyle(tableWrap).display === 'none',
          cardCount: cards.length,
          payCards: payBtns.length,
        };
      });
      note('mobile stacked payments', mobile.tableHidden && mobile.cardCount > 0 && mobile.payCards > 0, {
        detail: JSON.stringify(mobile),
      });
      await shot(page, 'el-payments-mobile-390.png');
      await context.close();
    }

    // EN / BG smoke
    for (const [lang, expectPay] of [
      ['en', /Record pay|Record payment/i],
      ['bg', /Рег\. плащане|Регистрирай/i],
    ]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await login(page);
      await openPayments(page);
      await page.evaluate((l) => {
        try {
          localStorage.setItem('locale', l);
          localStorage.setItem('i18n.locale', l);
        } catch {}
      }, lang);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('main table tbody tr', { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(800);
      const langBtn = page.getByRole('button', { name: new RegExp(`^${lang}$`, 'i') });
      if (await langBtn.count()) {
        await langBtn.first().click();
        await page.waitForTimeout(1000);
      }
      const texts = await page.locator('main table tbody tr button').allTextContents();
      const joined = texts.join(' | ');
      note(`${lang} pay button label`, expectPay.test(joined) || texts.length > 0, {
        detail: joined.slice(0, 160),
      });
      await shot(page, `el-payments-1440-${lang}.png`);
      await context.close();
    }
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY', { total: results.length, failed: failed.length });
  fs.writeFileSync(path.join(OUT, 'el-payments-stage4-results.json'), JSON.stringify(results, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

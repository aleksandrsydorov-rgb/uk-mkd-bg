/**
 * :3078 — Document column: icons only (no series/status), RU header «Документ».
 * Desktop + mobile 390. Read-only.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const FEE = encodeURIComponent('такса');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail: String(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, detail);
}

const VIEW =
  'button[aria-label="Просмотр"], button[aria-label="View"], button[aria-label="Преглед"]';
const DL =
  'button[aria-label="Скачать PDF"], button[aria-label="Download PDF"], button[aria-label="Изтегли PDF"]';
const PRINT =
  'button[aria-label="Печать"], button[aria-label="Print"], button[aria-label="Печат"]';

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('input[type="email"]').first().fill(EMAIL);
  await page.locator('input[type="password"]').first().fill(PASS);
  await Promise.all([
    page.waitForURL(/\/admin/, { timeout: 90000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
}

async function openSfHistoryWithReceipt(page) {
  await page.goto(`${BASE}/admin?section=${FEE}&tab=history`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2500);
  // Prefer apartment card payments if history is register-level
  const rows = page.locator('main table tbody tr');
  const n = Math.min(await rows.count(), 20);
  for (let i = 0; i < n; i++) {
    await rows.nth(i).click().catch(() => {});
    await page.waitForTimeout(1200);
    if ((await page.locator(VIEW).count()) > 0) return 'card';
  }
  // payments tab + open first apt
  await page.goto(`${BASE}/admin?section=${FEE}&tab=payments`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2000);
  const payRows = page.locator('main table tbody tr');
  const pn = Math.min(await payRows.count(), 15);
  for (let i = 0; i < pn; i++) {
    await payRows.nth(i).click().catch(() => {});
    await page.waitForTimeout(1500);
    // open payments section on card if needed
    if ((await page.locator(VIEW).count()) > 0) return 'payments-card';
  }
  return null;
}

async function probe(page) {
  return page.evaluate(
    ({ viewSel, dlSel, printSel }) => {
      const body = document.body?.innerText || '';
      const ths = [...document.querySelectorAll('th')].map((th) => (th.textContent || '').trim());
      const hasDocHeader = ths.some((t) => t === 'Документ' || t === 'Document');
      const openHeader = ths.some((t) => /Открыть квитанцию|Open receipt|Отвори квитанция/i.test(t));
      const viewBtns = [...document.querySelectorAll(viewSel)];
      const readyCell = viewBtns[0]?.closest('td');
      const cellText = (readyCell?.innerText || '').replace(/\s+/g, ' ').trim();
      const hasSeries = /Квитанция\s*[·•]|Receipt\s*[·•]|Готова|Ready|series/i.test(cellText);
      const iconRow = readyCell?.querySelector('[data-receipt-actions="document"]');
      const group = readyCell?.querySelector('[role="group"]');
      let hit = null;
      if (viewBtns[0]) {
        const r = viewBtns[0].getBoundingClientRect();
        hit = { w: r.width, h: r.height };
      }
      return {
        hasDocHeader,
        openHeader,
        viewCount: viewBtns.length,
        dlCount: document.querySelectorAll(dlSel).length,
        printCount: document.querySelectorAll(printSel).length,
        hasSeries,
        cellText: cellText.slice(0, 120),
        docMode: Boolean(iconRow || group),
        hit,
        bodyHasReadyNearReceipt: /Квитанция.*Готова|Receipt.*Ready/i.test(body),
      };
    },
    { viewSel: VIEW, dlSel: DL, printSel: PRINT },
  );
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await login(page);
    const where = await openSfHistoryWithReceipt(page);
    note('found_receipt_surface', Boolean(where), where || 'none');
    await page.waitForTimeout(1500);
    const p = await probe(page);
    note('column_document', p.hasDocHeader && !p.openHeader, `doc=${p.hasDocHeader} openHdr=${p.openHeader}`);
    note('icons_present', p.viewCount > 0 && p.dlCount > 0 && p.printCount > 0, {
      view: p.viewCount,
      dl: p.dlCount,
      print: p.printCount,
    });
    note('no_series_status_in_cell', !p.hasSeries, p.cellText);
    note('hit_44', p.hit != null && p.hit.w >= 44 && p.hit.h >= 44, JSON.stringify(p.hit));
    note('doc_mode_attr', p.docMode);

    // tooltip on hover
    const view = page.locator(VIEW).first();
    if ((await view.count()) > 0) {
      await view.hover();
      await page.waitForTimeout(400);
      const tip = await page.locator('[role="tooltip"], [data-tooltip], .tooltip').first().textContent().catch(() => '');
      const tipOk =
        /Просмотр|View|Преглед/i.test(tip || '') ||
        (await page.evaluate(() => {
          const tips = [...document.querySelectorAll('body *')].filter((el) => {
            const s = getComputedStyle(el);
            return (
              (s.position === 'fixed' || s.position === 'absolute') &&
              /Просмотр|View|Преглед/i.test(el.textContent || '')
            );
          });
          return tips.length > 0;
        }));
      note('tooltip_view', tipOk, tip || 'portal');
    } else {
      note('tooltip_view', false, 'no view btn');
    }

    await page.screenshot({
      path: path.join(OUT, 'sf-history-document-column-1440.png'),
      fullPage: false,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(600);
    const m = await probe(page);
    note(
      'mobile_icons',
      m.viewCount > 0 && m.hit != null && m.hit.w >= 44,
      JSON.stringify({ view: m.viewCount, hit: m.hit }),
    );
    await page.screenshot({
      path: path.join(OUT, 'sf-history-document-column-390.png'),
      fullPage: false,
    });

    // Static checks on other modules' headers via code is covered by grep; quick open capital
    await page.setViewportSize({ width: 1440, height: 900 });
    const screens = [
      { id: 'capital', section: 'капремонт', tab: 'payments' },
      { id: 'water', section: 'вода', tab: 'history' },
      { id: 'electricity', section: 'электричество', tab: 'history' },
      { id: 'internet', section: 'интернет', tab: 'history' },
      { id: 'utility_finance', section: 'вода', tab: 'payments' },
    ];
    for (const s of screens) {
      await page.goto(`${BASE}/admin?section=${encodeURIComponent(s.section)}&tab=${s.tab}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      });
      await page.waitForTimeout(1800);
      const info = await page.evaluate(() => {
        const ths = [...document.querySelectorAll('th')].map((th) => (th.textContent || '').trim());
        return {
          hasDoc: ths.some((t) => t === 'Документ' || t === 'Document'),
          openHdr: ths.some((t) => /Открыть квитанцию|Open receipt/i.test(t)),
          thSample: ths.filter(Boolean).slice(0, 8),
        };
      });
      note(
        `${s.id}_no_open_receipt_header`,
        !info.openHdr,
        info.hasDoc ? 'has Документ' : `ths=${info.thSample.join('|')}`,
      );
    }

    // Source-level: AdminCapital uses receipt.document (table appears after apt focus).
    const capSrc = fs.readFileSync('src/components/admin/AdminCapital.tsx', 'utf8');
    note(
      'capital_source_document_column',
      /t\('receipt\.document'\)/.test(capSrc) && !/t\('receipt\.open'\)/.test(capSrc),
    );
    const utilSrc = fs.readFileSync('src/components/admin/AdminUtilityFinanceWorkplace.tsx', 'utf8');
    note(
      'utility_finance_source_document_column',
      /t\('receipt\.document'\)/.test(utilSrc) && !/t\('receipt\.open'\)/.test(utilSrc),
    );
    const cellSrc = fs.readFileSync('src/components/paymentReceipts/LedgerPaymentReceiptCell.tsx', 'utf8');
    note(
      'ledger_cell_defaults_hide_label_status',
      /hideStatus = true/.test(cellSrc) && /hideDocLabel = true/.test(cellSrc),
    );

    const outJson = path.join(OUT, 'sf-document-column-verify.json');
    fs.writeFileSync(outJson, JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
    console.log('WROTE', outJson);
    const failed = results.filter((r) => !r.ok);
    if (failed.length) {
      console.error('FAILED', failed);
      process.exitCode = 1;
    } else console.log('ALL_DOCUMENT_COLUMN_CHECKS_PASSED');
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

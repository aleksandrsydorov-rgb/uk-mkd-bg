import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const EMAIL = process.env.BOOK_ADMIN_EMAIL || 'admin@e2e.local';
const PASS = process.env.BOOK_ADMIN_PASS || 'AcceptNotify-3078!';
const OUT_DIR = path.resolve('screenshots/property-book-registry');
fs.mkdirSync(OUT_DIR, { recursive: true });

function parseLabel(text) {
  // e.g. "№1 А/1" or "Апарт. 1" + section cell separately
  const m = String(text).replace(/\s+/g, ' ').trim();
  return m;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const rpcPayloads = [];

  page.on('response', async (res) => {
    try {
      const url = res.url();
      if (!url.includes('admin_list_property_book')) return;
      const json = await res.json().catch(() => null);
      rpcPayloads.push(json);
    } catch {
      /* ignore */
    }
  });

  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type=email]', EMAIL);
  await page.fill('input[type=password]', PASS);
  await Promise.all([
    page.waitForURL(/\/admin/),
    page.click('button[type=submit]'),
  ]);
  await page.waitForTimeout(1200);

  await page.goto(`${BASE}/admin?section=${encodeURIComponent('книга')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { timeout: 45000 });
  await page.waitForTimeout(2000);

  const rows = await page.evaluate(() => {
    return [...document.querySelectorAll('main table tbody tr')].map((tr) => {
      const cells = [...tr.querySelectorAll('td')].map((td) =>
        td.innerText.replace(/\s+/g, ' ').trim(),
      );
      return {
        apt: cells[0] || '',
        sectionBlock: cells[1] || '',
        floor: cells[2] || '',
        ownershipType: cells[3] || '',
        owners: cells[4] || '',
        status: cells[5] || '',
      };
    });
  });

  const shot = path.join(OUT_DIR, 'registry-list.png');
  await page.screenshot({ path: shot, fullPage: false });

  // Section boundaries: first/last per section code (left of /)
  const bySection = new Map();
  for (const r of rows) {
    const sec = (r.sectionBlock.split('/')[0] || '').trim() || '?';
    if (!bySection.has(sec)) bySection.set(sec, []);
    bySection.get(sec).push(r);
  }

  const sectionEdges = [...bySection.entries()].map(([sec, list]) => ({
    section: sec,
    count: list.length,
    first: `${list[0].apt} ${list[0].sectionBlock}`,
    last: `${list[list.length - 1].apt} ${list[list.length - 1].sectionBlock}`,
    has2: list.some((r) => /\b2\b/.test(r.apt) || r.apt.includes('№2') || r.apt.endsWith(' 2')),
    has10: list.some((r) => /\b10\b/.test(r.apt) || r.apt.includes('№10')),
    aptSequenceSample: list.slice(0, 8).map((r) => `${r.apt}|${r.sectionBlock}`),
    aptSequenceTail: list.slice(-3).map((r) => `${r.apt}|${r.sectionBlock}`),
  }));

  // Natural order check inside first section: extract numbers
  function aptNum(label) {
    const m = String(label).match(/(\d+)/);
    return m ? Number(m[1]) : NaN;
  }
  const firstSecRows = bySection.values().next().value || [];
  const nums = firstSecRows.map((r) => aptNum(r.apt)).filter((n) => Number.isFinite(n));
  let naturalOk = true;
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] < nums[i - 1]) {
      naturalOk = false;
      break;
    }
  }
  // specifically 2 before 10
  const i2 = nums.indexOf(2);
  const i10 = nums.indexOf(10);
  const twoBeforeTen = i2 === -1 || i10 === -1 || i2 < i10;

  // Section order: A then Б then В (using same rank idea via compare)
  const sectionOrder = [...bySection.keys()];

  // ownership_type from RPC
  let rpcRows = [];
  for (const payload of rpcPayloads) {
    if (Array.isArray(payload)) rpcRows = payload;
    else if (payload && Array.isArray(payload.data)) rpcRows = payload.data;
  }
  const ownershipSample = rpcRows.slice(0, 15).map((r) => ({
    apt: r.apartment_number,
    section: r.section_code,
    block: r.block_code,
    ownership_type: r.ownership_type ?? null,
    owner_count: r.owner_count,
  }));
  const nullOwnership = rpcRows.filter(
    (r) => r.ownership_type == null || String(r.ownership_type).trim() === '',
  ).length;
  const withOwnership = rpcRows.length - nullOwnership;

  const uiDashTypeWithOwners = rows.filter(
    (r) => r.ownershipType === '—' && !r.owners.startsWith('—') && r.owners !== '',
  ).length;

  const report = {
    base: BASE,
    rowCount: rows.length,
    first12: rows.slice(0, 12),
    last6: rows.slice(-6),
    sectionOrder,
    sectionEdges,
    naturalOkInFirstSection: naturalOk,
    twoBeforeTenInFirstSection: twoBeforeTen,
    rpcRowCount: rpcRows.length,
    ownership_type_in_rpc: { withValue: withOwnership, nullOrEmpty: nullOwnership },
    ownershipSample,
    uiDashTypeWithOwners,
    ownersLabelSample: rows.slice(0, 8).map((r) => r.owners),
    screenshot: shot,
  };

  const reportPath = path.join(OUT_DIR, 'verify-report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

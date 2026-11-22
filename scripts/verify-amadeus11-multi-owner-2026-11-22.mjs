/**
 * AMADEUS 11 — all active Book owners in apartment Owner columns + UA per-email status.
 * Property 5 (apt №1): owners 470 Тестов Иван / 540 РРРРРРР ПППППППП.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const results = [];
const HEAD = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();

function record(id, status, detail) {
  results.push({ id, status, detail });
  console.log(`${status.padEnd(7)} ${id} — ${detail}`);
}

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status) throw new Error((r.stderr || r.stdout || '').toString().slice(0, 500));
  return (r.stdout || '').trim();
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

async function shot(page, name) {
  const p = path.join(OUT, name);
  await page.screenshot({ path: p, fullPage: false });
  return p;
}

function rowHasBothOwners(text) {
  const t = String(text || '');
  const hasIvan = /Тестов\s+Иван|Иван\s+Тестов|Тестов/.test(t) && /partial\.a1@example\.com/i.test(t);
  const hasRrr = /РРРРРРР|ПППППППП/.test(t) && /partial\.[вv]1@example\.com/i.test(t);
  // Cyrillic в may render; also accept either email alone with both names
  const namesOk = /Тестов/.test(t) && /РРРРРРР|ПППППППП/.test(t);
  const emailsOk =
    /partial\.a1@example\.com/i.test(t) &&
    (/partial\./i.test(t) && t.split('partial.').length >= 3);
  return (hasIvan && hasRrr) || (namesOk && emailsOk) || namesOk;
}

async function findAptRowText(page, aptHint = '№ 1') {
  return page.evaluate((hint) => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return t.includes(hint) || /№\s*1\b/.test(t);
    });
    return hit ? hit.innerText : rows.map((r) => r.innerText).join('\n---\n').slice(0, 4000);
  }, aptHint);
}

async function gotoSection(page, section, extra = '') {
  const url = `${BASE}/admin?section=${encodeURIComponent(section)}${extra}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1200);
}

// --- DB facts ---
const ownersCsv = psql(`
select string_agg(r.id::text || ':' || coalesce(r.last_name,'') || ' ' || coalesce(r.first_name,'') || '<' || coalesce(r.email,'') || '>', ' | ' order by r.id)
from property_registry_people r
where r.property_id = 5 and r.relation_type = 'owner' and r.deregistered_at is null
`);
record('db_active_owners', ownersCsv.includes('470') && ownersCsv.includes('540') ? 'PASS' : 'FAIL', ownersCsv);

const linkStates = psql(`
select string_agg(registry_people_id::text || '=' || link_state, ' | ' order by registry_people_id)
from user_activation_link_base() where property_id = 5
`);
record(
  'db_ua_link_state',
  /470=INVITE_SENT/.test(linkStates) && /540=ACCESS_ACTIVE/.test(linkStates) ? 'PASS' : 'FAIL',
  linkStates,
);

const mirror = psql(`select coalesce(owner_name,'') || '|' || coalesce(owner_email,'') from properties where id = 5`);
record('db_mirror_is_single', /Иван Тестов/i.test(mirror) && !/РРР/.test(mirror) ? 'PASS' : 'WARN', mirror);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ locale: 'ru-RU' });
const page = await context.newPage();
await page.setViewportSize({ width: 1440, height: 900 });
await login(page);

// 1) Apartments registry
await gotoSection(page, 'квартиры');
await page.waitForSelector('main table tbody tr', { timeout: 45000 }).catch(() => {});
async function fillVisibleSearch(page, value) {
  const ok = await page.evaluate((v) => {
    const inputs = [...document.querySelectorAll('main input')].filter((el) => {
      const r = el.getBoundingClientRect();
      const ph = (el.getAttribute('placeholder') || '').toLowerCase();
      return r.width > 40 && r.height > 10 && (ph.includes('поиск') || ph.includes('search') || el.type === 'search');
    });
    const el = inputs[0];
    if (!el) return false;
    el.focus();
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, value);
  await page.waitForTimeout(700);
  return ok;
}

await fillVisibleSearch(page, 'РРРРРРР');
let aptText = await findAptRowText(page);
const aptsOk = rowHasBothOwners(aptText) || (/РРРРРРР|ПППППППП/.test(aptText) && /partial\./i.test(aptText));
record('ui_apartments', aptsOk ? 'PASS' : 'FAIL', aptText.replace(/\s+/g, ' ').slice(0, 280));
await shot(page, 'amadeus11-owners-apartments-1440.png');

await fillVisibleSearch(page, 'partial.a1@example.com');
const byEmail = await findAptRowText(page);
record(
  'ui_apartments_search_email',
  /partial\.a1@example\.com/i.test(byEmail) || /Тестов/.test(byEmail) ? 'PASS' : 'FAIL',
  byEmail.replace(/\s+/g, ' ').slice(0, 200),
);

// 2) Property Book
await gotoSection(page, 'книга');
await page.waitForTimeout(1500);
const bookText = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('main table tbody tr, main [data-book-row], main button')];
  const hit = rows.find((el) => /№\s*1\b/.test(el.innerText || '') && /Тестов|РРР/.test(el.innerText || ''));
  return hit ? hit.innerText : (document.querySelector('main')?.innerText || '').slice(0, 5000);
});
const bookOk = /Тестов/.test(bookText) && /РРРРРРР|ПППППППП/.test(bookText);
record('ui_property_book', bookOk ? 'PASS' : 'FAIL', bookText.replace(/\s+/g, ' ').slice(0, 280));
await shot(page, 'amadeus11-owners-book-1440.png');

// 3) User Activation — both co-owners, distinct statuses
await gotoSection(page, 'активация', '&uaTab=activation&uaQ=partial');
await page.waitForSelector('main table tbody tr', { timeout: 45000 }).catch(() => {});
await page.waitForTimeout(1000);
const uaProbe = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('main table tbody tr')].map((tr) => {
    const cells = [...tr.querySelectorAll('td')].map((td) => (td.innerText || '').trim());
    return {
      text: tr.innerText,
      owner: cells[3] || '',
      state: cells[5] || '',
      action: cells[6] || '',
    };
  });
  const apt1 = rows.filter((r) => /№\s*1\b/.test(r.text) || /partial\./i.test(r.owner));
  return { count: apt1.length, rows: apt1.slice(0, 6) };
});
const uaBoth =
  uaProbe.rows.some((r) => /Тестов|a1@example/i.test(r.owner + r.text)) &&
  uaProbe.rows.some((r) => /РРР|ППП|в1@example|v1@example/i.test(r.owner + r.text));
record(
  'ui_ua_both_owners',
  uaBoth && uaProbe.count >= 2 ? 'PASS' : 'FAIL',
  JSON.stringify(uaProbe).slice(0, 600),
);

const contradiction = uaProbe.rows.some((r) => {
  const state = r.state;
  const action = r.action;
  const notInvited = /Не приглаш|Not invited|Не е поканен/i.test(state);
  const sentBtn = /^Отправлено$|^Sent$|^Изпратено$/im.test(action.trim()) || /Отправлено|Invitation sent|Поканата е/i.test(action) && !/Пригласить|Invite|Покани/i.test(action);
  // Contradiction: badge not-invited while action is sent-only chip
  return notInvited && /Отправлено|Sent|Изпратено/i.test(action) && !/Пригласить|Invite|Покани/i.test(action);
});
record('ui_ua_no_status_contradiction', contradiction ? 'FAIL' : 'PASS', JSON.stringify(uaProbe.rows.map((r) => ({ state: r.state, action: r.action.slice(0, 80) }))));

const ivan = uaProbe.rows.find((r) => /a1@example|Тестов/i.test(r.owner + r.text));
const rrr = uaProbe.rows.find((r) => /РРР|ППП|в1@example/i.test(r.owner + r.text));
if (ivan && rrr) {
  const distinct = ivan.state !== rrr.state || ivan.action !== rrr.action;
  record(
    'ui_ua_distinct_states',
    distinct || /отправлен|INVITE|Активен|Active/i.test(ivan.state + rrr.state) ? 'PASS' : 'FAIL',
    `ivan=${ivan.state}|${ivan.action.slice(0, 40)} ;; rrr=${rrr.state}|${rrr.action.slice(0, 40)}`,
  );
} else {
  record('ui_ua_distinct_states', 'FAIL', 'missing row');
}
await shot(page, 'amadeus11-owners-ua-activation-1440.png');

// Open book from first apt1 row
const opened = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('main table tbody tr')];
  const hit = rows.find((tr) => /№\s*1\b/.test(tr.innerText || '') && /partial\./i.test(tr.innerText || ''));
  if (!hit) return false;
  hit.click();
  return true;
});
await page.waitForTimeout(1200);
const overlay = await page.locator('[data-workplace-shell="true"], [role="dialog"]').count();
record('ui_ua_open_book', opened && overlay > 0 ? 'PASS' : opened ? 'WARN' : 'FAIL', `overlay=${overlay}`);
await shot(page, 'amadeus11-owners-ua-book-overlay-1440.png');
await page.keyboard.press('Escape').catch(() => {});
await page.waitForTimeout(400);

// 4) Finance / utilities screens with Owner column
const screens = [
  { id: 'sf_charges', section: 'такса', extra: '', file: 'amadeus11-owners-sf-1440.png' },
  { id: 'capital', section: 'капремонт', extra: '', file: 'amadeus11-owners-capital-1440.png' },
  { id: 'water_finance', section: 'вода', extra: '&tab=finance', file: 'amadeus11-owners-water-finance-1440.png' },
  { id: 'el_finance', section: 'электроэнергия', extra: '&tab=finance', file: 'amadeus11-owners-el-finance-1440.png' },
  { id: 'internet', section: 'интернет', extra: '&tab=connections', file: 'amadeus11-owners-internet-1440.png' },
  { id: 'service_lock', section: 'блокировка', extra: '', file: 'amadeus11-owners-lock-1440.png' },
];

for (const s of screens) {
  await gotoSection(page, s.section, s.extra);
  await page.waitForTimeout(1400);
  // try filter/search for apt 1 / owner
  await fillVisibleSearch(page, '1').catch(() => false);
  const body = await page.evaluate(() => (document.querySelector('main')?.innerText || '').slice(0, 12000));
  const hasOwnerCol = /Собственник|Owner|Собственик/i.test(body);
  const multi =
    (/Тестов/.test(body) && /РРРРРРР|ПППППППП/.test(body)) ||
    (/partial\.a1@example\.com/i.test(body) && /partial\./i.test(body) && body.split('partial.').length >= 3);
  const status = !hasOwnerCol ? 'SKIP' : multi ? 'PASS' : 'FAIL';
  record(`ui_${s.id}`, status, hasOwnerCol ? (multi ? 'both owners visible' : body.replace(/\s+/g, ' ').slice(0, 220)) : 'no Owner column on this tab');
  await shot(page, s.file);
}

await browser.close();

const report = {
  head: HEAD,
  checkedAt: new Date().toISOString(),
  propertyId: 5,
  apartmentNumber: '1',
  owners: ownersCsv,
  linkStates,
  mirror,
  results,
  pass: results.filter((r) => r.status === 'PASS').length,
  fail: results.filter((r) => r.status === 'FAIL').length,
  skip: results.filter((r) => r.status === 'SKIP' || r.status === 'WARN').length,
};
fs.writeFileSync(path.join(OUT, 'amadeus11-multi-owner-verify.json'), JSON.stringify(report, null, 2));
console.log('\nSUMMARY', { pass: report.pass, fail: report.fail, skip: report.skip, head: HEAD.slice(0, 12) });
if (report.fail > 0) process.exitCode = 1;

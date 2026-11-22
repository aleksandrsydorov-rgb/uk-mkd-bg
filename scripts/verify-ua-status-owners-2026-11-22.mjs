/**
 * UA: owners KPI layout, unified status tones, dual-owner per-link states.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const HEAD = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
const results = [];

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
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
}

async function openUa(page, extra = '') {
  await page.goto(
    `${BASE}/admin?section=${encodeURIComponent('активация')}${extra}`,
    { waitUntil: 'domcontentloaded', timeout: 60000 },
  );
  await page.waitForTimeout(1200);
}

function badgeTones(page) {
  return page.evaluate(() => {
    const badges = [...document.querySelectorAll('main span')].filter((el) =>
      /Не приглаш|Приглашение отправлено|Активен|Не готов|Доступ отключ|Ошибка отправки|Not invited|Invitation sent|Active|Access disabled|Send error/i.test(
        el.textContent || '',
      ),
    );
    return badges.map((el) => {
      const cls = el.className || '';
      let tone = 'unknown';
      if (cls.includes('text-danger') || cls.includes('danger')) tone = 'danger';
      else if (cls.includes('text-warning') || cls.includes('warning')) tone = 'warning';
      else if (cls.includes('text-success') || cls.includes('success')) tone = 'success';
      else if (cls.includes('text-accent') || cls.includes('accent')) tone = 'info';
      else if (cls.includes('text-secondary') || cls.includes('secondary')) tone = 'neutral';
      return { text: (el.textContent || '').trim(), tone, cls: cls.slice(0, 120) };
    });
  });
}

// --- DB facts ---
const linkStates = psql(`
select string_agg(registry_people_id::text || '=' || link_state, ' | ' order by registry_people_id)
from user_activation_link_base() where property_id = 5
`);
record(
  'db_dual_owner_states',
  /470=INVITE_SENT/.test(linkStates) && /540=ACCESS_ACTIVE/.test(linkStates) ? 'PASS' : 'FAIL',
  linkStates,
);

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ locale: 'ru-RU' })).newPage();
await page.setViewportSize({ width: 1440, height: 900 });
await login(page);

// Overview → Owners KPI
await openUa(page, '&uaTab=overview');
await page.getByRole('button', { name: /Собственников|Owners/i }).first().click({ force: true }).catch(async () => {
  // fallback: click by aria-label metric
  await page.locator('button[aria-label*="Собствен"], button[aria-label*="Owner"]').first().click({ force: true });
});
await page.waitForTimeout(900);

const ownersDrill = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('main table tbody tr')];
  const headers = [...document.querySelectorAll('main table thead th')].map((th) =>
    (th.textContent || '').trim(),
  );
  const sample = rows.slice(0, 8).map((tr) => {
    const cells = [...tr.querySelectorAll('td')].map((td) => (td.innerText || '').trim());
    return cells;
  });
  const emailAsNameDup = sample.some((cells) => {
    const ownerCell = cells[0] || '';
    const lines = ownerCell.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    return lines.length >= 2 && lines[0].toLowerCase() === lines[1].toLowerCase();
  });
  const hasEmailCol = headers.some((h) => /^Email$/i.test(h));
  const aptFull = sample.some((cells) =>
    /Этаж|floor|A\s*\/|Блок|·/i.test(cells.join(' ')),
  );
  return {
    headers,
    rowCount: rows.length,
    sample: sample.map((c) => c.map((x) => x.slice(0, 80))),
    emailAsNameDup,
    hasEmailCol,
    aptFull,
  };
});

record(
  'kpi_owners_no_email_dup_col',
  !ownersDrill.hasEmailCol && !ownersDrill.emailAsNameDup ? 'PASS' : 'FAIL',
  JSON.stringify(ownersDrill).slice(0, 500),
);
record(
  'kpi_owners_full_apt_labels',
  ownersDrill.aptFull || ownersDrill.rowCount === 0 ? 'PASS' : 'FAIL',
  `rows=${ownersDrill.rowCount}`,
);
await shot(page, 'ua-kpi-owners-drill-1440.png');

// Back + open «Без приглашения»
await page.getByRole('button', { name: /К обзору|Back to overview/i }).click().catch(() => {});
await page.waitForTimeout(500);
await page.locator('button[aria-label*="Без приглашения"], button[aria-label*="Not invited"], button[aria-label*="приглаш"]').first().click({ force: true }).catch(async () => {
  await page.getByText(/Без приглашения|Not invited/i).first().click({ force: true });
});
await page.waitForTimeout(900);
const notInvitedBadges = await badgeTones(page);
const redNotInvited = notInvitedBadges.filter(
  (b) => /Не приглаш|Not invited|Не е поканен/i.test(b.text) && b.tone === 'danger',
);
const revokedAsNotInvited = notInvitedBadges.filter(
  (b) => /Не приглаш|Not invited/i.test(b.text) && b.tone === 'danger',
);
record(
  'kpi_not_invited_no_red_nepriglashen',
  redNotInvited.length === 0 ? 'PASS' : 'FAIL',
  JSON.stringify(notInvitedBadges.slice(0, 12)),
);
await shot(page, 'ua-kpi-not-invited-tones-1440.png');

// Access active KPI — co-owners visible
await page.getByRole('button', { name: /К обзору|Back/i }).click().catch(() => {});
await page.waitForTimeout(400);
await page.locator('button[aria-label*="Доступ активен"], button[aria-label*="Access active"]').first().click({ force: true }).catch(async () => {
  await page.getByText(/Доступ активен|Access active/i).first().click({ force: true });
});
await page.waitForTimeout(900);
const accessDrill = await page.evaluate(() => {
  const text = document.querySelector('main')?.innerText || '';
  return {
    hasSummary: /Активен\s+\d+\s+из\s+\d+|Active\s+\d+\s+of\s+\d+/i.test(text),
    hasBothOwners: /Тестов|Иван/i.test(text) && /РРРРРРР|ПППППППП/i.test(text),
    hasAllOwnersCol: /Все собственники|All owners/i.test(text),
  };
});
record(
  'kpi_access_active_shows_coowners',
  accessDrill.hasBothOwners || accessDrill.hasAllOwnersCol ? 'PASS' : 'FAIL',
  JSON.stringify(accessDrill),
);
await shot(page, 'ua-kpi-access-active-coowners-1440.png');

// Activation tab — dual owners distinct states
await openUa(page, '&uaTab=activation&uaQ=partial');
await page.waitForSelector('main table tbody tr', { timeout: 45000 }).catch(() => {});
await page.waitForTimeout(800);
const act = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('main table tbody tr')].map((tr) => (tr.innerText || '').trim());
  const apt1 = rows.filter((r) => /№\s*1\b/.test(r) || /partial\./i.test(r));
  const summary = rows.find((r) => /Активен\s+\d+\s+из\s+\d+|Active\s+\d+\s+of\s+\d+/i.test(r));
  const ivan = apt1.find((r) => /a1@example|Тестов/i.test(r));
  const rrr = apt1.find((r) => /РРР|ППП|в1@example/i.test(r));
  const contradiction = apt1.some((r) => {
    const notInv = /Не приглаш|Not invited/i.test(r);
    const sentOnly = /Отправлено|Sent/i.test(r) && !/Пригласить|Invite/i.test(r);
    return notInv && sentOnly;
  });
  return {
    count: apt1.length,
    summary: summary?.slice(0, 120) ?? null,
    ivan: ivan?.replace(/\s+/g, ' ').slice(0, 160) ?? null,
    rrr: rrr?.replace(/\s+/g, ' ').slice(0, 160) ?? null,
    contradiction,
  };
});
record(
  'activation_both_owners',
  act.count >= 2 && act.ivan && act.rrr ? 'PASS' : 'FAIL',
  JSON.stringify(act),
);
record(
  'activation_summary_1_of_2',
  act.summary && /1/.test(act.summary) && /2/.test(act.summary) ? 'PASS' : 'FAIL',
  String(act.summary),
);
record('activation_no_contradiction', act.contradiction ? 'FAIL' : 'PASS', '');
await shot(page, 'ua-activation-dual-owners-1440.png');

async function typeSearch(page, value) {
  await page.evaluate((v) => {
    const input = [...document.querySelectorAll('main input')].find((el) => {
      const r = el.getBoundingClientRect();
      const ph = (el.getAttribute('placeholder') || '').toLowerCase();
      return r.width > 40 && r.height > 10 && (ph.includes('имя') || ph.includes('email') || ph.includes('name') || ph.includes('поиск') || ph.includes('search'));
    });
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await page.waitForTimeout(900);
}

// Search each owner
await openUa(page, '&uaTab=activation');
await page.waitForTimeout(600);
for (const [q, expect] of [
  ['Тестов', /Тестов|a1@example/i],
  ['РРРРРРР', /РРР|ППП/i],
  ['partial.a1@example.com', /a1@example/i],
]) {
  await typeSearch(page, q);
  const body = await page.evaluate(() => document.querySelector('main')?.innerText || '');
  record(`search_${q.slice(0, 12)}`, expect.test(body) ? 'PASS' : 'FAIL', body.replace(/\s+/g, ' ').slice(0, 160));
}

// Book overlay — click owner data row (not summary)
await typeSearch(page, 'partial');
await page.waitForTimeout(500);
await page.evaluate(() => {
  const row = [...document.querySelectorAll('main table tbody tr')].find((tr) =>
    /partial\.a1/i.test(tr.innerText || '') && /Тестов|Приглашение|Отправлено/i.test(tr.innerText || ''),
  );
  row?.click();
});
await page.waitForTimeout(1400);
const overlay = await page.locator('[data-workplace-shell="true"], [role="dialog"]').count();
record('book_overlay', overlay > 0 ? 'PASS' : 'FAIL', `overlay=${overlay}`);
await shot(page, 'ua-activation-book-overlay-1440.png');

await browser.close();

const report = {
  head: HEAD,
  checkedAt: new Date().toISOString(),
  linkStates,
  results,
  pass: results.filter((r) => r.status === 'PASS').length,
  fail: results.filter((r) => r.status === 'FAIL').length,
};
fs.writeFileSync(path.join(OUT, 'ua-status-owners-verify.json'), JSON.stringify(report, null, 2));
console.log('\nSUMMARY', { pass: report.pass, fail: report.fail, head: HEAD.slice(0, 12) });
if (report.fail > 0) process.exitCode = 1;

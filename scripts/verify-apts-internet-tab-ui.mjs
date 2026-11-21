/**
 * Apartment card → Internet tab vs approved visual on :3078.
 * Read-only pay open (no real record_internet_payment); temp ledger for with-ops shot, restored.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

function loadEnv(p) {
  if (!fs.existsSync(p)) return {};
  const o = {};
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    o[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return o;
}

const env = { ...loadEnv('.env.firstrun3078'), ...loadEnv('.env.local') };
const sb = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

async function waitReady(page) {
  await page.waitForFunction(
    () => !/Rendering\.\.\./i.test(document.body?.innerText || ''),
    null,
    { timeout: 120000 },
  ).catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitReady(page);
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
  await waitReady(page);
}

async function setLang(page, code, { keepShell = false } = {}) {
  // Escape closes the apartment workplace shell — skip when card must stay open.
  if (!keepShell) {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(200);
  }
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
  await page.waitForTimeout(700);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function openAptByPattern(page, re) {
  await page.evaluate((pattern) => {
    const rx = new RegExp(pattern);
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => rx.test(tr.innerText || ''));
    (hit || rows[0])?.click();
  }, re.source);
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 30000 });
  await page.waitForTimeout(700);
}

async function openInternetTab(page) {
  await shell(page).getByRole('tab', { name: /Интернет|Internet/i }).click();
  await page.waitForTimeout(1200);
  await page.waitForFunction(
    () => {
      const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
      return /Состояние услуги|Service status|Състояние на услугата/i.test(t);
    },
    null,
    { timeout: 45000 },
  );
}

async function snap(page, name) {
  const p = path.join(OUT, name);
  await page.screenshot({ path: p, fullPage: false });
  return p;
}

async function main() {
  const checks = {};
  let tempLedgerId = null;

  try {
    const { count: propCount } = await sb
      .from('properties')
      .select('id', { count: 'exact', head: true })
      .is('archived_at', null);
    checks.propCount115 = propCount === 115;

    // Temp ledger row on apt №1 (id=5) for with-ops screenshot — restored in finally.
    // kind=charge avoids payment_receipts trigger (needs recorded_by_email).
    const ins = await sb
      .from('internet_ledger')
      .insert({
        property_id: 5,
        kind: 'charge',
        amount_eur: 12.5,
        note: 'verify-apts-internet-tab-ui temp',
        idempotency_key: crypto.randomUUID(),
        recorded_by_email: 'admin@e2e.local',
      })
      .select('id')
      .single();
    if (ins.error) {
      checks.tempLedgerInsert = false;
      checks.tempLedgerError = ins.error.message;
    } else {
      tempLedgerId = ins.data.id;
      checks.tempLedgerInsert = true;
    }

    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await login(page);
    await setLang(page, 'RU');
    await gotoApts(page);
    checks.rowCount115 = (await page.locator('main table tbody tr').count()) === 115;

    // Apt №1 A/1 — has subscription pending_disable + temp ledger
    await openAptByPattern(page, /№\s*1(?!\d)[\s\S]*A\s*\/\s*1/);
    await openInternetTab(page);
    await page
      .waitForFunction(
        () => {
          const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
          return (
            /Ожидает отключения|Нет данных|Активн|Неактив/i.test(t) &&
            (/12[,.]50|verify-apts-internet|Начислен/i.test(t) || /Операций пока нет/i.test(t))
          );
        },
        null,
        { timeout: 45000 },
      )
      .catch(() => null);
    await page.waitForTimeout(500);
    let text = await shell(page).innerText();

    checks.hasServiceBlock = /Состояние услуги/.test(text);
    checks.hasPayBtn = /Зарегистрировать оплату/.test(text);
    checks.hasMoneyCols =
      /Баланс/.test(text) && /Задолженность/.test(text) && /Переплата/.test(text);
    checks.hasOpsHistory = /История операций/.test(text);
    checks.noProviderTariff =
      !/Провайдер|Provider|Тариф\b|Tariff|тариф\b/i.test(text) ||
      !/€\/мес|€\/month/i.test(text);
    checks.elTabNoCount = !(await shell(page)
      .getByRole('tab', { name: /Электроэнергия|Electricity|Електроенергия/i })
      .evaluate((el) => /\d/.test(el.textContent || ''))
      .catch(() => true));
    checks.statusFromSub = /Ожидает отключения/.test(text);
    checks.hasOpsRows =
      (/12[,.]50/.test(text) || /verify-apts-internet/i.test(text) || /Начислен/i.test(text)) &&
      !/Операций пока нет/i.test(text);
    checks.moneyShowsDebtOrDash =
      /12[,.]50\s*€/.test(text) || (/Баланс[\s\S]*?—/.test(text) && /Задолженность/.test(text));

    const shotOps = await snap(page, 'apts-internet-tab-with-ops-1440.png');
    await snap(page, `apts-internet-tab-with-ops-1440-${sha}.png`);

    // Pay button → existing internet payments with property=
    await shell(page)
      .getByRole('button', { name: /Зарегистрировать оплату|Register payment|Регистриране/i })
      .click();
    await page.waitForURL((u) => /tab=payments/.test(u.href) && /property=5/.test(u.href), {
      timeout: 20000,
    });
    const afterUrl = page.url();
    const afterDecoded = decodeURIComponent(afterUrl);
    checks.payNavigatesInternet = /интернет/i.test(afterDecoded) || /internet/i.test(afterDecoded);
    checks.payTabPayments = /tab=payments/.test(afterUrl);
    checks.payPropertySelected = /property=5/.test(afterUrl);
    await waitReady(page);
    await page
      .waitForSelector('[role="dialog"], [data-admin-modal="true"]', { timeout: 20000 })
      .catch(() => null);
    await page.waitForTimeout(800);
    checks.payModalOpen =
      (await page.locator('[role="dialog"]').count()) > 0 ||
      (await page.locator('[data-admin-modal="true"]').count()) > 0 ||
      (await page.getByRole('dialog').count()) > 0;
    checks.payDidNotStayOnCard = (await shell(page).count()) === 0;
    checks.payUrl = afterUrl;

    await snap(page, 'apts-internet-tab-pay-opens-1440.png');

    // Empty history: remove temp ledger, reopen apt without ops (or apt without ledger)
    if (tempLedgerId) {
      await sb.from('internet_ledger').delete().eq('id', tempLedgerId);
      tempLedgerId = null;
      checks.tempLedgerRestoredEarly = true;
    }

    await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForSelector('main table tbody tr', { timeout: 45000 });
    await openAptByPattern(page, /№\s*7(?!\d)[\s\S]*A\s*\/\s*1/);
    await openInternetTab(page);
    await page
      .waitForFunction(
        () => {
          const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
          return /Нет данных/.test(t) && /Операций пока нет/.test(t) && !/Rendering\.\.\.|Compiling/i.test(document.body.innerText || '');
        },
        null,
        { timeout: 60000 },
      )
      .catch(() => null);
    await page.waitForTimeout(400);
    text = await shell(page).innerText();
    checks.emptyHistory = /Операций пока нет/.test(text);
    checks.emptyNoDataOrDash = /Нет данных/.test(text) && /—/.test(text);
    checks.openingTabNoPayCreate =
      !/receipt\.payRegistered|Оплата зарегистрирована|Payment registered/i.test(text);

    const shotEmpty = await snap(page, 'apts-internet-tab-empty-1440.png');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    const shot390 = await snap(page, 'apts-internet-tab-empty-390.png');

    // Apt №1 empty ledger + real status
    await page.setViewportSize({ width: 1440, height: 900 });
    await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
    await gotoApts(page);
    await openAptByPattern(page, /№\s*1(?!\d)[\s\S]*A\s*\/\s*1/);
    await openInternetTab(page);
    await page
      .waitForFunction(
        () => {
          const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
          return /Ожидает отключения/.test(t) && /Операций пока нет/.test(t);
        },
        null,
        { timeout: 45000 },
      )
      .catch(() => null);
    text = await shell(page).innerText();
    checks.apt1StatusReal = /Ожидает отключения/.test(text);
    checks.apt1EmptyOps = /Операций пока нет/.test(text);
    await snap(page, 'apts-internet-tab-apt1-1440.png');

    // i18n EN / BG — switch lang then reopen card (locale applies on remount)
    for (const [code, serviceLabel, opsLabel] of [
      ['EN', /Service status/i, /No operations yet/i],
      ['BG', /Състояние на услугата/i, /Все още няма операции/i],
    ]) {
      await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
      await page.waitForTimeout(300);
      await setLang(page, code);
      await gotoApts(page);
      await openAptByPattern(page, /№\s*1(?!\d)[\s\S]*A\s*\/\s*1/);
      await openInternetTab(page);
      await page
        .waitForFunction(
          (reSource) => {
            const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
            return new RegExp(reSource, 'i').test(t);
          },
          opsLabel.source,
          { timeout: 45000 },
        )
        .catch(() => null);
      text = await shell(page).innerText();
      checks[`i18n_${code}_service`] = serviceLabel.test(text);
      checks[`i18n_${code}_ops`] = opsLabel.test(text);
      await snap(page, `apts-internet-tab-${code.toLowerCase()}-1440.png`);
    }

    await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
    await setLang(page, 'RU');
    await browser.close();

    const report = {
      sha,
      base: BASE,
      checks,
      sources: {
        serviceStatus: 'internet_subscriptions.status → internetStatusMessageKey (or «Нет данных»)',
        balanceDebtOverpay: 'get_internet_balance → moneyCellsFromUtilityBalance / balance_eur',
        history: 'internet_ledger (AdminInternetApartmentFinanceHistory)',
        payButton:
          'close card → /admin?section=интернет&tab=payments&property=<id> → AdminUtilityFinanceWorkplace pay popup (record_internet_payment)',
      },
      screenshots: {
        withOps: shotOps,
        empty1440: shotEmpty,
        empty390: shot390,
        payOpens: path.join(OUT, 'apts-internet-tab-pay-opens-1440.png'),
        apt1: path.join(OUT, 'apts-internet-tab-apt1-1440.png'),
        en: path.join(OUT, 'apts-internet-tab-en-1440.png'),
        bg: path.join(OUT, 'apts-internet-tab-bg-1440.png'),
      },
    };
    fs.writeFileSync(path.join(OUT, 'apts-internet-tab-ui-verify.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));

    const failed = Object.entries(checks).filter(
      ([k, v]) =>
        v !== true &&
        k !== 'tempLedgerError' &&
        k !== 'tempLedgerRestoredEarly' &&
        k !== 'payUrl',
    );
    if (failed.length) {
      console.error('FAILED', failed);
      process.exit(1);
    }
  } finally {
    if (tempLedgerId) {
      await sb.from('internet_ledger').delete().eq('id', tempLedgerId);
      console.log('restored temp ledger', tempLedgerId);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

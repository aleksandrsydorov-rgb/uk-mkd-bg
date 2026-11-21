/**
 * Verify User Activation workplace redesign on :3078 (layout + invite enablement).
 * Does not create invites — only checks UI state vs book_card_approved_at.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql failed').toString());
  return (r.stdout || '').trim();
}

async function waitReady(page) {
  await page
    .waitForFunction(
      () => {
        const t = document.body?.innerText || '';
        if (/Rendering\.\.\.|Compiling/i.test(t)) return false;
        if (/Загрузка|Loading|Зареждане/i.test(t) && t.replace(/\s+/g, ' ').trim().length < 80)
          return false;
        return true;
      },
      null,
      { timeout: 180000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url()) && (await page.locator('input[type="email"]').count()) === 0) {
    await waitReady(page);
    return;
  }
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
  await waitReady(page);
}

async function openActivation(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('активация')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(900);
}

async function switchLocale(page, code) {
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') }).first();
  if ((await btn.count()) > 0) {
    await btn.click();
    await page.waitForTimeout(600);
    await waitReady(page);
  }
}

async function main() {
  const checks = {};
  // Dashboard RPC is staff-session gated; verify counts via SQL (same owner_base source).
  const ownerCount = Number(
    psql(`
      select count(*)::text from (
        select distinct lower(btrim(r.email))
        from property_registry_people r
        where r.relation_type = 'owner'
          and r.deregistered_at is null
          and nullif(btrim(r.email), '') is not null
      ) s
    `),
  );
  checks.dashboardOk = ownerCount > 0;
  checks.propCount115 = Number(psql('select count(*)::text from properties')) === 115;

  // Prefer known firstrun rows: approved apt owner vs unapproved.
  const enabledEmail =
    psql(`
      select lower(btrim(r.email))
      from property_registry_people r
      join properties p on p.id = r.property_id
      where r.relation_type='owner' and r.deregistered_at is null
        and p.book_card_approved_at is not null
        and nullif(btrim(r.email),'') is not null
        and not exists (
          select 1 from auth.users u where lower(btrim(u.email)) = lower(btrim(r.email))
        )
      order by p.apartment_number
      limit 1
    `) || '2@i.ua';
  const blockedEmail =
    psql(`
      select lower(btrim(r.email))
      from property_registry_people r
      join properties p on p.id = r.property_id
      where r.relation_type='owner' and r.deregistered_at is null
        and p.book_card_approved_at is null
        and nullif(btrim(r.email),'') is not null
        and not exists (
          select 1 from property_registry_people r2
          join properties p2 on p2.id = r2.property_id
          where lower(btrim(r2.email)) = lower(btrim(r.email))
            and r2.relation_type='owner' and r2.deregistered_at is null
            and p2.book_card_approved_at is not null
        )
      order by p.apartment_number
      limit 1
    `) || 'pleshanov-72@mail.ru';
  checks.hasEnabledSample = Boolean(enabledEmail);
  checks.hasBlockedSample = Boolean(blockedEmail);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await switchLocale(page, 'RU');
  await openActivation(page);

  const body = await page.evaluate(() => document.body.innerText);

  // Workplace shell keeps one page title; component no longer repeats AdminPageHeader.
  checks.noDuplicateTitle =
    (await page.locator('h1, h2').filter({ hasText: /^Активация пользователей$/i }).count()) <= 1;
  checks.hasOwnersMetric = /Собственников/i.test(body);
  checks.hasRegisteredMetric = /Зарегистрированы/i.test(body);
  checks.hasActive30 = /Активны за 30 дней/i.test(body);
  checks.hasActivationPct = /Активация/i.test(body);
  checks.secondaryLine =
    /Приглашены/i.test(body) &&
    /Первый вход/i.test(body) &&
    /Никогда не входили/i.test(body) &&
    /Неактивны/i.test(body);
  await page.waitForSelector('input[aria-label="Поиск"], input[aria-label="Search"], input[aria-label="Търсене"]', {
    timeout: 60000,
  });
  const searchInput = page.locator(
    'input[aria-label="Поиск"], input[aria-label="Search"], input[aria-label="Търсене"]',
  );
  checks.filterInPanel = (await page.locator('select').count()) > 0;
  checks.searchInPanel = (await searchInput.count()) > 0;
  checks.conditionsHint = /услови/i.test(body);

  // Filter not_invited
  const statusSelect = page.locator('select').first();
  await statusSelect.selectOption('not_invited').catch(() => {});
  await page.waitForTimeout(1500);
  await waitReady(page);
  await page.waitForSelector('input[aria-label="Поиск"], input[aria-label="Search"], input[aria-label="Търсене"]', {
    timeout: 60000,
  });

  async function rowActionState(email) {
    const row = page.locator('tbody tr').filter({ hasText: email }).first();
    if ((await row.count()) === 0) return { found: false };
    const btn = row.getByRole('button', { name: /Пригласить|Invite|Покани/i }).first();
    const remind = row.getByRole('button', { name: /Напомнить|Remind|Напомни/i }).first();
    const inviteCount = await btn.count();
    const remindCount = await remind.count();
    const inviteBtn = inviteCount > 0 ? btn : null;
    const disabled = inviteBtn ? await inviteBtn.isDisabled() : null;
    const infoBtn = row.locator(
      'button[aria-label*="недоступ"], button[aria-label*="unavailable"], button[aria-label*="недост"]',
    );
    return {
      found: true,
      hasInviteLabel: inviteCount > 0,
      hasRemindLabel: remindCount > 0,
      inviteDisabled: disabled,
      hasInfo: (await infoBtn.count()) > 0,
    };
  }

  const enabledState = enabledEmail ? await rowActionState(enabledEmail) : { found: false };
  const blockedState = blockedEmail ? await rowActionState(blockedEmail) : { found: false };
  checks.enabledRowFound = enabledState.found === true;
  checks.enabledInviteActive =
    enabledState.hasInviteLabel === true && enabledState.inviteDisabled === false;
  checks.blockedRowFound = blockedState.found === true;
  checks.blockedInviteDisabled =
    blockedState.hasInviteLabel === true && blockedState.inviteDisabled === true;
  checks.blockedHasReasonControl = blockedState.hasInfo === true;

  if (blockedState.found && blockedState.hasInfo) {
    const row = page.locator('tbody tr').filter({ hasText: blockedEmail }).first();
    const info = row
      .locator('button[aria-label*="недоступ"], button[aria-label*="unavailable"], button[aria-label*="недост"]')
      .first();
    await info.focus();
    await page.waitForTimeout(500);
    const tip = page.locator('[role="tooltip"]');
    checks.tooltipKeyboard =
      (await tip.count()) > 0 &&
      /недоступ|unavailable|утверд|approve|карта|card/i.test((await tip.innerText().catch(() => '')) || '');
  } else {
    checks.tooltipKeyboard = false;
  }

  // Search smoke
  if (enabledEmail) {
    const q = enabledEmail.slice(0, Math.min(6, enabledEmail.length));
    await searchInput.first().fill(q);
    await page.waitForTimeout(1200);
    await waitReady(page);
    const afterSearch = await page.evaluate(() => document.body.innerText);
    checks.searchFilters = afterSearch.toLowerCase().includes(enabledEmail.toLowerCase());
    await searchInput.first().fill('');
    await page.waitForTimeout(800);
  } else {
    checks.searchFilters = false;
  }

  await page.screenshot({ path: path.join(OUT, 'user-activation-ux-1440.png'), fullPage: false });

  // EN
  await switchLocale(page, 'EN');
  await openActivation(page);
  const enBody = await page.evaluate(() => document.body.innerText);
  checks.enOwners = /Owners/i.test(enBody);
  checks.enInviteOrRemind = /Invite|Remind/i.test(enBody);
  await page.screenshot({ path: path.join(OUT, 'user-activation-ux-1440-en.png'), fullPage: false });

  // BG
  await switchLocale(page, 'BG');
  await openActivation(page);
  const bgBody = await page.evaluate(() => document.body.innerText);
  checks.bgOwners = /Собственици/i.test(bgBody);
  await page.screenshot({ path: path.join(OUT, 'user-activation-ux-1440-bg.png'), fullPage: false });

  // Mobile
  await switchLocale(page, 'RU');
  await page.setViewportSize({ width: 390, height: 844 });
  await openActivation(page);
  checks.mobileHasTableOrScroll =
    (await page.locator('table').count()) > 0 ||
    /Собственников/i.test(await page.evaluate(() => document.body.innerText));
  await page.screenshot({ path: path.join(OUT, 'user-activation-ux-390.png'), fullPage: false });

  await browser.close();

  const failed = Object.entries(checks)
    .filter(([k, v]) => (k.endsWith('Error') ? false : !v))
    .map(([k]) => k);

  const result = {
    ok: failed.length === 0,
    sha,
    samples: { enabledEmail, blockedEmail },
    checks,
    failed,
    shots: [
      'opt/cursor-artifacts/user-activation-ux-1440.png',
      'opt/cursor-artifacts/user-activation-ux-1440-en.png',
      'opt/cursor-artifacts/user-activation-ux-1440-bg.png',
      'opt/cursor-artifacts/user-activation-ux-390.png',
    ],
    filesChanged: [
      'src/components/admin/AdminUserActivation.tsx',
      'src/lib/userActivation.ts',
      'src/i18n/messages.ts',
      'scripts/verify-user-activation-ux.mjs',
    ],
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(OUT, 'user-activation-ux-verify.json'), JSON.stringify(result, null, 2));
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

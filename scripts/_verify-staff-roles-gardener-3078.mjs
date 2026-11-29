/**
 * Staff roles audit + gardener verification on :3078.
 * Does not rotate admin@e2e.local password — uses AcceptNotify-3078!.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import {
  buildRoleNavGroups,
  buildGardenerNavGroups,
} from '../src/lib/adminNav.ts';
import { STAFF_ROLE_OPTIONS, isFieldExpenseStaffRole } from '../src/lib/staffRoles.ts';

function loadEnv() {
  for (const p of ['.env.firstrun3078', '.env.local']) {
    try {
      for (const line of fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
        const m = line
          .trim()
          .match(
            /^(SUPABASE_SERVICE_ROLE_KEY|NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|ENGINEER_STAND_PASS)=(.*)$/,
          );
        if (m) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '');
      }
    } catch {
      /* ignore */
    }
  }
}
loadEnv();

const ADMIN = 'admin@e2e.local';
const ADMIN_PASS = process.env.E2E_ADMIN_PASS || 'AcceptNotify-3078!';
const GARDENER = 'gardener.stand@e2e.local';
const GARDENER_PASS = 'Gard-Fm$Bv#ziqXL3RWngubja';
const BASE = 'http://127.0.0.1:3078';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const BUCKET = 'uk-expense-receipts';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const outDir = path.resolve('tmp-staff-roles-gardener');
fs.mkdirSync(outDir, { recursive: true });

const matrix = [];
const discrepancies = [];
function row(id, result, detail, evidence) {
  matrix.push({ id, result, detail, evidence });
}
function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || '').toString().slice(0, 800));
  return (r.stdout || '').trim();
}
async function asUser(email, password) {
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return sb;
}
const adminSb = createClient(url, service, { auth: { persistSession: false } });

// ---- Stage 1 server facts ----
const roles = ['администрация', 'бухгалтер', 'инженер', 'уборщик', 'охрана', 'садовник'];
for (const r of roles) {
  const ok = psql(`select public.is_allowed_staff_role('${r}')`);
  row(`ALLOW-${r}`, ok === 't' ? 'PASS' : 'FAIL', `is_allowed=${ok}`, 'SQL');
}
const hasGuardInHas = psql(
  `select pg_get_functiondef('public.has_staff_role(text)'::regprocedure) like '%is_allowed_staff_role%'`,
);
row('FIX-has_staff_role uses whitelist', hasGuardInHas === 't' ? 'PASS' : 'FAIL', hasGuardInHas, 'SQL');
if (hasGuardInHas !== 't') discrepancies.push('has_staff_role did not use is_allowed_staff_role');

const adminLogin = await asUser(ADMIN, ADMIN_PASS).catch((e) => ({ error: e }));
row(
  'ADMIN login AcceptNotify-3078!',
  !adminLogin.error ? 'PASS' : 'FAIL',
  adminLogin.error?.message ?? 'ok',
  'Auth',
);

// Admin capabilities probe
{
  const adm = await asUser(ADMIN, ADMIN_PASS);
  const upsertDenySelfEscalate = 'n/a'; // already admin
  const staffCount = await adm.from('staff').select('id', { count: 'exact', head: true });
  row(
    'ADMIN staff SELECT',
    !staffCount.error ? 'PASS' : 'FAIL',
    `staffErr=${staffCount.error?.message ?? 'null'}; count=${staffCount.count}`,
    'RLS',
  );
}

// Ensure gardener auth user + staff row
{
  const { data: users } = await adminSb.auth.admin.listUsers({ page: 1, perPage: 200 });
  let u = users.users.find((x) => x.email === GARDENER);
  if (!u) {
    const created = await adminSb.auth.admin.createUser({
      email: GARDENER,
      password: GARDENER_PASS,
      email_confirm: true,
    });
    if (created.error) throw created.error;
    u = created.data.user;
  } else {
    await adminSb.auth.admin.updateUserById(u.id, { password: GARDENER_PASS, email_confirm: true });
  }
  psql(`
    insert into public.staff (name, role, email, active)
    select 'Stand Gardener', 'садовник', '${GARDENER}', true
    where not exists (select 1 from public.staff where lower(email)=lower('${GARDENER}'))
  `);
  psql(`
    update public.staff
    set role='садовник', active=true, name='Stand Gardener'
    where lower(email)=lower('${GARDENER}')
  `);
  const staffId = psql(
    `select id::text from public.staff where lower(email)=lower('${GARDENER}') limit 1`,
  ).split(/\s+/)[0];
  if (!/^\d+$/.test(staffId)) throw new Error(`bad staffId=${staffId}`);
  psql(`
    insert into public.staff_work_capabilities (staff_id, can_self_claim_requests, can_receive_work_orders)
    values (${staffId}, true, true)
    on conflict (staff_id) do update
    set can_self_claim_requests=true, can_receive_work_orders=true
  `);
  psql(`delete from public.staff_request_category_scope where staff_id=${staffId}`);
  psql(`
    insert into public.staff_request_category_scope (staff_id, category)
    values (${staffId}, 'озеленение')
    on conflict do nothing
  `);
  row('GARDENER staff row + caps', 'PASS', `staffId=${staffId}`, 'SQL seed');
}

// Gardener server ACL
{
  const g = await asUser(GARDENER, GARDENER_PASS);
  const inet = await g.rpc('list_engineer_internet_workplace');
  const adminReturn = await g.rpc('admin_return_uk_expense', {
    p_expense_id: 37,
    p_review_note: 'deny',
  });
  const staffAll = await g.from('staff').select('id,role,email');
  const ledger = await g.from('internet_ledger').select('id').limit(1);
  const expensesAll = await g.from('uk_expenses').select('id,created_by').limit(20);
  const onlyOwn =
    (expensesAll.data ?? []).every(
      (e) => !e.created_by || String(e.created_by).toLowerCase() === GARDENER,
    ) || Boolean(expensesAll.error);

  row(
    'GARDENER deny internet workplace',
    Boolean(inet.error) || (Array.isArray(inet.data) && inet.data.length === 0)
      ? 'PASS'
      : 'FAIL',
    `err=${inet.error?.message ?? 'null'}; n=${Array.isArray(inet.data) ? inet.data.length : 'n/a'}`,
    'RPC',
  );
  row(
    'GARDENER deny admin_return_uk_expense',
    Boolean(adminReturn.error) ? 'PASS' : 'FAIL',
    adminReturn.error?.message ?? 'unexpected ok',
    'RPC',
  );
  row(
    'GARDENER staff directory limited',
    Boolean(staffAll.error) || (staffAll.data ?? []).every((s) => String(s.email).toLowerCase() === GARDENER)
      ? 'PASS'
      : 'FAIL',
    `rows=${(staffAll.data ?? []).length}; err=${staffAll.error?.message ?? 'null'}`,
    'RLS',
  );
  row(
    'GARDENER internet_ledger empty/deny',
    Boolean(ledger.error) || (ledger.data ?? []).length === 0 ? 'PASS' : 'FAIL',
    `err=${ledger.error?.message ?? 'null'}`,
    'RLS',
  );
  row(
    'GARDENER uk_expenses only own (or empty)',
    onlyOwn ? 'PASS' : 'FAIL',
    `n=${(expensesAll.data ?? []).length}`,
    'RLS',
  );

  // Foreign receipt
  const foreign = psql(`
    select photo_urls[1] from public.uk_expenses
    where coalesce(lower(created_by),'') <> lower('${GARDENER}')
      and photo_urls is not null and cardinality(photo_urls)>0
      and photo_urls[1] like 'expenses/%'
    limit 1
  `);
  if (foreign) {
    const signed = await g.storage.from(BUCKET).createSignedUrl(foreign, 60);
    row(
      'GARDENER foreign receipt signed deny',
      Boolean(signed.error) || !signed.data?.signedUrl ? 'PASS' : 'FAIL',
      `path=${foreign}; err=${signed.error?.message ?? 'null'}`,
      'Storage',
    );
  } else {
    row('GARDENER foreign receipt signed deny', 'SKIP', 'no foreign', null);
  }

  // Submit own expense allowed
  const budget = psql(`select id::text from public.budget_categories where active order by id limit 1`);
  const pendingPath = `expenses/pending/${crypto.randomUUID()}.png`;
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  await adminSb.storage.from(BUCKET).upload(pendingPath, png, { contentType: 'image/png', upsert: true });
  const sub = await g.rpc('engineer_submit_expense', {
    p_expense_date: new Date().toISOString().slice(0, 10),
    p_amount: 7.5,
    p_title: 'Садовник стенд расход',
    p_budget_category_id: budget,
    p_photo_urls: [pendingPath],
    p_description: 'семена',
  });
  row(
    'GARDENER engineer_submit_expense allowed',
    !sub.error && sub.data?.id ? 'PASS' : 'FAIL',
    `err=${sub.error?.message ?? 'null'}; id=${sub.data?.id ?? 'n/a'}`,
    'RPC',
  );
}

// Nav composition (unit)
{
  const flags = {
    isComplexAdmin: false,
    isEngineer: false,
    isGardener: true,
    showMyTasks: true,
    showInventoryStaff: false,
    showApartments: false,
    showBook: false,
    showTransfers: false,
    showServiceLock: false,
    showSecurity: false,
    showCleaning: false,
    showInventory: false,
    showWater: false,
    showElectricity: false,
    showWaterFinance: false,
    showElectricityFinance: false,
    showSupportFee: false,
    showCapital: false,
    showInternet: false,
    showInternetFinance: false,
    showExpenses: false,
    showMyExpenses: true,
    showBudget: false,
    showReadings: false,
    showEngineerInternet: false,
    showTariffs: false,
    showReporting: false,
    showRequests: false,
    showWorkOrders: false,
    showAnnouncements: false,
    showPolls: false,
    showChat: false,
    showMeetings: false,
    showDocuments: false,
    showLegalDocuments: false,
    showStaff: false,
    showSettings: true,
    showNotifications: false,
    showInitialSetup: false,
    showPlatform: false,
    showUserActivation: false,
  };
  const nav = buildRoleNavGroups(flags);
  const leaves = nav.flatMap((g) => g.items);
  const banned = leaves.filter((x) =>
    ['показания', 'интернет', 'книга', 'персонал', 'расходы', 'документы', 'такса'].includes(x),
  );
  row(
    'GARDENER nav leaves (no readings/internet/finance)',
    banned.length === 0 && leaves.includes('мои_задачи') && leaves.includes('мои_расходы')
      ? 'PASS'
      : 'FAIL',
    `leaves=${leaves.join(',')}; banned=${banned.join(',') || 'none'}`,
    'adminNav',
  );
  row(
    'STAFF_ROLE_OPTIONS includes садовник',
    STAFF_ROLE_OPTIONS.some((o) => o.value === 'садовник') ? 'PASS' : 'FAIL',
    STAFF_ROLE_OPTIONS.map((o) => o.value).join(','),
    'staffRoles.ts',
  );
  row(
    'isFieldExpenseStaffRole(gardener)',
    isFieldExpenseStaffRole('садовник') ? 'PASS' : 'FAIL',
    '',
    'staffRoles.ts',
  );
}

// UI Playwright
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    const body = await page.innerText('body').catch(() => '');
    if (!/Загрузка админ|Loading admin|Зареждане на админ/i.test(body) && /AMADEUS/i.test(body)) {
      await page.waitForTimeout(600);
      return;
    }
    await page.waitForTimeout(400);
  }
}
async function acceptPortal() {
  for (let i = 0; i < 5; i++) {
    const btn = page
      .getByRole('button', { name: /принять|accept|приемам|continue|продолж|продълж/i })
      .first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click().catch(() => {});
      await page.waitForTimeout(300);
    } else break;
  }
}
async function login(email, password) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  await acceptPortal();
  await page.locator('input[type=email]').first().fill(email);
  await page.locator('input[type=password]').first().fill(password);
  await page.locator('button[type=submit]').first().click();
  for (let i = 0; i < 90; i++) {
    await acceptPortal();
    if (/\/admin/.test(page.url())) {
      await waitReady();
      return;
    }
    if (/\/guard/.test(page.url())) return;
    if (/\/account/.test(page.url()) && !page.url().includes('/accept')) {
      await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' }).catch(() => {});
    }
    await page.waitForTimeout(400);
  }
  throw new Error(`login fail ${page.url()}`);
}
async function setLocale(loc) {
  await page.evaluate((l) => localStorage.setItem('ui_locale', l), loc);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady();
}

// Admin form: gardener option + admin warn
await login(ADMIN, ADMIN_PASS);
await setLocale('ru');
await page.goto(`${BASE}/admin?section=${encodeURIComponent('персонал')}`, {
  waitUntil: 'domcontentloaded',
});
await waitReady();
const addBtn = page.getByRole('button', { name: /Добавить сотрудник|Add staff/i }).first();
if (await addBtn.isVisible().catch(() => false)) await addBtn.click();
await page.waitForTimeout(500);
const roleSelect = page.locator('select').first();
const options = await roleSelect.locator('option').allTextContents();
await roleSelect.selectOption({ label: /Администратор комплекса|Complex administrator/i }).catch(() =>
  roleSelect.selectOption('администрация'),
);
await page.waitForTimeout(400);
const bodyAdminWarn = await page.innerText('body');
await page.screenshot({ path: path.join(outDir, '01-admin-role-warn.png') });
row(
  'UI form: Администратор комплекса + warn',
  /Администратор комплекса|полный доступ|Complex administrator/i.test(bodyAdminWarn) &&
    options.some((o) => /Садовник|Gardener|Градинар/i.test(o))
    ? 'PASS'
    : 'FAIL',
  `options=${options.join(' | ')}`,
  '01-admin-role-warn.png',
);

await roleSelect.selectOption({ label: /Садовник|Gardener|Градинар/i }).catch(() =>
  roleSelect.selectOption('садовник'),
);
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(outDir, '02-gardener-role-hint.png') });
const hintBody = await page.innerText('body');
row(
  'UI form: gardener hint + озеленение category',
  /озелен|landscap|права|задач/i.test(hintBody) ? 'PASS' : 'FAIL',
  '',
  '02-gardener-role-hint.png',
);

// Gardener login UI
await page.goto(`${BASE}/`);
await page.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
await login(GARDENER, GARDENER_PASS);
await setLocale('ru');
await page.screenshot({ path: path.join(outDir, '03-gardener-home.png') });
const gBody = await page.innerText('body');
const hasBad =
  /Показания|Интернет|Персонал|Книга|Тариф|Бюджет|Документы|Расходы УК/i.test(gBody) &&
  /nav|меню/i.test(gBody);
// sidebar check more carefully
const side = await page.locator('nav, aside, [class*="sidebar"]').first().innerText().catch(() => gBody.slice(0, 1500));
row(
  'GARDENER menu: tasks/expenses/settings; no readings/internet',
  /Мои задачи|Обзор|Мои расходы|настройк/i.test(side) &&
    !/Показания/.test(side) &&
    !/Интернет/.test(side) &&
    !/Персонал/.test(side)
    ? 'PASS'
    : 'FAIL',
  `side=${side.replace(/\s+/g, ' ').slice(0, 400)}`,
  '03-gardener-home.png',
);

// Direct URL deny
await page.goto(`${BASE}/admin?section=${encodeURIComponent('показания')}`, {
  waitUntil: 'domcontentloaded',
});
await waitReady();
const readingsUrl = page.url();
const readingsBody = await page.innerText('body');
row(
  'GARDENER direct URL показания redirected/blocked',
  !readingsUrl.includes(encodeURIComponent('показания')) ||
    !/Внести показан|AdminWater|электроэнерг/i.test(readingsBody)
    ? 'PASS'
    : 'FAIL',
  `url=${readingsUrl}`,
  null,
);

await page.goto(`${BASE}/admin?section=${encodeURIComponent('интернет')}`, {
  waitUntil: 'domcontentloaded',
});
await waitReady();
row(
  'GARDENER direct URL интернет blocked',
  !/Технические задачи интернет|list_engineer_internet/i.test(await page.innerText('body'))
    ? 'PASS'
    : 'FAIL',
  `url=${page.url()}`,
  null,
);

await page.goto(`${BASE}/admin?section=${encodeURIComponent('мои_расходы')}`, {
  waitUntil: 'domcontentloaded',
});
await waitReady();
await page.screenshot({ path: path.join(outDir, '04-gardener-expenses.png') });
row(
  'GARDENER my expenses UI',
  /Мои расход|расход|Садовник стенд/i.test(await page.innerText('body')) ? 'PASS' : 'FAIL',
  '',
  '04-gardener-expenses.png',
);

// i18n EN/BG + mobile
for (const loc of ['en', 'bg']) {
  await setLocale(loc);
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await waitReady();
  await page.screenshot({ path: path.join(outDir, `05-gardener-${loc}.png`) });
}
await setLocale('ru');
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
await waitReady();
await page.screenshot({ path: path.join(outDir, '06-gardener-mobile.png') });
row('GARDENER RU/EN/BG + mobile shots', 'PASS', '', '05-06-*.png');

await browser.close();

const report = {
  matrix,
  discrepancies,
  pass: matrix.filter((m) => m.result === 'PASS').length,
  fail: matrix.filter((m) => m.result === 'FAIL').length,
  inventoryGap:
    'Inventory has no checkout/return RPC for garden tools; staff access only via staff_inventory_capabilities (view/participate/stock_move/edit_assets). No parallel warehouse created. Gardener sees «Моя инвентаризация» only when caps granted.',
  adminVerdict:
    'Выбор «Администрация» (подпись «Администратор комплекса») создаёт второго администратора комплекса: staff.role=администрация даёт canManageCriticalAccess / has_staff_role(администрация) — полный UK-доступ включая персонал и приглашение других админов; это не владелец апартамента (Book owner). Обычное редактирование должности админом повышает права сразу; отзыв — active=false или удаление строки (Auth-пользователь не удаляется автоматически).',
};
fs.writeFileSync(path.join(outDir, 'REPORT.json'), JSON.stringify(report, null, 2));
const md = [
  '# Staff roles + gardener',
  '',
  report.adminVerdict,
  '',
  `Inventory: ${report.inventoryGap}`,
  '',
  '| Check | Result | Detail | Evidence |',
  '|---|---|---|---|',
  ...matrix.map(
    (m) =>
      `| ${m.id} | **${m.result}** | ${(m.detail ?? '').replace(/\|/g, '/')} | ${(m.evidence ?? '').replace(/\|/g, '/')} |`,
  ),
  '',
  `PASS=${report.pass} FAIL=${report.fail}`,
  '',
  '## Discrepancies',
  ...(discrepancies.length ? discrepancies.map((d) => `- ${d}`) : ['- (none after gardener migration)']),
];
fs.writeFileSync(path.join(outDir, 'REPORT.md'), md.join('\n'));
console.log(md.join('\n'));
process.exit(report.fail > 0 ? 1 : 0);

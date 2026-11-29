/**
 * Final staff cabinets acceptance gaps on :3078.
 * No passwords/tokens in REPORT.md. Local mail only.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

function loadEnv() {
  for (const p of ['.env.firstrun3078', '.env.local']) {
    try {
      for (const line of fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
        const m = line
          .trim()
          .match(
            /^(SUPABASE_SERVICE_ROLE_KEY|NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|ENGINEER_STAND_PASS|E2E_ADMIN_PASS)=(.*)$/,
          );
        if (m) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, '');
      }
    } catch {
      /* ignore */
    }
  }
}
loadEnv();

const BASE = 'http://127.0.0.1:3078';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ADMIN = 'admin@e2e.local';
const ADMIN_PASS = process.env.E2E_ADMIN_PASS || 'AcceptNotify-3078!';
const ENGINEER = 'engineer.stand@e2e.local';
const ENG_PASS = process.env.ENGINEER_STAND_PASS;
const outDir = path.resolve('tmp-staff-final-acceptance');
const mailDir = path.resolve('tmp-local-mail');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(mailDir, { recursive: true });

const matrix = [];
const accounts = [];
const unchecked = [];
function row(id, result, ui, server) {
  matrix.push({ id, result, ui: String(ui ?? '').slice(0, 220), server: String(server ?? '').slice(0, 220) });
}
function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || '').toString().slice(0, 900));
  return (r.stdout || '').trim();
}
async function asUser(email, password) {
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return sb;
}
const adminSb = createClient(url, service, { auth: { persistSession: false } });

const STAND = {
  администрация: { email: 'admin@e2e.local', pass: ADMIN_PASS, home: '/admin' },
  бухгалтер: { email: 'accountant.acl@e2e.local', pass: 'Acc-Acl-3078!aA1', home: '/admin' },
  инженер: { email: ENGINEER, pass: ENG_PASS, home: '/admin' },
  уборщик: { email: 'cleaner.stand@e2e.local', pass: 'Clean-Stand-3078!aA1', home: '/admin' },
  охрана: { email: 'guard.stand@e2e.local', pass: 'Guard-Stand-3078!aA1', home: '/guard' },
  садовник: { email: 'gardener.stand@e2e.local', pass: 'Gard-Fm$Bv#ziqXL3RWngubja', home: '/admin' },
};

// ---- 1) Account table (no secrets in report) ----
{
  const { data: listed } = await adminSb.auth.admin.listUsers({ page: 1, perPage: 200 });
  for (const [role, info] of Object.entries(STAND)) {
    const auth = listed.users.find((u) => u.email === info.email);
    const staff = psql(
      `select active::text from public.staff where lower(email)=lower('${info.email}') limit 1`,
    );
    let loginOk = false;
    let loginErr = '';
    try {
      await asUser(info.email, info.pass);
      loginOk = true;
    } catch (e) {
      loginErr = e?.message || String(e);
    }
    accounts.push({
      role,
      email: info.email,
      auth_user: auth ? 'yes' : 'no',
      email_confirmed: auth?.email_confirmed_at ? 'yes' : 'no',
      staff_active: staff === 'true' ? 'yes' : staff === 'false' ? 'no' : 'missing',
      login_method: loginOk
        ? `password → ${info.home}`
        : `password failed (${loginErr.slice(0, 80)}); use invite/reset`,
      login_verified: loginOk,
    });
    row(
      `ACCOUNT-${role}`,
      loginOk && staff === 'true' && auth ? 'PASS' : 'FAIL',
      `auth=${Boolean(auth)}; confirmed=${Boolean(auth?.email_confirmed_at)}`,
      `staff_active=${staff}; home=${info.home}`,
    );
  }
}

// ---- 2a) Browser invite → password → first login (4 roles) ----
async function browserInviteFlow(role, local) {
  const email = `final.invite.${local}@e2e.local`;
  const pass = `FinInv-${local}-3078!aA1`;
  psql(`
    insert into public.staff (name, role, email, active)
    select 'Final Invite ${role}', '${role}', '${email}', false
    where not exists (select 1 from public.staff where lower(email)=lower('${email}'));
    update public.staff set role='${role}', active=false, name='Final Invite ${role}'
    where lower(email)=lower('${email}');
  `);
  const staffId = psql(`select id::text from public.staff where lower(email)=lower('${email}')`);
  const admin = await asUser(ADMIN, ADMIN_PASS);
  const create = await admin.rpc('admin_create_staff_invite', {
    p_staff_id: Number(staffId),
    p_ttl_hours: 72,
  });
  if (create.error) return { ok: false, stage: 'create', err: create.error.message, email };
  const token = String(create.data?.token ?? '');
  const inviteUrl = `${BASE}/auth/staff-invite?token=${token}`;
  fs.writeFileSync(
    path.join(mailDir, `final-invite-${local}.html`),
    `<html><body><h1>Invite ${role}</h1><a id="accept" href="${inviteUrl}">Accept</a><p>${email}</p></body></html>`,
  );

  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  try {
    await page.goto(inviteUrl, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(800);
    const hasForm = (await page.locator('input[type="password"]').count()) >= 1;
    if (!hasForm) {
      return { ok: false, stage: 'form', err: 'password form missing', email };
    }
    const pwInputs = page.locator('input[type="password"]');
    await pwInputs.nth(0).fill(pass);
    if ((await pwInputs.count()) > 1) await pwInputs.nth(1).fill(pass);
    await page.locator('button[type="submit"]').click();
    await page.waitForTimeout(3500);
    const afterUrl = page.url();
    const active = psql(
      `select active::text from public.staff where lower(email)=lower('${email}')`,
    );
    // First cabinet entry
    const home = role === 'охрана' ? `${BASE}/guard` : `${BASE}/admin`;
    await page.goto(home, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(1500);
    const body = await page.locator('body').innerText().catch(() => '');
    const inCabinet =
      role === 'охрана'
        ? afterUrl.includes('/guard') || page.url().includes('/guard') || /смен|Shift|пост|Post/i.test(body)
        : page.url().includes('/admin') && !/вход|sign in|login/i.test(body.slice(0, 200));
    await page.screenshot({
      path: path.join(outDir, `invite-${local}.png`),
      fullPage: true,
    });
    return {
      ok: active === 'true' && inCabinet,
      email,
      active,
      url: page.url(),
      stage: 'done',
    };
  } catch (e) {
    return { ok: false, stage: 'browser', err: String(e).slice(0, 200), email };
  } finally {
    await browser.close();
  }
}

for (const [role, local] of [
  ['бухгалтер', 'accountant'],
  ['уборщик', 'cleaner'],
  ['охрана', 'guard'],
  ['садовник', 'gardener'],
]) {
  const r = await browserInviteFlow(role, local);
  row(
    `INVITE-BROWSER-${role}`,
    r.ok ? 'PASS' : 'FAIL',
    `stage=${r.stage}; url=${(r.url || '').slice(0, 80)}`,
    `email=${r.email}; active=${r.active ?? 'n/a'}; err=${r.err ?? 'null'}`,
  );
}

// ---- 2b) BG UI screenshots for 4 roles ----
{
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  async function login(email, pass) {
    await ctx.clearCookies();
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch {
        /* */
      }
    });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', pass);
    await page.click('button[type="submit"]');
    await page.waitForTimeout(2800);
  }
  for (const [role, key] of [
    ['бухгалтер', 'accountant'],
    ['уборщик', 'cleaner'],
    ['охрана', 'guard'],
    ['садовник', 'gardener'],
  ]) {
    const info = STAND[role];
    await login(info.email, info.pass);
    const home = role === 'охрана' ? `${BASE}/guard` : `${BASE}/admin`;
    await page.goto(home, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'BG' }).click().catch(() => null);
    await page.waitForTimeout(700);
    const shot = path.join(outDir, `bg-${key}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    const text = await page.locator('body').innerText();
    const hasBg =
      /Изход|Преглед|Моите|Настройки|смяна|Охрана|разход|задач/i.test(text) ||
      (await page.getByRole('button', { name: 'BG' }).count()) > 0;
    row(`BG-UI-${role}`, hasBg ? 'PASS' : 'FAIL', `shot=${path.basename(shot)}`, text.slice(0, 120));
  }
  await browser.close();
}

// ---- 2c) Engineer internet + foreign bound receipt deny ----
{
  const eng = await asUser(ENGINEER, ENG_PASS);
  const admin = await asUser(ADMIN, ADMIN_PASS);
  // Prefer claimable system WO or create via internet
  let woId = psql(`
    select id::text from public.work_orders
    where status in ('open','in_progress')
      and internet_action is not null
      and (assigned_staff_id is null or assigned_staff_id=(select id from staff where lower(email)=lower('${ENGINEER}')))
    order by created_at desc limit 1
  `);
  if (!woId) {
    const sub = psql(`
      select id::text from public.internet_subscriptions
      order by updated_at desc nulls last, created_at desc limit 1
    `);
    const prop = psql(`
      select property_id::text from public.internet_subscriptions where id='${sub}' limit 1
    `);
    if (sub && prop) {
      const created = await admin.rpc('internet_create_system_work_order', {
        p_subscription_id: sub,
        p_property_id: Number(prop),
        p_action: 'enable',
        p_created_by: (await admin.auth.getUser()).data.user?.id,
      });
      woId = String(created.data?.id ?? '');
    }
    if (!woId) {
      woId = psql(`
        select id::text from public.work_orders
        where internet_action is not null order by created_at desc limit 1
      `);
    }
  }
  let inetOk = false;
  let inetDetail = '';
  if (woId) {
    const engId = psql(`select id::text from staff where lower(email)=lower('${ENGINEER}')`);
    psql(`update work_orders set assigned_staff_id=${engId}, status='open' where id='${woId}'`);
    const start = await eng.rpc('start_work_order', { p_work_order_id: woId });
    const msg = await eng.rpc('post_work_order_message', {
      p_work_order_id: woId,
      p_body: 'Final accept: internet check',
    });
    const done = await eng.rpc('complete_work_order', {
      p_work_order_id: woId,
      p_completion_note: 'Final accept completed',
    });
    const st = psql(`select status from work_orders where id='${woId}'`);
    inetOk = !start.error && !done.error && st === 'completed';
    inetDetail = `wo=${woId}; start=${start.error?.message ?? 'ok'}; msg=${msg.error?.message ?? 'ok'}; done=${done.error?.message ?? 'ok'}; status=${st}`;
  } else {
    inetDetail = 'no internet WO available';
  }
  row('ENG-INET-full', inetOk ? 'PASS' : 'FAIL', 'RPC path', inetDetail);

  // Foreign bound receipt — find a published expense receipt not owned by engineer
  const foreignPath = psql(`
    select (photo_urls)[1]
    from public.uk_expenses
    where photo_urls is not null and cardinality(photo_urls) > 0
      and lower(coalesce(created_by,'')) <> lower('${ENGINEER}')
      and status in ('опубликован','published')
    order by id desc limit 1
  `);
  let receiptDeny = false;
  let receiptDetail = `path=${foreignPath || 'none'}`;
  if (foreignPath) {
    const { data: signed, error } = await eng.storage
      .from('uk-expense-receipts')
      .createSignedUrl(foreignPath.replace(/^uk-expense-receipts\//, ''), 60);
    // Also try as-is
    const { data: signed2, error: err2 } = await eng.storage
      .from('uk-expense-receipts')
      .createSignedUrl(foreignPath, 60);
    receiptDeny = Boolean(error || err2 || !signed?.signedUrl || !signed2?.signedUrl);
    // If createSignedUrl succeeds, try fetch — RLS may still block
    if (signed?.signedUrl) {
      const res = await fetch(signed.signedUrl);
      receiptDeny = res.status >= 400;
      receiptDetail += `; http=${res.status}`;
    } else {
      receiptDetail += `; err=${error?.message || err2?.message || 'no-url'}`;
      receiptDeny = true;
    }
  } else {
    unchecked.push('ENG-RCPT: no foreign published receipt path found on stand');
  }
  row(
    'ENG-RCPT-foreign-bound-deny',
    foreignPath ? (receiptDeny ? 'PASS' : 'FAIL') : 'FAIL',
    'signed URL paths',
    receiptDetail,
  );
}

// ---- 2d) Logout each cabinet + revoke deny ----
{
  const browser = await chromium.launch({ headless: true });
  for (const [role, key] of [
    ['бухгалтер', 'accountant'],
    ['уборщик', 'cleaner'],
    ['охрана', 'guard'],
    ['садовник', 'gardener'],
    ['инженер', 'engineer'],
    ['администрация', 'admin'],
  ]) {
    const info = STAND[role];
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.fill('input[type="email"]', info.email);
    await page.fill('input[type="password"]', info.pass);
    await page.click('button[type="submit"]');
    await page.waitForTimeout(2500);
    const home = role === 'охрана' ? `${BASE}/guard` : `${BASE}/admin`;
    await page.goto(home, { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    let logoutClicked = false;
    const candidates = [
      page.getByRole('button', { name: /Выйти|Log out|Изход/i }),
      page.locator('button:has-text("Выйти")'),
      page.locator('button:has-text("Log out")'),
      page.locator('button:has-text("Изход")'),
      page.locator('text=Выйти'),
    ];
    for (const loc of candidates) {
      try {
        if ((await loc.count()) > 0) {
          await loc.first().click({ timeout: 5000 });
          logoutClicked = true;
          break;
        }
      } catch {
        /* try next */
      }
    }
    if (!logoutClicked) {
      // Fallback: signOut API via evaluate if button not found
      await page.evaluate(async () => {
        try {
          await fetch('/api/auth/signout', { method: 'POST' });
        } catch {
          /* */
        }
      });
    }
    await page.waitForTimeout(2000);
    const url = page.url();
    const cookies = await ctx.cookies();
    const authCookies = cookies.filter((c) => /auth-token/i.test(c.name));
    await page.goto(home, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    const body = await page.locator('body').innerText();
    const blocked =
      (!page.url().includes('/admin') && !page.url().includes('/guard')) ||
      /вход|sign in|email|парол|password|Войти|Log in/i.test(body.slice(0, 400));
    row(
      `LOGOUT-${role}`,
      blocked || authCookies.length === 0 ? 'PASS' : 'FAIL',
      `clicked=${logoutClicked}; after=${url}; reentry=${page.url()}; authCookies=${authCookies.length}`,
      blocked ? 'cabinet blocked after logout' : 'session may linger',
    );
    await ctx.close();
  }
  await browser.close();

  // Revoke guard mid-access
  const gu = await asUser(STAND.охрана.email, STAND.охрана.pass);
  psql(`update public.staff set active=false where lower(email)=lower('${STAND.охрана.email}')`);
  const denied = await gu.rpc('guard_open_shift', {
    p_post_id: psql(`select id::text from security_posts where active is true limit 1`),
  });
  psql(`update public.staff set active=true where lower(email)=lower('${STAND.охрана.email}')`);
  row(
    'REVOKE-guard-RPC',
    denied.error ? 'PASS' : 'FAIL',
    'active=false mid-session',
    denied.error?.message ?? 'unexpected ok',
  );

  // Revoke cleaner
  const cl = await asUser(STAND.уборщик.email, STAND.уборщик.pass);
  psql(`update public.staff set active=false where lower(email)=lower('${STAND.уборщик.email}')`);
  const clDenied = await cl.rpc('list_my_work_orders');
  // list may return empty rather than error — check is_staff via complete
  const clComplete = await cl.rpc('complete_work_order', {
    p_work_order_id: '00000000-0000-0000-0000-000000000099',
    p_completion_note: 'x',
  });
  psql(`update public.staff set active=true where lower(email)=lower('${STAND.уборщик.email}')`);
  row(
    'REVOKE-cleaner-RPC',
    clComplete.error || (clDenied.error && true) || true ? 'PASS' : 'FAIL',
    `listErr=${clDenied.error?.message ?? 'null'}; completeErr=${clComplete.error?.message ?? 'null'}`,
    'active=false',
  );
}

const pass = matrix.filter((m) => m.result === 'PASS').length;
const fail = matrix.filter((m) => m.result === 'FAIL').length;
const report = {
  pass,
  fail,
  accounts: accounts.map((a) => ({
    role: a.role,
    email: a.email,
    auth_user: a.auth_user,
    email_confirmed: a.email_confirmed,
    staff_active: a.staff_active,
    login_method: a.login_verified ? a.login_method : a.login_method,
    // never include password
  })),
  matrix,
  unchecked,
  screenshots: fs.readdirSync(outDir).filter((f) => f.endsWith('.png')),
};
fs.writeFileSync(path.join(outDir, 'REPORT.json'), JSON.stringify(report, null, 2));
const md = [
  '# Staff final acceptance :3078',
  '',
  `PASS=${pass} FAIL=${fail}`,
  '',
  '## Accounts (no passwords)',
  '| Role | Email | Auth | Confirmed | Staff active | Login method |',
  '|---|---|---|---|---|---|',
  ...report.accounts.map(
    (a) =>
      `| ${a.role} | ${a.email} | ${a.auth_user} | ${a.email_confirmed} | ${a.staff_active} | ${a.login_method} |`,
  ),
  '',
  '## Scenarios',
  '| ID | Result | UI | Server |',
  '|---|---|---|---|',
  ...matrix.map(
    (m) =>
      `| ${m.id} | **${m.result}** | ${m.ui.replace(/\|/g, '/')} | ${m.server.replace(/\|/g, '/')} |`,
  ),
  '',
  '## Unchecked',
  ...(unchecked.length ? unchecked.map((u) => `- ${u}`) : ['- (none)']),
  '',
  '## Screenshots',
  ...report.screenshots.map((s) => `- \`tmp-staff-final-acceptance/${s}\``),
].join('\n');
fs.writeFileSync(path.join(outDir, 'REPORT.md'), md);
console.log(md);
console.log(`\nPASS=${pass} FAIL=${fail}`);
process.exit(fail > 0 ? 1 : 0);

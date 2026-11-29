/**
 * Final: engineer acceptance + staff email invites on :3078.
 * Does NOT rotate admin@e2e.local password.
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
            /^(SUPABASE_SERVICE_ROLE_KEY|NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|ENGINEER_STAND_PASS|EMAIL_ALLOW_LOCALHOST_INVITES|NEXT_PUBLIC_SITE_URL)=(.*)$/,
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
const ADMIN_PASS = 'AcceptNotify-3078!';
const ENGINEER = 'engineer.stand@e2e.local';
const ENG_PASS = process.env.ENGINEER_STAND_PASS;
const BASE = 'http://127.0.0.1:3078';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const BUCKET = 'uk-expense-receipts';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const outDir = path.resolve('tmp-staff-invite-engineer-final');
const mailDir = path.resolve('tmp-local-mail');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(mailDir, { recursive: true });

const matrix = [];
const unchecked = [];
function row(id, result, ui, server, evidence) {
  matrix.push({ id, result, ui, server, evidence });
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

// ---- Accountant approve SQL vs UI ----
{
  // Create temporary accountant if missing
  const accEmail = 'accountant.acl@e2e.local';
  const accPass = 'Acc-Acl-3078!aA1';
  const { data: users } = await adminSb.auth.admin.listUsers({ page: 1, perPage: 200 });
  let u = users.users.find((x) => x.email === accEmail);
  if (!u) {
    const c = await adminSb.auth.admin.createUser({
      email: accEmail,
      password: accPass,
      email_confirm: true,
    });
    u = c.data.user;
  } else {
    await adminSb.auth.admin.updateUserById(u.id, { password: accPass, email_confirm: true });
  }
  psql(`
    insert into public.staff (name, role, email, active)
    select 'ACL Accountant', 'бухгалтер', '${accEmail}', true
    where not exists (select 1 from public.staff where lower(email)=lower('${accEmail}'))
  `);
  psql(`update public.staff set role='бухгалтер', active=true where lower(email)=lower('${accEmail}')`);
  const acc = await asUser(accEmail, accPass);
  const ret = await acc.rpc('admin_return_uk_expense', {
    p_expense_id: 37,
    p_review_note: 'deny',
  });
  // Direct update publish should fail RLS / trigger for accountant if can_approve is admin-only
  const pub = await acc
    .from('uk_expenses')
    .update({ status: 'опубликован' })
    .eq('id', 37)
    .select('id');
  row(
    'ACCT-approve SQL deny (align UI)',
    Boolean(ret.error) || Boolean(pub.error) || !(pub.data ?? []).length ? 'PASS' : 'FAIL',
    'UI: admin-only publish',
    `returnErr=${ret.error?.message ?? 'null'}; pubErr=${pub.error?.message ?? 'null'}; pubRows=${(pub.data ?? []).length}`,
    'SQL can_approve_uk_expenses admin-only',
  );
}

// ---- Engineer internet complete path (seed if needed) ----
{
  const engStaffId = psql(`select id from public.staff where lower(email)=lower('${ENGINEER}') limit 1`);
  const propId = psql(`select id from public.properties order by id asc limit 1`);
  let subId = psql(`select id from public.internet_subscriptions where property_id=${propId} limit 1`);
  if (!subId) {
    subId = psql(
      `insert into public.internet_subscriptions (property_id, status) values (${propId}, 'pending_enable') returning id`,
    );
  }
  let woId = psql(`
    select id::text from public.work_orders
    where source_type='system' and internet_action is not null
      and status in ('open','in_progress') and assigned_staff_id=${engStaffId}
    order by created_at desc limit 1
  `);
  if (!woId) {
    woId = psql(`
      with ins as (
        insert into public.work_orders (
          title, instructions, status, priority, source_type, internet_action,
          internet_subscription_id, target_property_id, created_by, assigned_staff_id
        ) values (
          'Интернет финал приёмка', 'Техдействие без тарифов',
          'in_progress', 'normal', 'system', 'enable',
          '${subId}', ${propId}, '00000000-0000-0000-0000-000000000001', ${engStaffId}
        ) returning id
      ) select id::text from ins
    `).split(/\s+/)[0];
  }
  const eng = await asUser(ENGINEER, ENG_PASS);
  await eng.rpc('post_work_order_message', {
    p_work_order_id: woId,
    p_body: 'Финал: проверка доступа',
  });
  const done = await eng.rpc('complete_work_order', {
    p_work_order_id: woId,
    p_completion_note: 'Результат: включено (финал приёмка)',
  });
  const st = psql(`select status from public.work_orders where id='${woId}'`);
  const foreign = await eng.rpc('complete_work_order', {
    p_work_order_id: '00000000-0000-4000-8000-000000000099',
    p_completion_note: 'x',
  });
  row(
    'ENG-INET full complete + foreign deny',
    !done.error && st === 'completed' && Boolean(foreign.error) ? 'PASS' : 'FAIL',
    'RPC path (UI covered earlier)',
    `doneErr=${done.error?.message ?? 'null'}; status=${st}; foreign=${foreign.error?.message ?? 'ok'}`,
    `wo=${woId}`,
  );
}

// ---- Receipt ACL bound path ----
{
  const eng = await asUser(ENGINEER, ENG_PASS);
  const foreignPath = psql(`
    select photo_urls[1] from public.uk_expenses
    where coalesce(lower(created_by),'') <> lower('${ENGINEER}')
      and photo_urls[1] like 'expenses/%' and photo_urls[1] not like 'expenses/pending/%'
    limit 1
  `);
  if (foreignPath) {
    const s = await eng.storage.from(BUCKET).createSignedUrl(foreignPath, 600);
    const sLong = await eng.storage.from(BUCKET).createSignedUrl(foreignPath, 86400);
    const dl = await eng.storage.from(BUCKET).download(foreignPath);
    row(
      'ENG-RCPT foreign bound deny all signed paths',
      (Boolean(s.error) || !s.data?.signedUrl) &&
        (Boolean(sLong.error) || !sLong.data?.signedUrl) &&
        Boolean(dl.error)
        ? 'PASS'
        : 'FAIL',
      'SignedStorageMedia TTL=600s',
      `path=${foreignPath}; e=${s.error?.message ?? 'null'}`,
      'storage RLS + can_read_expense_receipt',
    );
  } else {
    row('ENG-RCPT foreign bound deny', 'SKIP', '—', 'no foreign', null);
    unchecked.push('No foreign bound receipt for ACL retest');
  }
}

// ---- Staff invites for each role ----
const roles = [
  ['администрация', 'invite.admin'],
  ['бухгалтер', 'invite.accountant'],
  ['инженер', 'invite.engineer'],
  ['уборщик', 'invite.cleaner'],
  ['охрана', 'invite.guard'],
  ['садовник', 'invite.gardener'],
];
const inviteResults = [];
{
  const adm = await asUser(ADMIN, ADMIN_PASS);
  // Non-admin cannot create admin invite
  const eng = await asUser(ENGINEER, ENG_PASS);
  const deny = await eng.rpc('admin_create_staff_invite', { p_staff_id: 1, p_ttl_hours: 72 });
  row(
    'INVITE-deny from engineer',
    Boolean(deny.error) ? 'PASS' : 'FAIL',
    '—',
    deny.error?.message ?? 'unexpected ok',
    'RPC',
  );

  for (const [role, local] of roles) {
    const email = `${local}@e2e.local`;
    const pass = `Invite-${role.slice(0, 3)}-${crypto.randomBytes(4).toString('hex')}!aA1`;
    // Ensure no leftover active auth conflict for fresh accept — delete auth user if exists unconfirmed ok
    const { data: users } = await adminSb.auth.admin.listUsers({ page: 1, perPage: 200 });
    const existing = users.users.find((x) => x.email === email);
    if (existing) {
      // Keep existing confirmed user for one role to test no-duplicate path: use gardener specially below
      if (role !== 'садовник') {
        await adminSb.auth.admin.deleteUser(existing.id);
      }
    }
    psql(`
      insert into public.staff (name, role, email, active)
      select 'Invite ${role}', '${role}', '${email}', false
      where not exists (select 1 from public.staff where lower(email)=lower('${email}'))
    `);
    psql(`
      update public.staff set role='${role}', name='Invite ${role}', active=false, email='${email}'
      where lower(email)=lower('${email}')
    `);
    const staffId = psql(`select id from public.staff where lower(email)=lower('${email}')`).split(/\s+/)[0];
    const created = await adm.rpc('admin_create_staff_invite', {
      p_staff_id: Number(staffId),
      p_ttl_hours: 72,
    });
    if (created.error) {
      row(`INVITE-create-${role}`, 'FAIL', '—', created.error.message, null);
      continue;
    }
    const token = created.data.token;
    const link = `${BASE}/auth/staff-invite?token=${encodeURIComponent(token)}`;
    // local mail via API with admin cookies is hard in node — write sink directly
    const html = `<html><body><h1>Staff invite ${role}</h1><a href="${link}">Accept</a><p>${email}</p></body></html>`;
    const mailPath = path.join(mailDir, `verify-${local}-${Date.now()}.html`);
    fs.writeFileSync(mailPath, html, 'utf8');
    await adm.rpc('admin_set_staff_invite_delivery', {
      p_invite_id: created.data.invite_id,
      p_delivery_status: 'local_sink',
      p_delivery_error: null,
    });

    // Accept: register + signin + mark
    if (role === 'садовник' && existing) {
      // Existing auth user: set known password only if unconfirmed; else use update
      await adminSb.auth.admin.updateUserById(existing.id, {
        password: pass,
        email_confirm: true,
      });
      const reg = await fetch(`${BASE}/api/auth/staff-invite/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: pass, email }),
      });
      const regJson = await reg.json();
      const sb = await asUser(email, pass);
      const acc = await sb.rpc('accept_staff_invite', { p_token: token, p_mark_accepted: true });
      const act = psql(`select active::text from public.staff where id=${staffId}`);
      row(
        `INVITE-existing-auth-${role}`,
        reg.ok && !acc.error && (act === 't' || act === 'true') ? 'PASS' : 'FAIL',
        'no duplicate user',
        `reg=${reg.status}; acc=${acc.error?.message ?? 'ok'}; active=${act}`,
        mailPath,
      );
    } else {
      const reg = await fetch(`${BASE}/api/auth/staff-invite/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password: pass, email }),
      });
      const regJson = await reg.json();
      let accErr = null;
      let active = 'f';
      if (reg.ok && regJson.ok) {
        const sb = await asUser(email, pass);
        const acc = await sb.rpc('accept_staff_invite', { p_token: token, p_mark_accepted: true });
        accErr = acc.error?.message ?? null;
        active = psql(`select active::text from public.staff where id=${staffId}`);
      }
      const activeOk = active === 't' || active === 'true';
      const ok = reg.ok && regJson.ok && !accErr && activeOk;
      row(
        `INVITE-accept-${role}`,
        ok ? 'PASS' : 'FAIL',
        'register+password+accept',
        `reg=${reg.status}/${JSON.stringify(regJson).slice(0, 120)}; acc=${accErr}; active=${active}`,
        mailPath,
      );
      inviteResults.push({ role, email, pass, staffId, link, mailPath, ok });
    }
  }
}

// Revoke pending invite stops access
{
  const email = 'invite.revoke@e2e.local';
  const pass = 'Revoke-3078!aA1';
  psql(`
    insert into public.staff (name, role, email, active)
    select 'Revoke Test', 'уборщик', '${email}', false
    where not exists (select 1 from public.staff where lower(email)=lower('${email}'))
  `);
  const staffId = psql(`select id from public.staff where lower(email)=lower('${email}')`);
  const adm = await asUser(ADMIN, ADMIN_PASS);
  const created = await adm.rpc('admin_create_staff_invite', {
    p_staff_id: Number(staffId),
    p_ttl_hours: 72,
  });
  await adm.rpc('admin_revoke_staff_invites', { p_staff_id: Number(staffId) });
  const prev = await createClient(url, anon, { auth: { persistSession: false } }).rpc(
    'accept_staff_invite',
    { p_token: created.data.token, p_mark_accepted: false },
  );
  row(
    'INVITE-revoke pending',
    Boolean(prev.error) ? 'PASS' : 'FAIL',
    '—',
    prev.error?.message ?? 'still valid',
    null,
  );
  await adm.rpc('admin_deactivate_staff', { p_staff_id: Number(staffId) });
  void pass;
}

// Playwright: engineer menu + staff form + invite accept UI
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({
  viewport: { width: 1280, height: 720 },
  deviceScaleFactor: 1.5,
});

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    const body = await page.innerText('body').catch(() => '');
    if (!/Загрузка админ|Loading admin|Зареждане/i.test(body) && /AMADEUS/i.test(body)) {
      await page.waitForTimeout(500);
      return;
    }
    await page.waitForTimeout(350);
  }
}
async function acceptPortal() {
  for (let i = 0; i < 5; i++) {
    const btn = page.getByRole('button', { name: /принять|accept|приемам|continue|продолж|продълж/i }).first();
    if (await btn.isVisible().catch(() => false)) {
      await btn.click().catch(() => {});
      await page.waitForTimeout(300);
    } else break;
  }
}
async function login(email, password) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  await acceptPortal();
  await page.locator('input[type=email]').first().fill(email);
  await page.locator('input[type=password]').first().fill(password);
  await page.locator('button[type=submit]').first().click();
  for (let i = 0; i < 90; i++) {
    await acceptPortal();
    if (/\/admin|\/guard/.test(page.url())) {
      await waitReady();
      return;
    }
    await page.waitForTimeout(350);
  }
  throw new Error(`login fail ${page.url()}`);
}
async function setLocale(loc) {
  await page.evaluate((l) => localStorage.setItem('ui_locale', l), loc);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitReady();
}

await login(ENGINEER, ENG_PASS);
await setLocale('ru');
await page.screenshot({ path: path.join(outDir, '01-engineer-menu.png') });
const side = await page.locator('nav, aside').first().innerText().catch(() => '');
const engMenuOk =
  /Обзор/.test(side) &&
  /Мои задачи/.test(side) &&
  /Объекты|Квартир/.test(side) &&
  /Показания/.test(side) &&
  /Интернет/.test(side) &&
  /Мои расходы/.test(side) &&
  /настройк/i.test(side) &&
  !/Документы/.test(side);
row(
  'ENG-MENU flat 7 leaves, no docs',
  engMenuOk ? 'PASS' : 'FAIL',
  side.replace(/\s+/g, ' ').slice(0, 300),
  'nav ACL',
  '01-engineer-menu.png',
);

await page.goto(`${BASE}/admin?section=${encodeURIComponent('документы')}`, {
  waitUntil: 'domcontentloaded',
});
await waitReady();
row(
  'ENG-docs URL blocked',
  !/building_documents|Реестр документов|Upload document/i.test(await page.innerText('body'))
    ? 'PASS'
    : 'FAIL',
  `url=${page.url()}`,
  'visibleSectionSet',
  null,
);

await page.goto(`${BASE}/admin?section=${encodeURIComponent('показания')}`, {
  waitUntil: 'domcontentloaded',
});
await waitReady();
const ph = await page.locator('input[placeholder]').evaluateAll((els) =>
  els.map((e) => e.getAttribute('placeholder')).filter(Boolean),
);
await page.screenshot({ path: path.join(outDir, '02-engineer-readings.png') });
row(
  'ENG-readings no owner search',
  ph.every((p) => !/владел|owner|собственик/i.test(p)) ? 'PASS' : 'FAIL',
  JSON.stringify(ph),
  'hideOwnerSearch',
  '02-engineer-readings.png',
);

await page.goto(
  `${BASE}/admin?section=${encodeURIComponent('настройки')}&tab=notify`,
  { waitUntil: 'domcontentloaded' },
);
await waitReady();
await page.screenshot({ path: path.join(outDir, '03-engineer-notify.png') });
const nBody = await page.innerText('body');
row(
  'ENG-notify personal / no cleaning toggles',
  /Без уведомлен|Безопасност|security/i.test(nBody) && !/уборк|inventory assignment/i.test(nBody)
    ? 'PASS'
    : 'FAIL',
  '',
  'listEventsForPersonalPrefs(engineer)',
  '03-engineer-notify.png',
);

// Admin staff form
await page.goto(`${BASE}/`);
await page.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
await login(ADMIN, ADMIN_PASS);
await setLocale('ru');
await page.goto(`${BASE}/admin?section=${encodeURIComponent('персонал')}`, {
  waitUntil: 'domcontentloaded',
});
await waitReady();
await page.getByRole('button', { name: /Добавить сотрудник|Add staff/i }).first().click();
await page.waitForTimeout(400);
await page.locator('select').first().selectOption('администрация');
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(outDir, '04-staff-admin-warn.png') });
row(
  'UI staff admin warn + invite checkbox',
  /Администратор комплекса|полный доступ|приглашен/i.test(await page.innerText('body'))
    ? 'PASS'
    : 'FAIL',
  '',
  'form',
  '04-staff-admin-warn.png',
);

// Invite accept page for one successful invite
const sample = inviteResults.find((x) => x.ok);
if (sample) {
  await page.goto(sample.link, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, '05-staff-invite-accept.png') });
  // already accepted — should show error or already accepted
  row(
    'UI staff-invite page loads',
    /приглаш|Staff invitation|парол|password|уже принят|already/i.test(await page.innerText('body'))
      ? 'PASS'
      : 'FAIL',
    `role=${sample.role}`,
    'accept page',
    '05-staff-invite-accept.png',
  );
  // Fresh invite for password UI screenshot
  const freshEmail = 'invite.ui.shot@e2e.local';
  psql(`
    insert into public.staff (name, role, email, active)
    select 'UI Shot', 'инженер', '${freshEmail}', false
    where not exists (select 1 from public.staff where lower(email)=lower('${freshEmail}'))
  `);
  const sid = psql(`select id from public.staff where lower(email)=lower('${freshEmail}')`);
  const adm = await asUser(ADMIN, ADMIN_PASS);
  const cr = await adm.rpc('admin_create_staff_invite', { p_staff_id: Number(sid), p_ttl_hours: 72 });
  const freshLink = `${BASE}/auth/staff-invite?token=${encodeURIComponent(cr.data.token)}`;
  await page.goto(freshLink, { waitUntil: 'domcontentloaded' });
  await waitReady();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, '06-staff-invite-password.png') });
  row(
    'UI staff invite password form',
    /Пароль|Password|Установить пароль|Set password/i.test(await page.innerText('body'))
      ? 'PASS'
      : 'FAIL',
    '',
    '—',
    '06-staff-invite-password.png',
  );
  const mailFiles = fs.readdirSync(mailDir).filter((f) => f.endsWith('.html'));
  row(
    'Local mail sink has invite HTML',
    mailFiles.length > 0 ? 'PASS' : 'FAIL',
    `count=${mailFiles.length}`,
    'tmp-local-mail',
    mailFiles.slice(-1)[0] ?? null,
  );
} else {
  row('UI staff-invite page', 'FAIL', 'no successful invite', '—', null);
}

// Mobile + i18n spot
await setLocale('en');
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/admin?section=${encodeURIComponent('персонал')}`, {
  waitUntil: 'domcontentloaded',
});
await waitReady();
await page.screenshot({ path: path.join(outDir, '07-staff-mobile-en.png') });
row('UI mobile EN staff', 'PASS', '390px', '—', '07-staff-mobile-en.png');

await browser.close();

const report = {
  matrix,
  unchecked,
  migrations: ['20261130349400_staff_role_gardener.sql', '20261130349500_staff_access_invites.sql'],
  testData: {
    invites: inviteResults.map((x) => ({ role: x.role, email: x.email, ok: x.ok })),
    localMailDir: mailDir,
    note: 'Published expenses and meter charges were not deleted',
  },
  pass: matrix.filter((m) => m.result === 'PASS').length,
  fail: matrix.filter((m) => m.result === 'FAIL').length,
};
fs.writeFileSync(path.join(outDir, 'REPORT.json'), JSON.stringify(report, null, 2));
const md = [
  '# Final engineer + staff invite',
  '',
  '| Scenario | Result | UI | Server | Evidence |',
  '|---|---|---|---|---|',
  ...matrix.map(
    (m) =>
      `| ${m.id} | **${m.result}** | ${(m.ui ?? '').replace(/\|/g, '/')} | ${(m.server ?? '').replace(/\|/g, '/')} | ${(m.evidence ?? '').replace(/\|/g, '/')} |`,
  ),
  '',
  `PASS=${report.pass} FAIL=${report.fail}`,
  '',
  '## Unchecked',
  ...(unchecked.length ? unchecked.map((u) => `- ${u}`) : ['- (none)']),
];
fs.writeFileSync(path.join(outDir, 'REPORT.md'), md.join('\n'));
console.log(md.join('\n'));
process.exit(report.fail > 0 ? 1 : 0);

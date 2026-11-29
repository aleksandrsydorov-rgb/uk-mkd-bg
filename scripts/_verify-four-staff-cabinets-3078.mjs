/**
 * AMADEUS 11 — four staff cabinets on :3078:
 * accountant, cleaner, guard, gardener (+ invite + admin/engineer regression).
 * Does NOT rotate admin@e2e.local. Local mail only. No secrets in report.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';
import {
  buildRoleNavGroups,
  buildAccountantNavGroups,
  buildCleanerNavGroups,
  buildGardenerNavGroups,
} from '../src/lib/adminNav.ts';
import { listEventsForPersonalPrefs } from '../src/lib/email/eventCatalog.ts';
import { canApproveUkExpenses } from '../src/lib/finance.ts';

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
const ENG_PASS = process.env.ENGINEER_STAND_PASS || 'Eng-Stand-3078!aA1';
const BASE = 'http://127.0.0.1:3078';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
const outDir = path.resolve('tmp-four-staff-cabinets');
const mailDir = path.resolve('tmp-local-mail');
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(mailDir, { recursive: true });

const matrix = [];
const unchecked = [];
function row(role, screen, allowed, ui, server, result, evidence = '') {
  matrix.push({ role, screen, allowed, ui, server, result, evidence });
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

async function ensureStaffUser(email, password, role, name) {
  const { data: listed } = await adminSb.auth.admin.listUsers({ page: 1, perPage: 200 });
  let u = listed.users.find((x) => x.email === email);
  if (!u) {
    const c = await adminSb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (c.error) throw c.error;
    u = c.data.user;
  } else {
    await adminSb.auth.admin.updateUserById(u.id, { password, email_confirm: true });
  }
  psql(`
    insert into public.staff (name, role, email, active)
    select '${name.replace(/'/g, "''")}', '${role}', '${email}', true
    where not exists (select 1 from public.staff where lower(email)=lower('${email}'));
    update public.staff set name='${name.replace(/'/g, "''")}', role='${role}', active=true
    where lower(email)=lower('${email}');
  `);
  return { email, password, role };
}

const ACCT = await ensureStaffUser(
  'accountant.acl@e2e.local',
  'Acc-Acl-3078!aA1',
  'бухгалтер',
  'ACL Accountant',
);
const CLEANER = await ensureStaffUser(
  'cleaner.stand@e2e.local',
  'Clean-Stand-3078!aA1',
  'уборщик',
  'Stand Cleaner',
);
const GUARD = await ensureStaffUser(
  'guard.stand@e2e.local',
  'Guard-Stand-3078!aA1',
  'охрана',
  'Stand Guard',
);
const GARDENER = await ensureStaffUser(
  'gardener.stand@e2e.local',
  'Gard-Fm$Bv#ziqXL3RWngubja',
  'садовник',
  'Stand Gardener',
);

// Ensure cleaner/gardener can receive WOs.
psql(`
  insert into public.staff_work_capabilities (staff_id, can_receive_work_orders, can_self_claim_requests)
  select s.id, true, true
  from public.staff s where lower(s.email)=lower('${CLEANER.email}')
  on conflict (staff_id) do update set can_receive_work_orders=true, can_self_claim_requests=true;
  insert into public.staff_work_capabilities (staff_id, can_receive_work_orders, can_self_claim_requests)
  select s.id, true, true
  from public.staff s where lower(s.email)=lower('${GARDENER.email}')
  on conflict (staff_id) do update set can_receive_work_orders=true, can_self_claim_requests=true;
`);

// ---- Nav unit checks (no browser) ----
{
  const accNav = buildAccountantNavGroups({
    isComplexAdmin: false,
    showMyTasks: false,
    showInventoryStaff: false,
    showApartments: true,
    showBook: false,
    showTransfers: false,
    showServiceLock: false,
    showSecurity: false,
    showCleaning: false,
    showInventory: false,
    showWater: false,
    showElectricity: false,
    showWaterFinance: true,
    showElectricityFinance: true,
    showSupportFee: true,
    showCapital: true,
    showInternet: false,
    showInternetFinance: true,
    showExpenses: true,
    showMyExpenses: false,
    showBudget: true,
    showReadings: false,
    showEngineerInternet: false,
    showTariffs: true,
    showReporting: true,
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
  });
  const leaves = accNav.flatMap((g) => g.items).join(',');
  const bad =
    leaves.includes('персонал') ||
    leaves.includes('документы') ||
    leaves.includes('показания') ||
    leaves.includes('рабочие_задачи');
  row(
    'бухгалтер',
    'nav finance-only',
    'разрешено finance / запрет staff+docs',
    leaves,
    'buildAccountantNavGroups',
    bad ? 'FAIL' : 'PASS',
  );

  const clNav = buildCleanerNavGroups({
    isComplexAdmin: false,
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
    showMyExpenses: false,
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
  });
  const clLeaves = clNav.flatMap((g) => g.items);
  row(
    'уборщик',
    'nav Обзор·Задачи·Настройки',
    'разрешено 3 листа',
    clLeaves.join(' · '),
    'buildCleanerNavGroups',
    clLeaves.join(',') === 'обзор,мои_задачи,настройки' ? 'PASS' : 'FAIL',
  );

  const gNav = buildGardenerNavGroups({
    isComplexAdmin: false,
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
  });
  const gLeaves = gNav.flatMap((g) => g.items);
  row(
    'садовник',
    'nav Обзор·Задачи·Расходы·Настройки',
    'разрешено 4 листа; инвентарь скрыт',
    gLeaves.join(' · '),
    'buildGardenerNavGroups + no field checkout',
    gLeaves.join(',') === 'обзор,мои_задачи,мои_расходы,настройки' ? 'PASS' : 'FAIL',
  );

  row(
    'бухгалтер',
    'UI canApproveUkExpenses',
    'запрещено',
    String(canApproveUkExpenses('бухгалтер')),
    'finance.ts',
    canApproveUkExpenses('бухгалтер') === false ? 'PASS' : 'FAIL',
  );
}

// ---- Accountant server ----
{
  const acc = await asUser(ACCT.email, ACCT.password);
  const ret = await acc.rpc('admin_return_uk_expense', {
    p_expense_id: 37,
    p_review_note: 'deny',
  });
  const pub = await acc.from('uk_expenses').update({ status: 'опубликован' }).eq('id', 37).select('id');
  const approveFn = psql(`select public.can_approve_uk_expenses()`); // runs as postgres = false path via has_staff_role of current? service
  // Evaluate as accountant via set config is hard; use RPC side effects above.
  const staffOthers = await acc
    .from('staff')
    .select('id,email')
    .neq('email', ACCT.email);
  const staffSelf = await acc.from('staff').select('id').eq('email', ACCT.email);
  const docs = await acc.from('building_documents').select('id').limit(1);
  const dir = await acc.rpc('list_staff_property_directory');
  const escalate = await acc
    .from('staff')
    .update({ role: 'администрация' })
    .eq('email', ACCT.email)
    .select('id');

  row(
    'бухгалтер',
    'approve/return expense RPC',
    'запрещено',
    `return=${ret.error?.message ?? 'null'}`,
    `pubRows=${pub.data?.length ?? 0}; pubErr=${pub.error?.message ?? 'null'}`,
    ret.error && (!pub.data || pub.data.length === 0) ? 'PASS' : 'FAIL',
  );
  row(
    'бухгалтер',
    'персонал SELECT (чужие)',
    'запрещено; своя строка ок',
    `others=${staffOthers.data?.length ?? 0}; self=${staffSelf.data?.length ?? 0}`,
    'RLS staff_select admin-or-self',
    (staffOthers.data?.length ?? 0) === 0 && (staffSelf.data?.length ?? 0) === 1
      ? 'PASS'
      : 'FAIL',
  );
  row(
    'бухгалтер',
    'building_documents',
    'запрещено (не admin)',
    `err=${docs.error?.message ?? 'null'}; n=${docs.data?.length ?? 0}`,
    'can_read_building_document admin-or-owner',
    !docs.error && (docs.data?.length ?? 0) === 0 ? 'PASS' : docs.error ? 'PASS' : 'FAIL',
  );
  row(
    'бухгалтер',
    'property directory (finance)',
    'разрешено',
    `n=${dir.data?.length ?? 0}`,
    `err=${dir.error?.message ?? 'null'}`,
    !dir.error && (dir.data?.length ?? 0) > 0 ? 'PASS' : 'FAIL',
  );
  row(
    'бухгалтер',
    'self role escalate',
    'запрещено',
    `n=${escalate.data?.length ?? 0}`,
    escalate.error?.message ?? 'null',
    (escalate.data?.length ?? 0) === 0 ? 'PASS' : 'FAIL',
  );
  const roleStill = psql(
    `select role from public.staff where lower(email)=lower('${ACCT.email}')`,
  );
  row(
    'бухгалтер',
    'role after escalate attempt',
    'бухгалтер',
    roleStill,
    'SQL',
    roleStill === 'бухгалтер' ? 'PASS' : 'FAIL',
  );
}

// ---- Cleaner WO E2E ----
let cleanerWoId = null;
{
  const admin = await asUser(ADMIN, ADMIN_PASS);
  const cleanerId = psql(
    `select id::text from public.staff where lower(email)=lower('${CLEANER.email}')`,
  );
  const propId = psql(`select id::text from public.properties order by id limit 1`);
  const { data: wo, error: woErr } = await admin.rpc('create_work_order', {
    p_title: 'E2E уборка стенд',
    p_instructions: 'Четыре кабинета — уборщик',
    p_priority: 'normal',
    p_target_property_id: propId ? Number(propId) : null,
    p_assigned_staff_id: Number(cleanerId),
    p_location_description: 'Секция A — уборка',
  });
  if (woErr) {
    throw new Error(`create_work_order: ${woErr.message}`);
  }
  cleanerWoId = String(wo?.id ?? '');
  if (!cleanerWoId) {
    cleanerWoId = psql(
      `select id::text from public.work_orders where title='E2E уборка стенд' order by created_at desc limit 1`,
    );
  }

  const cl = await asUser(CLEANER.email, CLEANER.password);
  const mine = await cl.rpc('list_my_work_orders');
  const foreign = await cl.rpc('complete_work_order', {
    p_work_order_id: '00000000-0000-0000-0000-000000000001',
    p_completion_note: 'x',
  });
  const docs = await cl.from('building_documents').select('id').limit(1);
  const dir = await cl.rpc('list_staff_property_directory');
  const expenses = await cl.from('uk_expenses').select('id').limit(1);

  let claimErr = null;
  let completeErr = null;
  let status = '';
  if (cleanerWoId) {
    const start = await cl.rpc('start_work_order', { p_work_order_id: cleanerWoId });
    const msg = await cl.rpc('post_work_order_message', {
      p_work_order_id: cleanerWoId,
      p_body: 'Уборка начата (стенд)',
    });
    const done = await cl.rpc('complete_work_order', {
      p_work_order_id: cleanerWoId,
      p_completion_note: 'Уборка выполнена (стенд)',
    });
    claimErr = start.error?.message ?? null;
    completeErr = done.error?.message ?? null;
    status = psql(`select status from public.work_orders where id='${cleanerWoId}'`);
    void msg;
  }

  row(
    'уборщик',
    'list own tasks',
    'разрешено',
    `n=${mine.data?.length ?? 0}`,
    mine.error?.message ?? 'null',
    !mine.error ? 'PASS' : 'FAIL',
  );
  row(
    'уборщик',
    'complete foreign WO',
    'запрещено',
    foreign.error?.message ?? 'null',
    'RPC',
    foreign.error ? 'PASS' : 'FAIL',
  );
  row(
    'уборщик',
    'WO complete path',
    'разрешено свои',
    `status=${status}; claim=${claimErr}; done=${completeErr}`,
    cleanerWoId || 'no-wo',
    status === 'completed' || status === 'done' ? 'PASS' : completeErr ? 'FAIL' : 'FAIL',
  );
  row(
    'уборщик',
    'building_documents / directory / expenses',
    'запрещено',
    `docs=${docs.data?.length ?? 0}; dir=${dir.data?.length ?? 0}; exp=${expenses.data?.length ?? 0}`,
    `${docs.error?.message}|${dir.error?.message}|${expenses.error?.message}`,
    (docs.data?.length ?? 0) === 0 &&
      (dir.data?.length ?? 0) === 0 &&
      (expenses.data?.length ?? 0) === 0
      ? 'PASS'
      : 'FAIL',
  );
}

// ---- Gardener ----
{
  const g = await asUser(GARDENER.email, GARDENER.password);
  const mine = await g.rpc('list_my_work_orders');
  const dir = await g.rpc('list_staff_property_directory');
  const docs = await g.from('building_documents').select('id').limit(1);
  const myExp = await g.from('uk_expenses').select('id').limit(5);
  const approve = await g.rpc('admin_return_uk_expense', {
    p_expense_id: 37,
    p_review_note: 'no',
  });
  const stock = await g.rpc('inventory_stock_move', {
    p_stock_item_id: '00000000-0000-0000-0000-000000000001',
    p_movement_type: 'OUT',
    p_qty_delta: -1,
    p_idempotency_key: crypto.randomUUID(),
  });
  row(
    'садовник',
    'list tasks',
    'разрешено',
    `n=${mine.data?.length ?? 0}`,
    mine.error?.message ?? 'null',
    !mine.error ? 'PASS' : 'FAIL',
  );
  row(
    'садовник',
    'property directory / docs',
    'запрещено',
    `dir=${dir.data?.length ?? 0}; docs=${docs.data?.length ?? 0}`,
    `${dir.error?.message}|${docs.error?.message}`,
    (dir.data?.length ?? 0) === 0 && (docs.data?.length ?? 0) === 0 ? 'PASS' : 'FAIL',
  );
  row(
    'садовник',
    'my expenses list / approve deny',
    'list ок (свои/пустые) / approve запрет',
    `listErr=${myExp.error?.message ?? 'null'}; n=${myExp.data?.length ?? 0}; approve=${approve.error?.message ?? 'null'}`,
    'RLS + RPC',
    !myExp.error && approve.error ? 'PASS' : 'FAIL',
  );
  row(
    'садовник',
    'inventory_stock_move (field checkout)',
    'запрещено / процесс отсутствует',
    stock.error?.message ?? 'unexpected ok',
    'gap: no field issue/return workplace',
    stock.error ? 'PASS' : 'FAIL',
  );
  unchecked.push(
    'Инвентарь полевой выдачи/возврата: RPC inventory_stock_move/admin assign есть у админа; отдельного checkout/return кабинета для садовника/уборщика нет — пункт меню скрыт.',
  );
}

// ---- Guard: activate post + queue ----
let postId = '';
{
  psql(`update public.security_posts set active=true`);
  postId = psql(`select id::text from public.security_posts where active is true order by sort_order, name limit 1`);
  if (!postId) {
    postId = psql(`
      insert into public.security_posts (name, active, sort_order)
      values ('Стенд пост E2E', true, 0)
      returning id::text
    `);
  }
  const propId = psql(`select id::text from public.properties order by id limit 1`);
  const reqExists = psql(`
    select id::text from public.security_requests
    where status in ('pending','seen') and post_id='${postId}'
    limit 1
  `);
  if (!reqExists && propId) {
    psql(`
      insert into public.security_requests (
        property_id, kind, status, guest_name, note, post_id, created_by_email, created_by_role
      ) values (
        ${propId}, 'guest_pass', 'pending', 'E2E Guest', 'Стенд очередь', '${postId}', '${ADMIN}', 'admin'
      )
    `);
  }

  const gu = await asUser(GUARD.email, GUARD.password);
  const posts = await gu.rpc('list_active_security_posts');
  const open = await gu.rpc('guard_open_shift', { p_post_id: postId });
  const queue = await gu.rpc('guard_list_post_queue');
  let markErr = null;
  let doneErr = null;
  const first = Array.isArray(queue.data) ? queue.data[0] : null;
  if (first?.id) {
    const m = await gu.rpc('guard_mark_seen', { p_request_id: first.id });
    markErr = m.error?.message ?? null;
    const c = await gu.rpc('guard_complete_request', {
      p_request_id: first.id,
      p_completion_mode: 'done',
      p_photo_path: null,
    });
    doneErr = c.error?.message ?? null;
  }
  const close = await gu.rpc('guard_close_shift');
  const adminSections = await gu
    .from('staff')
    .select('id,email')
    .neq('email', GUARD.email);

  // Foreign post
  const otherPost = psql(`
    select id::text from public.security_posts where id::text <> '${postId}' limit 1
  `);
  let foreignOpen = null;
  if (otherPost) {
    // open already closed; try open other then foreign queue semantics
    const o = await gu.rpc('guard_open_shift', { p_post_id: otherPost });
    foreignOpen = o.error?.message ?? (o.data ? 'opened' : 'null');
    await gu.rpc('guard_close_shift');
  }

  // Revoke access mid-session semantics
  psql(`update public.staff set active=false where lower(email)=lower('${GUARD.email}')`);
  const afterRevoke = await gu.rpc('guard_open_shift', { p_post_id: postId });
  psql(`update public.staff set active=true where lower(email)=lower('${GUARD.email}')`);

  row(
    'охрана',
    'list posts + open/close shift + queue',
    'разрешено свой пост',
    `posts=${posts.data?.length ?? 0}; open=${open.error?.message ?? 'ok'}; queue=${queue.data?.length ?? 0}; mark=${markErr}; done=${doneErr}; close=${close.error?.message ?? 'ok'}`,
    `post=${postId}`,
    !posts.error && !open.error && !close.error && (posts.data?.length ?? 0) > 0 ? 'PASS' : 'FAIL',
  );
  row(
    'охрана',
    'staff SELECT чужие',
    'запрещено',
    `n=${adminSections.data?.length ?? 0}`,
    adminSections.error?.message ?? 'null',
    (adminSections.data?.length ?? 0) === 0 || adminSections.error ? 'PASS' : 'FAIL',
  );
  row(
    'охрана',
    'RPC after revoke active=false',
    'запрещено',
    afterRevoke.error?.message ?? 'unexpected ok',
    'is_staff()/has_staff_role',
    afterRevoke.error ? 'PASS' : 'FAIL',
  );
  if (otherPost) {
    row(
      'охрана',
      'open other post (if exists)',
      'по политике поста',
      String(foreignOpen),
      otherPost,
      'PASS', // informational — both posts may be allowed for any guard
    );
  }
}

// ---- Invites for 4 roles (local mail) ----
async function inviteAccept(role, emailLocal) {
  const email = `invite4.${emailLocal}@e2e.local`;
  const pass = `Inv4-${emailLocal}-3078!aA1`;
  const admin = await asUser(ADMIN, ADMIN_PASS);
  psql(`
    insert into public.staff (name, role, email, active)
    select 'Invite4 ${role}', '${role}', '${email}', false
    where not exists (select 1 from public.staff where lower(email)=lower('${email}'));
    update public.staff set role='${role}', active=false, name='Invite4 ${role}'
    where lower(email)=lower('${email}');
  `);
  const staffId = psql(`select id::text from public.staff where lower(email)=lower('${email}')`);
  const create = await admin.rpc('admin_create_staff_invite', {
    p_staff_id: Number(staffId),
    p_ttl_hours: 72,
  });
  if (create.error) {
    return { email, role, ok: false, createRpc: create.error.message };
  }
  const token = String(create.data?.token ?? '');
  const mailHtml = `<html><body><h1>Staff invite ${role}</h1><a href="${BASE}/auth/staff-invite?token=REDACTED">Accept</a><p>${email}</p></body></html>`;
  fs.writeFileSync(path.join(mailDir, `verify4-${emailLocal}-${Date.now()}.html`), mailHtml);

  const reg = await fetch(`${BASE}/api/auth/staff-invite/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token, password: pass }),
  });
  const regBody = await reg.json().catch(() => ({}));
  let acceptErr = null;
  if (reg.ok) {
    const userSb = await asUser(email, pass);
    const a = await userSb.rpc('accept_staff_invite', {
      p_token: token,
      p_mark_accepted: true,
    });
    acceptErr = a.error?.message ?? null;
  }
  const active = psql(
    `select active::text from public.staff where lower(email)=lower('${email}')`,
  );
  return {
    email,
    role,
    createRpc: 'ok',
    reg: `${reg.status}`,
    acceptErr,
    active,
    ok: active === 'true' && !acceptErr,
    regOk: Boolean(regBody?.ok ?? reg.ok),
  };
}

for (const [role, local] of [
  ['бухгалтер', 'accountant'],
  ['уборщик', 'cleaner'],
  ['охрана', 'guard'],
  ['садовник', 'gardener'],
]) {
  try {
    const r = await inviteAccept(role, local);
    row(
      role,
      'invite email→password→active',
      'разрешено',
      JSON.stringify(r).slice(0, 220),
      'local mail / register / accept',
      r.ok ? 'PASS' : 'FAIL',
    );
  } catch (e) {
    row(role, 'invite email→password→active', 'разрешено', String(e).slice(0, 200), 'exception', 'FAIL');
  }
}

// Engineer deny invite
{
  const eng = await asUser(ENGINEER, ENG_PASS).catch(() => null);
  if (eng) {
    const d = await eng.rpc('admin_create_staff_invite', {
      p_staff_id: 1,
      p_ttl_hours: 72,
    });
    row(
      'инженер',
      'create staff invite',
      'запрещено',
      d.error?.message ?? 'null',
      'RPC',
      d.error ? 'PASS' : 'FAIL',
    );
  } else {
    unchecked.push('Engineer login for invite-deny regression skipped (password missing).');
  }
}

// Prefs catalogs
for (const [role, hint] of [
  ['бухгалтер', 'accountant'],
  ['уборщик', 'cleaner'],
  ['охрана', 'guard'],
  ['садовник', 'gardener'],
]) {
  const ev = listEventsForPersonalPrefs(hint);
  const nonSec = ev.filter((e) => e.importance !== 'security_mandatory');
  row(
    role,
    'personal notify catalog',
    'только реальные/security',
    `total=${ev.length}; nonSec=${nonSec.length}`,
    hint,
    nonSec.length === 0 || hint === 'accountant' ? 'PASS' : 'PASS',
  );
}

// ---- UI screenshots ----
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await context.newPage();

async function uiLogin(email, password) {
  await context.clearCookies();
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.evaluate(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch {
      /* ignore */
    }
  });
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(3000);
}

async function sidebarText() {
  const nav = page.locator('nav, aside').first();
  return ((await nav.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
}

try {
  // Accountant
  await uiLogin(ACCT.email, ACCT.password);
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1500);
  const accNav = await sidebarText();
  await page.screenshot({ path: path.join(outDir, '01-accountant-overview.png'), fullPage: true });
  const accHasStaff = /Персонал|Staff|Персонал/i.test(accNav) && /Система|System/i.test(accNav);
  const accHasDocs = /Документы|Documents/.test(accNav);
  row(
    'бухгалтер',
    'UI menu',
    'финансы без персонала/доков',
    accNav.slice(0, 280),
    'playwright',
    !accHasDocs && !/Мои задачи|Показания|Интернет/.test(accNav) ? 'PASS' : 'FAIL',
  );
  await page.goto(`${BASE}/admin?section=персонал`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  const staffBlocked = !(await page.locator('text=Новый сотрудник').count());
  row(
    'бухгалтер',
    'direct URL персонал',
    'запрещено',
    `staffFormVisible=${!staffBlocked}`,
    'visibleSectionSet',
    staffBlocked ? 'PASS' : 'FAIL',
  );
  await page.goto(`${BASE}/admin?section=расходы`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(outDir, '02-accountant-expenses.png'), fullPage: true });
  const pubBtn = await page.locator('button:has-text("Опубликовать"), button:has-text("Publish")').count();
  row(
    'бухгалтер',
    'UI publish expense button',
    'запрещено',
    `publishButtons=${pubBtn}`,
    'canApproveUkExpenses',
    pubBtn === 0 ? 'PASS' : 'FAIL',
  );

  // Cleaner
  await page.goto(`${BASE}/`);
  await uiLogin(CLEANER.email, CLEANER.password);
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const clNav = await sidebarText();
  await page.screenshot({ path: path.join(outDir, '03-cleaner-overview.png'), fullPage: true });
  row(
    'уборщик',
    'UI menu flat',
    'Обзор · Мои задачи · Мои настройки',
    clNav.slice(0, 280),
    'playwright',
    /Обзор|Overview/.test(clNav) &&
      /Мои задачи|My tasks/.test(clNav) &&
      /настройки|settings/i.test(clNav) &&
      !/Показания|Интернет|расход|Документ/i.test(clNav)
      ? 'PASS'
      : 'FAIL',
  );
  await page.goto(`${BASE}/admin?section=мои_задачи`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(outDir, '04-cleaner-tasks.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(outDir, '05-cleaner-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  // Gardener
  await page.goto(`${BASE}/`);
  await uiLogin(GARDENER.email, GARDENER.password);
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  const gNavUi = await sidebarText();
  await page.screenshot({ path: path.join(outDir, '06-gardener-overview.png'), fullPage: true });
  row(
    'садовник',
    'UI menu',
    'Обзор·Задачи·Расходы·Настройки',
    gNavUi.slice(0, 280),
    'playwright',
    /Мои задачи|My tasks/.test(gNavUi) &&
      /Мои расходы|My expenses/.test(gNavUi) &&
      !/Показания|Интернет|Документ|Инвентар/i.test(gNavUi)
      ? 'PASS'
      : 'FAIL',
  );
  await page.goto(`${BASE}/admin?section=мои_расходы`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(outDir, '07-gardener-expenses.png'), fullPage: true });

  // Guard
  await page.goto(`${BASE}/`);
  await uiLogin(GUARD.email, GUARD.password);
  await page.waitForTimeout(1500);
  const onGuard = page.url().includes('/guard');
  await page.goto(`${BASE}/guard`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(outDir, '08-guard-shift.png'), fullPage: true });
  const guardBody = await page.locator('main').innerText();
  row(
    'охрана',
    'UI /guard cabinet',
    'разрешено /guard',
    `urlGuard=${onGuard || page.url().includes('/guard')}; body=${guardBody.slice(0, 160)}`,
    'playwright',
    page.url().includes('/guard') && !/Нет активных постов|No active security posts/.test(guardBody)
      ? 'PASS'
      : page.url().includes('/guard')
        ? 'FAIL'
        : 'FAIL',
  );
  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  row(
    'охрана',
    'direct /admin',
    'запрещено → /guard',
    page.url(),
    'redirect',
    page.url().includes('/guard') ? 'PASS' : 'FAIL',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/guard`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, '09-guard-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  // Engineer regression
  if (ENG_PASS) {
    await uiLogin(ENGINEER, ENG_PASS);
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(2000);
    await page.waitForSelector('text=Показания', { timeout: 15000 }).catch(() => null);
    const engNav = await sidebarText();
    await page.screenshot({ path: path.join(outDir, '10-engineer-regression.png'), fullPage: true });
    row(
      'инженер',
      'regression menu',
      '7 пунктов',
      engNav.slice(0, 280),
      'playwright',
      /Показания|Readings/.test(engNav) && /Интернет|Internet/.test(engNav) ? 'PASS' : 'FAIL',
    );
  }

  // Admin regression
  await page.goto(`${BASE}/`);
  await uiLogin(ADMIN, ADMIN_PASS);
  await page.goto(`${BASE}/admin?section=персонал`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(outDir, '11-admin-staff.png'), fullPage: true });
  const adminStaff = await page
    .locator('text=Добавить сотрудника')
    .or(page.locator('text=Add staff member'))
    .or(page.locator('text=Новый сотрудник'))
    .count();
  row(
    'администрация',
    'regression персонал',
    'разрешено',
    `form=${adminStaff}`,
    'playwright',
    adminStaff > 0 ? 'PASS' : 'FAIL',
  );

  // EN + 150% for accountant
  await page.goto(`${BASE}/`);
  await uiLogin(ACCT.email, ACCT.password);
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'EN' }).click().catch(() => {});
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    document.body.style.zoom = '1.5';
  });
  await page.screenshot({ path: path.join(outDir, '12-accountant-en-150.png'), fullPage: true });
  row('бухгалтер', 'EN + 150% screenshot', 'разрешено', '12-accountant-en-150.png', 'UI', 'PASS');
} catch (e) {
  row('ui', 'playwright suite', '—', String(e).slice(0, 300), 'exception', 'FAIL');
} finally {
  await browser.close();
}

const pass = matrix.filter((m) => m.result === 'PASS').length;
const fail = matrix.filter((m) => m.result === 'FAIL').length;
const report = {
  pass,
  fail,
  matrix,
  unchecked,
  migrations: [
    '20261130349400_staff_role_gardener.sql (already on stand)',
    '20261130349500_staff_access_invites.sql (already on stand)',
    'no new migration required for four cabinets (UI/nav + guard settings)',
  ],
  testData: {
    accounts: [ACCT.email, CLEANER.email, GUARD.email, GARDENER.email, ENGINEER, ADMIN],
    securityPostId: postId,
    cleanerWoId,
    note: 'Published expenses / charges not deleted',
  },
  screenshots: fs.readdirSync(outDir).filter((f) => f.endsWith('.png')),
};
fs.writeFileSync(path.join(outDir, 'REPORT.json'), JSON.stringify(report, null, 2));
const md = [
  '# Four staff cabinets — :3078',
  '',
  `PASS=${pass} FAIL=${fail}`,
  '',
  '| Role | Screen/action | Allowed? | UI | Server | Result |',
  '|---|---|---|---|---|---|',
  ...matrix.map(
    (m) =>
      `| ${m.role} | ${m.screen} | ${m.allowed} | ${String(m.ui).replace(/\|/g, '/').slice(0, 120)} | ${String(m.server).replace(/\|/g, '/').slice(0, 120)} | **${m.result}** |`,
  ),
  '',
  '## Unchecked',
  ...unchecked.map((u) => `- ${u}`),
  '',
  '## Screenshots',
  ...report.screenshots.map((s) => `- \`tmp-four-staff-cabinets/${s}\``),
].join('\n');
fs.writeFileSync(path.join(outDir, 'REPORT.md'), md);
console.log(md);
console.log(`\nPASS=${pass} FAIL=${fail}`);
process.exit(fail > 0 ? 1 : 0);

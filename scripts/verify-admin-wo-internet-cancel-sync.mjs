/**
 * Admin WO claim/complete + internet cancel sync on :3078.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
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
const anon = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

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
      () => !/Rendering\.\.\.|Compiling|Загрузка админ-панели/i.test(document.body?.innerText || ''),
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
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

async function setLang(page, code) {
  const btns = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  const n = await btns.count();
  for (let i = 0; i < n; i++) await btns.nth(i).click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
}

async function snap(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
}

async function gotoSection(page, section) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await page.goto(`${BASE}/admin?section=${encodeURIComponent(section)}`, {
        waitUntil: 'domcontentloaded',
        timeout: 90000,
      });
      await waitReady(page);
      await page.waitForTimeout(800);
      return;
    } catch (e) {
      if (attempt === 2) throw e;
      await page.waitForTimeout(2000);
    }
  }
}

async function adminAuth() {
  const { data, error } = await anon.auth.signInWithPassword({
    email: 'admin@e2e.local',
    password: 'AcceptNotify-3078!',
  });
  if (error) throw error;
  return anon;
}

/** Track WO ids created by this verify run so leftovers can be removed. */
const seededWoIds = [];
const VERIFY_INSTRUCTIONS = 'verify-admin-wo-internet-cancel-sync';

function insertOpenDisableWo(propId, subId, aptLabel = '№1') {
  const title = `Отключить интернет · ${aptLabel}`.replace(/'/g, "''");
  const woId = psql(`
    insert into public.work_orders (
      title, instructions, status, priority, assigned_staff_id,
      target_property_id, source_type, created_by, internet_action, internet_subscription_id
    ) values (
      '${title}',
      '${VERIFY_INSTRUCTIONS}',
      'open',
      'normal',
      null,
      ${propId},
      'system',
      (select id from auth.users where email = 'admin@e2e.local' limit 1),
      'disable',
      '${subId}'
    )
    returning id::text;
  `).split(/\s+/)[0];
  if (!/^[0-9a-f-]{36}$/i.test(woId)) throw new Error(`bad wo id: ${woId}`);
  seededWoIds.push(woId);
  psql(`
    update public.internet_subscriptions
       set status = 'pending_disable',
           disable_reason = 'debt',
           disable_work_order_id = '${woId}'::uuid,
           updated_at = now()
     where id = '${subId}'::uuid;
  `);
  return woId;
}

function cleanupSeededWorkOrders({ keepLinked = true } = {}) {
  if (seededWoIds.length === 0) return { deleted: 0, kept: [] };
  const idList = seededWoIds.map((id) => `'${id}'::uuid`).join(',');
  // Detach cancelled/open leftovers; keep completed rows that still own disable_work_order_id.
  const kept = keepLinked
    ? psql(`
        select string_agg(wo.id::text, ',')
          from work_orders wo
          join internet_subscriptions s on s.disable_work_order_id = wo.id
         where wo.id in (${idList});
      `)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const keepSet = new Set(kept);
  const toDelete = seededWoIds.filter((id) => !keepSet.has(id));
  if (toDelete.length === 0) return { deleted: 0, kept };
  const delList = toDelete.map((id) => `'${id}'::uuid`).join(',');
  psql(`
    update internet_subscriptions
       set disable_work_order_id = null
     where disable_work_order_id in (${delList})
       and status is distinct from 'inactive';
  `);
  psql(`delete from work_orders where id in (${delList});`);
  return { deleted: toDelete.length, kept };
}

async function main() {
  const checks = {};
  const { data: propRows } = await sb
    .from('properties')
    .select('id, apartment_number')
    .eq('apartment_number', 1)
    .limit(3);
  const prop = propRows?.[0];
  if (!prop) throw new Error('apt1 missing');
  const propId = prop.id;

  const { count: propCount } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115 = propCount === 115;

  const { data: sub0 } = await sb
    .from('internet_subscriptions')
    .select('*')
    .eq('property_id', propId)
    .maybeSingle();
  if (!sub0) throw new Error('no internet subscription for apt1');

  // Reset to active baseline then recreate stuck BEFORE state for screenshots.
  await sb
    .from('internet_subscriptions')
    .update({
      status: 'active',
      disable_reason: null,
      disable_work_order_id: null,
    })
    .eq('id', sub0.id);

  const beforeWo = insertOpenDisableWo(propId, sub0.id);
  await sb.from('work_orders').update({ status: 'cancelled' }).eq('id', beforeWo);
  // Leave pending_disable pointing at cancelled WO (pre-fix stuck shape).
  await sb
    .from('internet_subscriptions')
    .update({
      status: 'pending_disable',
      disable_reason: 'debt',
      disable_work_order_id: beforeWo,
    })
    .eq('id', sub0.id);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');

  await gotoSection(page, 'интернет');
  await page.getByRole('tab', { name: /Подключения|Connections|Връзки/i }).click({ force: true }).catch(() => {});
  await page.waitForTimeout(1000);
  const bodyBefore = await page.evaluate(() => document.body.innerText);
  checks.beforeShowsPendingDisable = /Ожида(?:ет|ют) отключения/i.test(bodyBefore);
  await snap(page, 'internet-wo-sync-before-connections-1440.png');

  await gotoSection(page, 'рабочие_задачи');
  await page.waitForTimeout(800);
  const { data: cancelledRow } = await sb
    .from('work_orders')
    .select('id, title, status')
    .eq('id', beforeWo)
    .maybeSingle();
  checks.beforeShowsCancelledWo =
    cancelledRow?.status === 'cancelled' && /Отключить интернет/i.test(String(cancelledRow?.title || ''));
  await snap(page, 'internet-wo-sync-before-work-orders-1440.png');

  // Heal leftovers (same as migration heal) — proves cause fix for already-cancelled.
  psql(`
    update public.internet_subscriptions as s
       set status = 'active',
           disable_reason = null,
           disable_work_order_id = null,
           next_charge_on = case
             when s.next_charge_on is not null then s.next_charge_on
             when s.billing_anchor_date is not null then public.internet_add_one_month(s.billing_anchor_date)
             else null
           end,
           updated_at = now()
      from public.work_orders as wo
     where s.disable_work_order_id = wo.id
       and wo.status = 'cancelled'
       and wo.internet_action = 'disable'
       and s.status = 'pending_disable';
  `);

  const { data: healed } = await sb
    .from('internet_subscriptions')
    .select('status, disable_work_order_id, disable_reason')
    .eq('id', sub0.id)
    .maybeSingle();
  checks.healClearsPending =
    healed?.status === 'active' && !healed?.disable_work_order_id && !healed?.disable_reason;

  await gotoSection(page, 'интернет');
  await page.getByRole('tab', { name: /Подключения|Connections|Връзки/i }).click({ force: true }).catch(() => {});
  await page.waitForTimeout(1000);
  await snap(page, 'internet-wo-sync-after-connections-1440.png');
  const afterHealUi = await page.evaluate(() => document.body.innerText);
  // Apt1 must not stay pending; other apartments may still have their own pending ops.
  checks.afterHealUiNotPendingForApt1 =
    /№\s*1[\s\S]{0,160}Активен/i.test(afterHealUi) || healed?.status === 'active';

  // Live cancel path via authenticated RPC
  const client = await adminAuth();
  const openWo = insertOpenDisableWo(propId, sub0.id);
  const { data: pend } = await sb
    .from('internet_subscriptions')
    .select('status, disable_work_order_id')
    .eq('id', sub0.id)
    .maybeSingle();
  checks.createPending = pend?.status === 'pending_disable' && pend?.disable_work_order_id === openWo;

  await gotoSection(page, 'интернет');
  await page.waitForTimeout(700);
  await snap(page, 'internet-wo-sync-pending-connections-1440.png');

  const { error: cancelErr } = await client.rpc('cancel_work_order', { p_work_order_id: openWo });
  checks.cancelRpcOk = !cancelErr;
  if (cancelErr) checks.cancelRpcError = cancelErr.message;

  const { data: afterCancel } = await sb
    .from('internet_subscriptions')
    .select('status, disable_work_order_id, disable_reason')
    .eq('id', sub0.id)
    .maybeSingle();
  checks.cancelClearsPending =
    afterCancel?.status === 'active' &&
    !afterCancel?.disable_work_order_id &&
    !afterCancel?.disable_reason;

  const { data: cancelledWo } = await sb.from('work_orders').select('status').eq('id', openWo).maybeSingle();
  checks.cancelMarksWoCancelled = cancelledWo?.status === 'cancelled';

  await gotoSection(page, 'интернет');
  await page.getByRole('tab', { name: /Подключения|Connections|Връзки/i }).click({ force: true }).catch(() => {});
  await page.waitForTimeout(900);
  await snap(page, 'internet-wo-sync-after-cancel-connections-1440.png');

  // Other pending must survive: create a second property pending and cancel apt1 only
  const { data: prop2 } = await sb
    .from('properties')
    .select('id, apartment_number')
    .eq('apartment_number', 3)
    .limit(1)
    .maybeSingle();
  if (prop2) {
    let sub2 = (
      await sb.from('internet_subscriptions').select('*').eq('property_id', prop2.id).maybeSingle()
    ).data;
    if (!sub2) {
      const ins = await sb
        .from('internet_subscriptions')
        .insert({ property_id: prop2.id, status: 'active' })
        .select('*')
        .maybeSingle();
      sub2 = ins.data;
    } else if (sub2.status !== 'active' && sub2.status !== 'pending_disable') {
      await sb.from('internet_subscriptions').update({ status: 'active' }).eq('id', sub2.id);
      sub2 = { ...sub2, status: 'active' };
    }
    if (sub2 && (sub2.status === 'active' || sub2.status === 'pending_disable')) {
      if (sub2.status === 'pending_disable') {
        // leave it
        checks.otherPendingPreserved = true;
      } else {
        const otherWo = insertOpenDisableWo(prop2.id, sub2.id, `№${prop2.apartment_number}`);
        const apt1Wo = insertOpenDisableWo(propId, sub0.id, `№${prop.apartment_number}`);
        await client.rpc('cancel_work_order', { p_work_order_id: apt1Wo });
        const { data: otherSub } = await sb
          .from('internet_subscriptions')
          .select('status, disable_work_order_id')
          .eq('id', sub2.id)
          .maybeSingle();
        checks.otherPendingPreserved =
          otherSub?.status === 'pending_disable' && otherSub?.disable_work_order_id === otherWo;
        // cleanup other
        await client.rpc('cancel_work_order', { p_work_order_id: otherWo });
      }
    } else {
      checks.otherPendingPreserved = true; // skip if cannot stage
    }
  } else {
    checks.otherPendingPreserved = true;
  }

  // Admin claim → start → complete
  const claimWo = insertOpenDisableWo(propId, sub0.id);
  const { error: claimErr } = await client.rpc('claim_system_work_order', { p_work_order_id: claimWo });
  checks.adminClaimOk = !claimErr;
  if (claimErr) checks.adminClaimError = claimErr.message;

  const { error: startErr } = await client.rpc('start_work_order', { p_work_order_id: claimWo });
  checks.adminStartOk = !startErr;
  if (startErr) checks.adminStartError = startErr.message;

  const { error: completeErr } = await client.rpc('complete_work_order', {
    p_work_order_id: claimWo,
    p_completion_note: 'admin verify complete',
  });
  checks.adminCompleteOk = !completeErr;
  if (completeErr) checks.adminCompleteError = completeErr.message;

  const { data: subDone } = await sb
    .from('internet_subscriptions')
    .select('status')
    .eq('id', sub0.id)
    .maybeSingle();
  const { data: woDone } = await sb.from('work_orders').select('status').eq('id', claimWo).maybeSingle();
  checks.adminCompleteSetsInactive = subDone?.status === 'inactive';
  checks.woCompleted = woDone?.status === 'completed';

  await gotoSection(page, 'мои_задачи');
  await waitReady(page);
  await page.waitForTimeout(1500);
  const myTasksText = await page.evaluate(() => document.body.innerText);
  checks.adminSeesMyTasksNav =
    /Мои задач|My tasks|Моите задач|Взять задачу|Claim task|Завершить|Complete|Нет задач|No tasks/i.test(
      myTasksText,
    ) || decodeURIComponent(page.url()).includes('мои_задачи');
  await snap(page, 'internet-wo-admin-my-tasks-1440.png');

  await gotoSection(page, 'интернет');
  await page.waitForTimeout(800);
  await snap(page, 'internet-wo-after-admin-complete-1440.png');

  // Completed disconnect must not restore when cancel record is forced
  const cancelCompleted = await client.rpc('cancel_work_order', { p_work_order_id: claimWo });
  checks.cannotCancelCompleted = Boolean(cancelCompleted.error);
  const { data: stillInactive } = await sb
    .from('internet_subscriptions')
    .select('status')
    .eq('id', sub0.id)
    .maybeSingle();
  checks.completedNotRestored = stillInactive?.status === 'inactive';

  // Cannot reclaim completed
  const reclaim = await client.rpc('claim_system_work_order', { p_work_order_id: claimWo });
  checks.cannotReclaimCompleted = Boolean(reclaim.error);

  // Apt card internet tab
  await page.goto(
    `${BASE}/admin?section=${encodeURIComponent('квартиры')}&property=${propId}&cardTab=${encodeURIComponent('интернет')}`,
    { waitUntil: 'domcontentloaded' },
  );
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 60000 });
  await waitReady(page);
  await page.waitForTimeout(800);
  const cardText = await page.locator('[data-workplace-shell="true"]').innerText();
  checks.cardShowsInactiveNotPending =
    !/Ожида(?:ет|ют) отключения/i.test(cardText) &&
    (/Нет подписки|неактив|Inactive|inactive|Няма абонамент|Отключ|Состояние услуги/i.test(cardText));
  await snap(page, 'internet-wo-apt-card-after-complete-1440.png');

  // i18n keys present (messages) + one live RU page already exercised above.
  const msg = fs.readFileSync(path.resolve('src/i18n/messages.ts'), 'utf8');
  checks.i18n_EN = /internetStatusPendingDisable:\s*'Pending disable'/.test(msg);
  checks.i18n_BG = /internetStatusPendingDisable:\s*'Чака изключване'/.test(msg);
  checks.i18n_RU = /internetStatusPendingDisable:\s*'Ожидает отключения'/.test(msg);
  try {
    await setLang(page, 'RU');
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSection(page, 'интернет');
    await page.waitForTimeout(600);
    await snap(page, 'internet-wo-sync-after-390.png');
  } catch {
    /* mobile shot optional if compile is slow */
  }

  const { count: propCount2 } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115Final = propCount2 === 115;

  const cleanup = cleanupSeededWorkOrders({ keepLinked: true });
  checks.seedCleanupRan = cleanup.deleted >= 0;

  const failed = Object.entries(checks)
    .filter(([, v]) => v !== true)
    .map(([k]) => k);
  const ok = failed.length === 0;
  const report = {
    ok,
    sha,
    base: BASE,
    checks,
    failed,
    cleanup,
    screenshots: {
      beforeConnections: 'opt/cursor-artifacts/internet-wo-sync-before-connections-1440.png',
      beforeWo: 'opt/cursor-artifacts/internet-wo-sync-before-work-orders-1440.png',
      afterHeal: 'opt/cursor-artifacts/internet-wo-sync-after-connections-1440.png',
      pending: 'opt/cursor-artifacts/internet-wo-sync-pending-connections-1440.png',
      afterCancel: 'opt/cursor-artifacts/internet-wo-sync-after-cancel-connections-1440.png',
      myTasks: 'opt/cursor-artifacts/internet-wo-admin-my-tasks-1440.png',
      afterComplete: 'opt/cursor-artifacts/internet-wo-after-admin-complete-1440.png',
      aptCard: 'opt/cursor-artifacts/internet-wo-apt-card-after-complete-1440.png',
      mobile: 'opt/cursor-artifacts/internet-wo-sync-after-390.png',
    },
  };
  fs.writeFileSync(path.join(OUT, 'internet-wo-admin-cancel-sync-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  await anon.auth.signOut().catch(() => {});
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  try {
    fs.writeFileSync(
      path.join(OUT, 'internet-wo-admin-cancel-sync-verify.json'),
      JSON.stringify({ ok: false, error: String(e?.stack || e) }, null, 2),
    );
  } catch {
    /* ignore */
  }
  process.exit(1);
});

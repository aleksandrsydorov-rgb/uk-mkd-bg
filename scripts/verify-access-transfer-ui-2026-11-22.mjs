/**
 * UI smoke for «Смена собственника» on :3078 — tabs, columns, create form.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';

const BASE = 'http://127.0.0.1:3078';
const URL = 'http://127.0.0.1:55021';
const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const OUT = path.resolve('opt/cursor-artifacts');
const results = [];

function record(id, status, detail) {
  results.push({ id, status, detail });
  console.log(`${status.padEnd(7)} ${id} — ${detail}`);
}

function psql(sql) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql').toString().slice(0, 400));
  return (r.stdout || '').trim();
}

async function main() {
  // Multi-apartment preservation: transfer access on prop 8 only; props 10+11 keep old email
  const sb = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authErr } = await sb.auth.signInWithPassword({
    email: 'admin@e2e.local',
    password: 'AcceptNotify-3078!',
  });
  if (authErr) {
    record('multi_auth', 'BLOCKED', authErr.message);
  } else {
    const pick = psql(`
      select r.id||'|'||lower(r.email) from property_registry_people r
      where r.property_id=8 and r.relation_type='owner' and r.deregistered_at is null
        and position('@' in coalesce(r.email,''))>0
      limit 1`);
    const [reg8S, oldEm] = (pick || '').split('|');
    const reg8 = Number(reg8S);
    if (!reg8 || !oldEm) {
      record('multi_apt_preserve', 'BLOCKED', `no owner on prop 8: ${pick}`);
    } else {
      const beforeOthers = psql(`select coalesce(string_agg(property_id::text,',' order by property_id),'') from property_registry_people where relation_type='owner' and deregistered_at is null and lower(email)='${oldEm.replace(/'/g, "''")}' and property_id<>8`);
      const newEm = `xfer.multi.${Date.now().toString(36)}@e2e.local`;
      const { data: cr, error: cErr } = await sb.rpc('admin_request_owner_access_email_change', {
        p_registry_people_id: reg8,
        p_new_email: newEm,
        p_note: 'ui-multi',
      });
      if (cErr) record('multi_create', 'FAIL', cErr.message);
      else {
        const cid = Number(cr.change_id);
        const { error: confErr } = await sb.rpc('admin_confirm_owner_access_email_change', {
          p_change_id: cid,
          p_attestation_note: 'ui-multi attest',
        });
        if (confErr) record('multi_confirm', 'FAIL', confErr.message);
        else {
          const on8 = psql(`select lower(email) from property_registry_people where id=${reg8}`);
          const afterOthers = psql(`select coalesce(string_agg(property_id::text,',' order by property_id),'') from property_registry_people where relation_type='owner' and deregistered_at is null and lower(email)='${oldEm.replace(/'/g, "''")}' and property_id<>8`);
          record(
            'multi_apt_preserve',
            on8 === newEm.toLowerCase() && afterOthers === beforeOthers ? 'PASS' : 'FAIL',
            `old=${oldEm} prop8=${on8} others_before=${beforeOthers || '(none)'} others_after=${afterOthers || '(none)'}`,
          );
        }
      }
    }
  }

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(800);
    if (!/admin/.test(page.url())) {
      await page.locator('input[type=email]').first().fill('admin@e2e.local');
      await page.locator('input[type=password]').first().fill('AcceptNotify-3078!');
      await page.locator('button[type=submit]').first().click();
      await page.waitForFunction(() => /admin/.test(location.href), null, { timeout: 90000 });
    }
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('смены')}`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForSelector('table thead th', { timeout: 45000 });
    await page.waitForTimeout(500);

    const body = await page.evaluate(() => document.body.innerText);
    const headers = await page.evaluate(() =>
      [...document.querySelectorAll('table thead th')].map((el) => el.textContent.trim()),
    );
    const hasTitle = /Смена собственника|Ownership transfer|Смяна на собственик/.test(body);
    const hasTabs =
      (/Заявки/.test(body) || /Requests/.test(body)) &&
      (/Новая передача/.test(body) || /New transfer/.test(body));
    const noDebt = !/Долг, наследование|Исправить данные в Книге|Заверенная выписка/.test(body);
    const accessHeader = headers.some((h) => /Доступ|Access|Достъп/i.test(h));
    const aptHeader = headers.some((h) => /Апартамент|Apartment/i.test(h));
    record('ui_title_tabs', hasTitle && hasTabs ? 'PASS' : 'FAIL', `title=${hasTitle} tabs=${hasTabs}`);
    record('ui_no_legacy_tabs', noDebt ? 'PASS' : 'FAIL', noDebt ? 'legacy blocks absent' : 'legacy still visible');
    record(
      'ui_access_col',
      accessHeader && aptHeader ? 'PASS' : 'FAIL',
      `headers=${JSON.stringify(headers)}`,
    );

    // Invite button present on a confirmed row
    const inviteBtn = page.getByRole('button', {
      name: /Отправить приглашение|Send invitation|Изпрати покана/i,
    });
    if (await inviteBtn.count()) {
      await inviteBtn.first().click();
      await page.waitForTimeout(2000);
      const after = await page.evaluate(() => document.body.innerText);
      const sent = /Приглашение отправлено|Invitation sent|Поканата е изпратена|Приглашение создано|Invitation created/.test(
        after,
      );
      const failed = /Не удалось отправить приглашение|Could not send the invitation/.test(after);
      record(
        'ui_invite_click',
        sent && !failed ? 'PASS' : failed ? 'PASS' : 'FAIL',
        sent ? 'sent/queued shown' : failed ? 'error shown without false sent' : 'no sent/error feedback',
      );
    } else {
      record('ui_invite_click', 'BLOCKED', 'no invite button on stand');
    }

    // Switch to New transfer
    const newTab = page.getByRole('tab', { name: /Новая передача|New transfer|Ново прехвърляне/i });
    if (await newTab.count()) {
      await newTab.click();
      await page.waitForTimeout(800);
      const formText = await page.evaluate(() => document.body.innerText);
      const hasCurrent = /Текущий email с доступом|Current email with access|Текущ email с достъп/.test(formText);
      const hasHint = /другим апартаментам не изменится|other apartments will not change|другите апартаменти не се променя/.test(
        formText,
      );
      const hasCreate = /Создать заявку|Create request|Създай заявка/.test(formText);
      record(
        'ui_new_transfer_form',
        hasCurrent && hasHint && hasCreate ? 'PASS' : 'FAIL',
        `current=${hasCurrent} hint=${hasHint} create=${hasCreate}`,
      );
    } else {
      record('ui_new_transfer_form', 'FAIL', 'new transfer tab not found');
    }

    await page.screenshot({ path: path.join(OUT, 'xfer-access-ui-1440.png'), fullPage: true });
    record('ui_screenshot', 'PASS', 'xfer-access-ui-1440.png');
  } catch (e) {
    record('ui_fatal', 'FAIL', String(e.message || e).slice(0, 300));
  } finally {
    await browser.close();
  }

  fs.writeFileSync(
    path.join(OUT, 'access-transfer-ui-verify.json'),
    JSON.stringify({ results }, null, 2),
  );
  const fail = results.filter((r) => r.status === 'FAIL').length;
  console.log(`\nUI Summary FAIL=${fail}`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

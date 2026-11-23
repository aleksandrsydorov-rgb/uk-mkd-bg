/**
 * ADCC-255: Security Requests — empty vs load-fail messaging + no raw i18n keys on :3078.
 * Local fixture posts are restored. No VPS / production DB.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

const BASE = process.env.EMAIL_VERIFY_BASE || 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = process.env.E2E_ADMIN_PASSWORD || 'AcceptNotify-3078!';
const OUT = path.resolve('opt/cursor-artifacts/security-posts-255');
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
fs.mkdirSync(OUT, { recursive: true });

const report = [];
function note(name, status, detail) {
  report.push({ name, status, detail });
  console.log(`${status} ${name}`, detail != null ? JSON.stringify(detail).slice(0, 500) : '');
}

function dbExec(sql) {
  const r = spawnSync(
    'docker',
    ['exec', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-t', '-A', '-c', sql],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'psql failed').slice(0, 400));
  return (r.stdout || '').trim();
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(600);
  if (/\/admin/.test(page.url())) return;
  await page.waitForSelector('input[type="email"]', { timeout: 30000 });
  await page.locator('input[type="email"]').first().fill(EMAIL);
  await page.locator('input[type="password"]').first().fill(PASS);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function openSecurityRequests(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('охрана')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.getByRole('tab', { name: 'Посты' }).or(page.getByRole('tab', { name: 'Posts' })).waitFor({
    timeout: 30000,
  });
  const tab = page.getByRole('tab', { name: 'Заявки' }).or(page.getByRole('tab', { name: 'Requests' }));
  await tab.first().click();
  await page.waitForTimeout(600);
  // Confirm panel switched (heading is h4, not always role=heading level)
  await page.waitForFunction(
    () => /Новая заявка|New request|Нова заявка/i.test(document.querySelector('main')?.innerText || ''),
    null,
    { timeout: 15000 },
  );
}

async function clickRefresh(page) {
  const refresh = page.locator('main').getByRole('button', { name: /Обновить|Refresh|Обнови/i });
  if ((await refresh.count()) > 0) {
    await refresh.first().click();
    await page.waitForTimeout(1200);
  }
}

function assertNoRawKeys(body) {
  const raw = [
    ...(body.match(/\badmin\.sec[A-Za-z0-9_]+\b/g) || []),
    ...(body.match(/\baccount\.sec[A-Za-z0-9_]+\b/g) || []),
  ];
  return { ok: raw.length === 0, raw };
}

async function main() {
  const beforeCount = Number(dbExec('select count(*)::text from public.security_posts') || '0');
  // Regular backup table — docker exec psql sessions are not shared, so TEMP tables cannot span calls.
  dbExec(`
    drop table if exists public._adcc255_posts_bak;
    create table public._adcc255_posts_bak as table public.security_posts;
  `);

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await login(page);

    // --- with active posts ---
    await openSecurityRequests(page);
    let body = await page.locator('main').innerText();
    const withKeys = assertNoRawKeys(body);
    note('with-posts-no-raw-keys', withKeys.ok ? 'PASS' : 'FAIL', withKeys);
    const onRequests = /Новая заявка|New request|Нова заявка/i.test(body);
    const selectable =
      onRequests &&
      beforeCount > 0 &&
      !/Постов охраны ещё нет|No security posts yet|Все още няма постове на охраната/i.test(body) &&
      !/Не удалось загрузить список постов|Could not load the posts list/i.test(body) &&
      (await page.locator('main select').count()) >= 1;
    note('with-posts-selectable', beforeCount === 0 ? 'SKIP' : selectable ? 'PASS' : 'FAIL', {
      beforeCount,
      onRequests,
      snippet: body.replace(/\s+/g, ' ').slice(0, 280),
    });
    await page.screenshot({ path: path.join(OUT, 'requests-with-posts.png'), fullPage: false });

    // --- no active posts (all deactivated) ---
    dbExec('update public.security_posts set active = false');
    await openSecurityRequests(page);
    await clickRefresh(page);
    body = await page.locator('main').innerText();
    const noActiveKeys = assertNoRawKeys(body);
    note('no-active-no-raw-keys', noActiveKeys.ok ? 'PASS' : 'FAIL', noActiveKeys);
    const noActiveMsg = /Нет активных постов|No active posts|Няма активни постове/i.test(body);
    const pointsPosts = /Посты|Posts|Постове/i.test(body);
    note('no-active-message', noActiveMsg && pointsPosts ? 'PASS' : 'FAIL', {
      noActiveMsg,
      pointsPosts,
      snippet: body.replace(/\s+/g, ' ').slice(0, 320),
    });
    await page.screenshot({ path: path.join(OUT, 'requests-no-active.png'), fullPage: false });

    // Restore activeness from backup for empty-table step prep
    dbExec(`
      update public.security_posts p
      set active = b.active
      from public._adcc255_posts_bak b
      where p.id = b.id
    `);

    // --- empty table ---
    // security_requests may FK to posts — cancel/clear dependent rows first if any block delete
    dbExec(`
      delete from public.security_requests where post_id is not null;
      delete from public.security_shifts where post_id is not null;
      delete from public.security_posts;
    `);
    await openSecurityRequests(page);
    await clickRefresh(page);
    body = await page.locator('main').innerText();
    const emptyKeys = assertNoRawKeys(body);
    note('empty-no-raw-keys', emptyKeys.ok ? 'PASS' : 'FAIL', emptyKeys);
    const emptyMsg = /Постов охраны ещё нет|No security posts yet|Все още няма постове на охраната/i.test(body);
    const emptyHint = /вкладк|Posts tab|раздела «Постове»|Посты/i.test(body);
    note('empty-message', emptyMsg && emptyHint ? 'PASS' : 'FAIL', {
      emptyMsg,
      emptyHint,
      snippet: body.replace(/\s+/g, ' ').slice(0, 320),
    });
    await page.screenshot({ path: path.join(OUT, 'requests-empty.png'), fullPage: false });

    // EN locale
    const enBtn = page.getByRole('button', { name: /^EN$/ });
    if ((await enBtn.count()) > 0) {
      await enBtn.first().click();
      await page.waitForTimeout(700);
      body = await page.locator('main').innerText();
      const enKeys = assertNoRawKeys(body);
      note('en-no-raw-keys', enKeys.ok ? 'PASS' : 'FAIL', enKeys);
      note(
        'en-empty-copy',
        /No security posts yet/i.test(body) && !/admin\.secNoPosts/i.test(body) ? 'PASS' : 'FAIL',
        { snippet: body.replace(/\s+/g, ' ').slice(0, 240) },
      );
    }

    // Restore posts (+ leave requests deleted from local stand — OK for e2e)
    dbExec(`
      insert into public.security_posts
      select * from public._adcc255_posts_bak
      on conflict (id) do update
        set name = excluded.name,
            active = excluded.active,
            sort_order = excluded.sort_order
    `);
    const afterCount = Number(dbExec('select count(*)::text from public.security_posts') || '0');
    note('fixture-restored', afterCount === beforeCount ? 'PASS' : 'FAIL', { beforeCount, afterCount });
    dbExec('drop table if exists public._adcc255_posts_bak');

    // messages resolve without importing TS module graph
    const msgSrc = fs.readFileSync(path.resolve('src/i18n/messages.ts'), 'utf8');
    const all = [...msgSrc.matchAll(/secNoPosts:\s*'([^']+)'/g)].map((m) => m[1]);
    note(
      'i18n-secNoPosts-ru',
      all.some((s) => /Постов охраны ещё нет/.test(s)) ? 'PASS' : 'FAIL',
      { samples: all },
    );
    note(
      'i18n-secNoPosts-en',
      all.some((s) => /No security posts yet/.test(s)) ? 'PASS' : 'FAIL',
      {},
    );
    note(
      'i18n-secNoPosts-bg',
      all.some((s) => /Все още няма постове на охраната/.test(s)) ? 'PASS' : 'FAIL',
      {},
    );
  } finally {
    try {
      const cnt = Number(dbExec('select count(*)::text from public.security_posts') || '0');
      const bak = Number(
        dbExec(
          `select count(*)::text from information_schema.tables where table_schema='public' and table_name='_adcc255_posts_bak'`,
        ) || '0',
      );
      if (cnt === 0 && bak > 0) {
        dbExec(`
          insert into public.security_posts
          select * from public._adcc255_posts_bak
          on conflict (id) do nothing
        `);
      }
      dbExec('drop table if exists public._adcc255_posts_bak');
    } catch (e) {
      console.error('restore-fallback', String(e).slice(0, 200));
    }
    await browser.close();
  }

  const outFile = path.join(OUT, 'verify-report.json');
  fs.writeFileSync(outFile, JSON.stringify({ at: new Date().toISOString(), report }, null, 2));
  console.log('wrote', outFile);
  if (report.some((r) => r.status === 'FAIL')) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

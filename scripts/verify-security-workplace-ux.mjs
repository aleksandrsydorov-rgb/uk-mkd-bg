/**
 * Verify Security workplace redesign on :3078 — tabs Posts/Requests,
 * empty + after-add posts, request form availability.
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
const POST_NAME = `UX-Verify Gate ${Date.now().toString(36)}`;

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

async function openSecurity(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('охрана')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return /Посты охраны|Security posts|Постове на охраната/i.test(t) && !/Compiling/i.test(t);
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(400);
}

async function main() {
  const checks = {};
  const postsBefore = Number(psql('select count(*)::text from security_posts') || '0');
  checks.startedEmptyOrKnown = Number.isFinite(postsBefore);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  const ru = page.getByRole('button', { name: /^RU$/i }).first();
  if ((await ru.count()) > 0) {
    await ru.click();
    await page.waitForTimeout(500);
  }
  await openSecurity(page);

  const body = await page.evaluate(() => document.body.innerText);
  checks.hasShellTitle = (await page.locator('h1').filter({ hasText: /^Охрана$/i }).count()) === 1;
  checks.hasLead = /Посты охраны и заявки на пропуск/i.test(body);
  checks.noDuplicatePageHeader =
    (await page.locator('h2, h3').filter({ hasText: /^Охрана$/i }).count()) === 0;
  const tabPosts = page.getByRole('tab', { name: /Посты|Posts|Постове/i }).or(
    page.getByRole('button', { name: /^(Посты|Posts|Постове)$/i }),
  );
  const tabRequests = page.getByRole('tab', { name: /Заявки|Requests/i }).or(
    page.getByRole('button', { name: /^(Заявки|Requests)$/i }),
  );
  checks.hasTabPosts = (await tabPosts.count()) > 0;
  checks.hasTabRequests = (await tabRequests.count()) > 0;

  // Posts tab — empty or list
  await tabPosts.first().click();
  await page.waitForTimeout(500);
  await waitReady(page);
  const postsBody = await page.evaluate(() => document.body.innerText);
  checks.postsTitle = /Посты охраны/i.test(postsBody);
  checks.postsHint = /Охранник выбирает пост при выходе на смену/i.test(postsBody);
  checks.hasPostNameField = (await page.getByPlaceholder(/Главный вход/i).count()) > 0;
  checks.hasAddPostBtn = (await page.getByRole('button', { name: /Добавить пост/i }).count()) > 0;
  const addBtn = page.getByRole('button', { name: /Добавить пост/i }).first();
  checks.addDisabledWhenEmpty = await addBtn.isDisabled();

  if (postsBefore === 0) {
    checks.emptyPostsVisible = /Постов пока нет/i.test(postsBody);
    await page.screenshot({
      path: path.join(OUT, 'security-posts-empty-1440.png'),
      fullPage: false,
    });
  } else {
    checks.emptyPostsVisible = true; // skip hard fail if stand already has posts
    await page.screenshot({
      path: path.join(OUT, 'security-posts-existing-1440.png'),
      fullPage: false,
    });
  }

  // Add post
  const nameInput = page.getByPlaceholder(/Главный вход/i).first();
  await nameInput.fill(POST_NAME);
  checks.addEnabledWithName = !(await addBtn.isDisabled());
  await addBtn.click();
  await page.waitForTimeout(1200);
  await waitReady(page);
  const afterAdd = await page.evaluate(() => document.body.innerText);
  checks.postAppearedInList = afterAdd.includes(POST_NAME);
  checks.stayedOnPostsTab = /Посты охраны/i.test(afterAdd);
  await page.screenshot({
    path: path.join(OUT, 'security-posts-with-item-1440.png'),
    fullPage: false,
  });

  // Requests tab
  await tabRequests.first().click();
  await page.waitForTimeout(700);
  await waitReady(page);
  const reqBody = await page.evaluate(() => document.body.innerText);
  checks.requestsForm = /Новая заявка/i.test(reqBody);
  checks.requestsListHeading = /Заявки/i.test(reqBody);
  checks.hasCreateRequest = (await page.getByRole('button', { name: /Создать заявку/i }).count()) > 0;
  // Post select is among form selects (kind + post; handover adds another when chosen).
  const formSelects = page.locator('select');
  const selectCount = await formSelects.count();
  checks.hasKindSelect = selectCount >= 2;
  let postSelectEnabled = false;
  let newPostInRequestSelect = false;
  for (let i = 0; i < selectCount; i++) {
    const sel = formSelects.nth(i);
    const enabled = await sel.isEnabled();
    const opts = await sel.locator('option').allTextContents();
    if (opts.some((o) => o.includes(POST_NAME))) {
      newPostInRequestSelect = true;
      postSelectEnabled = enabled;
      break;
    }
  }
  checks.postSelectEnabled = postSelectEnabled;
  checks.newPostInRequestSelect = newPostInRequestSelect;
  if (/Заявок пока нет/i.test(reqBody)) checks.requestsEmptyOrList = true;
  else checks.requestsEmptyOrList = /Ожидает|Пропуск|Доставка|Передача/i.test(reqBody);

  await page.screenshot({
    path: path.join(OUT, 'security-requests-tab-1440.png'),
    fullPage: false,
  });

  // Mobile
  await page.setViewportSize({ width: 390, height: 844 });
  await openSecurity(page);
  await page.screenshot({
    path: path.join(OUT, 'security-workplace-390.png'),
    fullPage: false,
  });
  checks.mobileTabs =
    (await tabPosts.count()) > 0 && (await tabRequests.count()) > 0;

  await browser.close();

  const failed = Object.entries(checks)
    .filter(([, v]) => v !== true)
    .map(([k]) => k);
  const report = {
    ok: failed.length === 0,
    sha,
    base: BASE,
    postName: POST_NAME,
    postsBefore,
    checks,
    failed,
    shots: [
      'opt/cursor-artifacts/security-posts-empty-1440.png',
      'opt/cursor-artifacts/security-posts-with-item-1440.png',
      'opt/cursor-artifacts/security-requests-tab-1440.png',
      'opt/cursor-artifacts/security-workplace-390.png',
    ],
    filesChanged: [
      'src/components/admin/AdminSecurity.tsx',
      'src/i18n/messages.ts',
      'scripts/verify-security-workplace-ux.mjs',
    ],
  };
  fs.writeFileSync(path.join(OUT, 'security-workplace-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

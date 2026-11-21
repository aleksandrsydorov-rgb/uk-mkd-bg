/**
 * Verify Документы → Документы workplace redesign on :3078.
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
const MARK = `UX-Doc-${Date.now().toString(36)}`;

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

async function openDocuments(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('документы')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      return (
        (/Документы дома|House documents/i.test(t) || /Поиск документа|Search document/i.test(t)) &&
        !/Compiling/i.test(t) &&
        !/Загрузка админ-панели/i.test(t)
      );
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(400);
}

async function main() {
  const checks = {};
  const moduleOn = psql(
    `select enabled::text from building_modules where module_key = 'building_documents' limit 1`,
  );
  checks.moduleAlreadyEnabled = moduleOn === 't' || moduleOn === 'true';
  if (!checks.moduleAlreadyEnabled) {
    const report = { sha, skipped: true, reason: 'building_documents off', checks };
    fs.writeFileSync(path.join(OUT, 'documents-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    process.exit(0);
  }

  const tinyPdf = path.join(OUT, `${MARK}.pdf`);
  // Minimal valid-enough PDF bytes for upload type check
  fs.writeFileSync(
    tinyPdf,
    Buffer.from(
      '%PDF-1.1\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n',
      'utf8',
    ),
  );

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let uploadedTitle = `${MARK} house rules`;
  try {
    await login(page);
    const ru = page.getByRole('button', { name: /^RU$/i }).first();
    if ((await ru.count()) > 0) {
      await ru.click();
      await page.waitForTimeout(400);
    }
    await openDocuments(page);

    const body = await page.evaluate(() => document.body.innerText);
    checks.hasShellTitle =
      (await page.locator('h1').filter({ hasText: /^Документы$/i }).count()) >= 1;
    checks.noDuplicatePageHeader =
      (await page.locator('h2, h3').filter({ hasText: /^Документы$/i }).count()) === 0;
    checks.hasLead = /Документы дома/i.test(body);
    checks.hasSearch =
      (await page.locator('input[placeholder*="Поиск документа"], input[placeholder*="Search document"]').count()) >
      0;
    checks.hasAddButton =
      (await page.getByRole('button', { name: /\+?\s*Добавить документ|\+?\s*Add document/i }).count()) >
      0;

    const tabLabels = ['Все', 'Правила дома', 'Бюджеты и отчёты', 'Управление', 'Технические', 'Другие'];
    let tabsOk = true;
    for (const label of tabLabels) {
      const n = await page.getByRole('tab', { name: new RegExp(`^${label}$`, 'i') }).count();
      if (n < 1) {
        // SectionPanelTabs may use role=tab or buttons
        const b = await page.getByRole('button', { name: new RegExp(`^${label}$`, 'i') }).count();
        if (b < 1) tabsOk = false;
      }
    }
    checks.hasAllCategoryTabs = tabsOk;
    await page.screenshot({ path: path.join(OUT, 'documents-workplace-list-1440.png'), fullPage: false });

    // Switch categories
    for (const label of ['Правила дома', 'Бюджеты и отчёты', 'Управление', 'Технические', 'Другие', 'Все']) {
      const tab = page.getByRole('tab', { name: new RegExp(`^${label}$`, 'i') });
      if ((await tab.count()) > 0) await tab.first().click();
      else await page.getByRole('button', { name: new RegExp(`^${label}$`, 'i') }).first().click();
      await page.waitForTimeout(250);
    }
    checks.categorySwitchOk = true;

    // Search miss within All
    const search = page
      .locator('input[placeholder*="Поиск документа"], input[placeholder*="Search document"]')
      .first();
    await search.fill('zzz-no-such-document-xyz');
    await page.waitForTimeout(400);
    const miss = await page.evaluate(() => document.body.innerText);
    checks.searchNoResults = /Ничего не найдено|Nothing found|Нищо не е намерено/i.test(miss);
    await page.screenshot({
      path: path.join(OUT, 'documents-workplace-search-empty-1440.png'),
      fullPage: false,
    });
    await search.fill('');
    await page.waitForTimeout(300);

    // Open add modal
    await page.getByRole('button', { name: /\+?\s*Добавить документ|\+?\s*Add document/i }).first().click();
    await page.waitForTimeout(500);
    checks.modalOpen =
      (await page.getByRole('dialog').count()) > 0 ||
      /Добавить документ|Add document/i.test(await page.evaluate(() => document.body.innerText));
    await page.screenshot({
      path: path.join(OUT, 'documents-workplace-add-modal-1440.png'),
      fullPage: false,
    });

    // Fill form + upload
    const dialog = page.locator('[role="dialog"]').first();
    const scope = (await dialog.count()) > 0 ? dialog : page;
    await scope.locator('input').filter({ hasNot: page.locator('[type="file"], [type="date"]') }).first().fill(uploadedTitle).catch(async () => {
      await scope.getByPlaceholder(/Документы дома|Building documents|House documents/i).fill(uploadedTitle);
    });
    // Ensure house_rules type
    const typeSelect = scope.locator('select').first();
    if ((await typeSelect.count()) > 0) {
      await typeSelect.selectOption('house_rules').catch(() => {});
    }
    await scope.locator('input[type="date"]').first().fill('2026-11-21').catch(() => {});

    const fileInput = scope.locator('input[type="file"]').first();
    await fileInput.setInputFiles(tinyPdf);
    await page.waitForTimeout(400);
    await scope.getByRole('button', { name: /^Добавить документ$|^Add document$/i }).click();
    await page.waitForTimeout(2000);

    await openDocuments(page);
    await page.waitForTimeout(800);
    // Ensure All or Правила дома shows the new doc
    const rulesTab = page.getByRole('tab', { name: /^Правила дома$|^House rules$/i });
    if ((await rulesTab.count()) > 0) await rulesTab.first().click();
    else await page.getByRole('button', { name: /^Правила дома$|^House rules$/i }).first().click();
    await page.waitForTimeout(600);
    let listed = await page.evaluate(() => document.body.innerText);
    checks.uploadVisibleInRules = listed.includes(MARK);

    const allTab = page.getByRole('tab', { name: /^Все$|^All$/i });
    if ((await allTab.count()) > 0) await allTab.first().click();
    else await page.getByRole('button', { name: /^Все$|^All$/i }).first().click();
    await page.waitForTimeout(400);
    listed = await page.evaluate(() => document.body.innerText);
    checks.uploadVisibleInAll = listed.includes(MARK);

    // Category filter: technical should hide house_rules seed
    const techTab = page.getByRole('tab', { name: /^Технические$|^Technical$/i });
    if ((await techTab.count()) > 0) await techTab.first().click();
    else await page.getByRole('button', { name: /^Технические$|^Technical$/i }).first().click();
    await page.waitForTimeout(400);
    const techBody = await page.evaluate(() => document.body.innerText);
    checks.categoryHidesOtherType = !techBody.includes(MARK) || /Ничего не найдено/i.test(techBody);

    await page.screenshot({
      path: path.join(OUT, 'documents-workplace-after-upload-1440.png'),
      fullPage: false,
    });

    // Close modal dirty-guard: reopen, type, cancel with confirm keep
    if ((await allTab.count()) > 0) await allTab.first().click();
    await page.getByRole('button', { name: /\+?\s*Добавить документ|\+?\s*Add document/i }).first().click();
    await page.waitForTimeout(400);
    await page.getByPlaceholder(/Документы дома|Building documents|House documents/i).fill('dirty-keep');
    await page.getByRole('button', { name: /^Отмена$|^Cancel$/i }).click();
    await page.waitForTimeout(400);
    // Confirm discard dialog — cancel to keep data
    const keepBtn = page.getByRole('button', { name: /^Отмена$|^Cancel$/i });
    if ((await keepBtn.count()) > 0) {
      await keepBtn.last().click();
      await page.waitForTimeout(300);
    }
    const stillOpen =
      (await page.getByPlaceholder(/Документы дома|Building documents|House documents/i).count()) > 0;
    checks.dirtyCloseKeepsData =
      stillOpen &&
      ((await page.getByPlaceholder(/Документы дома|Building documents|House documents/i).inputValue()) ===
        'dirty-keep');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await openDocuments(page);
    await page.screenshot({
      path: path.join(OUT, 'documents-workplace-mobile-390.png'),
      fullPage: false,
    });

    const moduleAfter = psql(
      `select enabled::text from building_modules where module_key = 'building_documents' limit 1`,
    );
    checks.moduleGateUnchanged = moduleAfter === moduleOn;
  } finally {
    await browser.close().catch(() => {});
    try {
      psql(`delete from building_documents where title like 'UX-Doc-%'`);
    } catch {
      /* ignore */
    }
    try {
      fs.unlinkSync(tinyPdf);
    } catch {
      /* ignore */
    }
  }

  const report = { sha, mark: MARK, uploadedTitle, checks, at: new Date().toISOString() };
  fs.writeFileSync(path.join(OUT, 'documents-workplace-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  const failed = Object.entries(checks).filter(([, v]) => !v);
  if (failed.length) {
    console.error('FAILED', failed.map(([k]) => k).join(', '));
    process.exit(1);
  }
  console.log('OK documents-workplace-ux');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

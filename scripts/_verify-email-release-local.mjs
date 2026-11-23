/**
 * Local email-release gates on :3078 (no secrets printed).
 * Full Lettermint inbox requires LETTERMINT_PROJECT_TOKEN — marked BLOCKED if absent.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';

const BASE = process.env.EMAIL_VERIFY_BASE || 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = process.env.E2E_ADMIN_PASSWORD || 'AcceptNotify-3078!';
const OUT = path.resolve('opt/cursor-artifacts/email-release-local');
fs.mkdirSync(OUT, { recursive: true });

const report = [];
function note(name, status, detail) {
  report.push({ name, status, detail });
  console.log(`${status} ${name}`, detail != null ? JSON.stringify(detail).slice(0, 400) : '');
}

function runUnitGates() {
  // Prefer committed vitest suites (tsx is not a repo dependency).
  const specs = [
    'tests/email-core/unit/emailCore.test.ts',
    'tests/email-core/unit/lettermintWebhookSettingsCrypto.test.ts',
    'tests/email-core/unit/publicAppUrl.inviteAuth.test.ts',
  ];
  const vitestEntry = path.resolve('node_modules/vitest/vitest.mjs');
  const r = spawnSync(process.execPath, [vitestEntry, 'run', ...specs, '--reporter=dot'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: process.env,
  });
  const out = `${r.stdout || ''}\n${r.stderr || ''}`;
  const passed = /Test Files\s+\d+\s+passed/.test(out) && r.status === 0;
  note('unit-vitest-gates', passed ? 'PASS' : 'FAIL', {
    status: r.status,
    tail: out.trim().split(/\r?\n/).slice(-8).join(' | ').slice(0, 400),
  });
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(700);
  if (/\/admin/.test(page.url())) return;
  await page.waitForSelector('input[type="email"]', { timeout: 30000 });
  await page.locator('input[type="email"]').first().fill(EMAIL);
  await page.locator('input[type="password"]').first().fill(PASS);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function openNotificationsLettermint(page) {
  // Lettermint Save+Enable lives on Обзор (overview), not Настройки (event policy).
  const url = `${BASE}/admin?section=${encodeURIComponent('уведомления')}&tab=overview`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2000);
  const tabLink = page.locator('main a[href*="tab=overview"]').first();
  if ((await tabLink.count()) > 0) {
    await tabLink.click();
    await page.waitForTimeout(1200);
  }
  for (let i = 0; i < 30; i++) {
    const text = await page.locator('main').innerText();
    if (
      /Lettermint/i.test(text) ||
      /Сохранить и включить|Save and enable|Запази и включи|Изменить подключение|Edit connection/i.test(
        text,
      )
    ) {
      break;
    }
    if (!/Загрузка настроек почты|Loading email settings/i.test(text) && i > 8) break;
    await page.waitForTimeout(400);
  }
  const editBtn = page.getByRole('button', {
    name: /Изменить подключение|Edit connection|Промени връзката/i,
  });
  if ((await editBtn.count()) > 0) {
    await editBtn.first().click();
    await page.waitForTimeout(800);
  }
}

async function main() {
  runUnitGates();

  const healthRes = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(15000) });
  const health = await healthRes.json();
  note(
    'health-email-sending',
    health.email_sending_enabled === true ? 'PASS' : 'FAIL',
    { email_sending_enabled: health.email_sending_enabled },
  );

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await login(page);

    const settings = await page.evaluate(async (base) => {
      const res = await fetch(`${base}/api/email/settings`, { credentials: 'same-origin' });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, json };
    }, BASE);
    const s = settings.json || {};
    note(
      'encryption-configured',
      settings.status === 200 && s.encryption_configured === true ? 'PASS' : 'FAIL',
      {
        http: settings.status,
        encryption_configured: s.encryption_configured,
        worker_secret_configured: s.worker_secret_configured,
        send_block_reason: s.send_block_reason,
      },
    );
    note(
      'worker-secret',
      settings.status === 200 && s.worker_secret_configured === true ? 'PASS' : 'FAIL',
      { worker_secret_configured: s.worker_secret_configured },
    );
    note(
      'host-not-blocked',
      settings.status === 200 &&
        s.host_sending_enabled === true &&
        s.send_block_reason !== 'host_sending_disabled'
        ? 'PASS'
        : 'FAIL',
      { host_sending_enabled: s.host_sending_enabled, send_block_reason: s.send_block_reason },
    );

    await openNotificationsLettermint(page);
    const body = await page.locator('main').innerText();
    const hasLettermint = /Lettermint/i.test(body);
    const hasSaveEnable = /Сохранить и включить|Save and enable|Запази и включи/i.test(body);
    const hasEdit = /Изменить подключение|Edit connection|Промени връзката/i.test(body);
    const hasSendCheck = /Проверка отправки|Send check|Проверка на изпращане/i.test(body);
    const hasHostLine = /Сервер:|Server:|Сървър:/i.test(body);
    const hasWorkerLine = /Очередь \(worker\)|Queue worker|Опашка \(worker\)/i.test(body);
    const uiOk =
      hasLettermint &&
      (hasSaveEnable || hasEdit) &&
      hasHostLine &&
      hasWorkerLine;
    note('notifications-ui-loaded', uiOk ? 'PASS' : 'FAIL', {
      hasLettermint,
      hasSaveEnable,
      hasEdit,
      hasSendCheck,
      hasHostLine,
      hasWorkerLine,
      snippet: body.replace(/\s+/g, ' ').slice(0, 320),
      url: page.url(),
    });
    await page.screenshot({
      path: path.join(OUT, 'notifications-overview-lettermint.png'),
      fullPage: false,
    });

    const hasToken = Boolean((process.env.LETTERMINT_PROJECT_TOKEN || '').trim());
    if (!hasToken) {
      note(
        'inbox-e2e-lettermint',
        'BLOCKED',
        'No LETTERMINT_PROJECT_TOKEN in env — cannot complete provider inbox without pasting secrets. Operator: Save+Enable in UI with Project token, then controlled admin test only.',
      );
    } else {
      note('inbox-e2e-lettermint', 'SKIP', 'Token in env — use UI controlled test; script does not auto-send.');
    }
  } finally {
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

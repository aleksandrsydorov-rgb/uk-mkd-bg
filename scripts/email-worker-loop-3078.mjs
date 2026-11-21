/**
 * Managed local email outbox loop for firstrun :3078 only.
 *
 * Usage:
 *   node scripts/email-worker-loop-3078.mjs start
 *   node scripts/email-worker-loop-3078.mjs stop
 *   node scripts/email-worker-loop-3078.mjs status
 *   node scripts/email-worker-loop-3078.mjs run [--parent-pid N]
 *
 * - Single instance via lock file (survives HMR duplicate spawn attempts).
 * - Exits when :3078 stops listening (or --parent-pid dies).
 * - Calls secured POST /api/email/worker (never prints the secret).
 * - Refuses to start if awaiting outbox backlog > 0.
 */
import { createClient } from '@supabase/supabase-js';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  appendFileSync,
  openSync,
  closeSync,
} from 'node:fs';
import { resolve, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const INTERVAL_MS = 60_000;
const BASE_URL = process.env.EMAIL_WORKER_LOOP_BASE || 'http://127.0.0.1:3078';
const WORKER_URL = `${BASE_URL}/api/email/worker`;
const LOCK_DIR = resolve(ROOT, '.next-firstrun3078');
const LOCK_PATH = resolve(LOCK_DIR, 'email-worker-loop.lock.json');
const STOP_PATH = resolve(LOCK_DIR, 'email-worker-loop.stop');
const STATUS_PATH = resolve(ROOT, 'opt/cursor-artifacts/email-worker-loop-3078.status.json');
const LOG_PATH = resolve(ROOT, 'opt/cursor-artifacts/email-worker-loop-3078.log');

const AWAITING = ['queued', 'held', 'sending', 'blocked_not_ready'];
const CANCEL_REASON_PREFIX = 'Отменено администратором перед тестом';

function loadEnvLocal() {
  const raw = readFileSync(resolve(ROOT, '.env.local'), 'utf8');
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    env[m[1]] = m[2].replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
  }
  return env;
}

function nowIso() {
  return new Date().toISOString();
}

function sofiaStamp() {
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Sofia',
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(new Date());
  } catch {
    return nowIso();
  }
}

function ensureDirs() {
  mkdirSync(LOCK_DIR, { recursive: true });
  mkdirSync(dirname(STATUS_PATH), { recursive: true });
}

function logLine(msg) {
  ensureDirs();
  const line = `[${sofiaStamp()} Europe/Sofia] ${msg}\n`;
  appendFileSync(LOG_PATH, line, 'utf8');
  process.stdout.write(line);
}

function writeStatus(patch) {
  ensureDirs();
  let prev = {};
  try {
    if (existsSync(STATUS_PATH)) prev = JSON.parse(readFileSync(STATUS_PATH, 'utf8'));
  } catch {
    prev = {};
  }
  const next = {
    ...prev,
    ...patch,
    updated_at: nowIso(),
    updated_at_sofia: sofiaStamp(),
  };
  writeFileSync(STATUS_PATH, JSON.stringify(next, null, 2));
  return next;
}

function readLock() {
  try {
    if (!existsSync(LOCK_PATH)) return null;
    return JSON.parse(readFileSync(LOCK_PATH, 'utf8'));
  } catch {
    return null;
  }
}

function pidAlive(pid) {
  if (!pid || !Number.isFinite(Number(pid))) return false;
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch {
    return false;
  }
}

async function port3078Up() {
  try {
    const res = await fetch(BASE_URL + '/', { method: 'GET', redirect: 'manual' });
    return res.status > 0;
  } catch {
    return false;
  }
}

function clearStopFile() {
  try {
    if (existsSync(STOP_PATH)) unlinkSync(STOP_PATH);
  } catch {
    /* ignore */
  }
}

function acquireLock(meta) {
  ensureDirs();
  clearStopFile();
  const existing = readLock();
  if (existing?.pid && pidAlive(existing.pid) && existing.pid !== process.pid) {
    return { ok: false, reason: 'already_running', lock: existing };
  }
  // Stale lock — replace.
  const payload = {
    pid: process.pid,
    started_at: nowIso(),
    started_at_sofia: sofiaStamp(),
    base_url: BASE_URL,
    interval_ms: INTERVAL_MS,
    ...meta,
  };
  writeFileSync(LOCK_PATH, JSON.stringify(payload, null, 2));
  return { ok: true, lock: payload };
}

function releaseLock() {
  try {
    const lock = readLock();
    if (lock?.pid === process.pid && existsSync(LOCK_PATH)) unlinkSync(LOCK_PATH);
  } catch {
    /* ignore */
  }
  try {
    if (existsSync(STOP_PATH)) unlinkSync(STOP_PATH);
  } catch {
    /* ignore */
  }
}

function stopRequested() {
  return existsSync(STOP_PATH);
}

async function queueSnapshot(env) {
  const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !String(url).includes('55021')) {
    throw new Error('firstrun_db_not_configured');
  }
  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: rows, error } = await sb
    .from('email_outbox')
    .select('id, status, last_error_code');
  if (error) throw error;
  const byStatus = {};
  for (const r of rows || []) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;
  }
  const cancelledPreTest = (rows || []).filter(
    (r) =>
      r.status === 'cancelled' &&
      String(r.last_error_code || '').startsWith(CANCEL_REASON_PREFIX),
  );
  const awaiting = (rows || []).filter((r) => AWAITING.includes(r.status));
  const { count: properties } = await sb
    .from('properties')
    .select('id', { count: 'exact', head: true });
  return {
    byStatus,
    awaiting_count: awaiting.length,
    awaiting_ids: awaiting.map((r) => r.id),
    cancelled_pre_test_count: cancelledPreTest.length,
    cancelled_pre_test_ids: cancelledPreTest.map((r) => r.id),
    properties: properties ?? null,
  };
}

async function tick(env) {
  const secret = env.EMAIL_WORKER_SECRET;
  if (!secret) {
    return { ok: false, error: 'worker_secret_missing' };
  }
  const started = Date.now();
  let res;
  try {
    res = await fetch(WORKER_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-email-worker-secret': secret,
      },
      body: JSON.stringify({ limit: 10 }),
    });
  } catch (err) {
    return { ok: false, error: 'fetch_failed', detail: String(err?.message || err).slice(0, 120) };
  }
  let body = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  return {
    ok: res.ok && body.ok !== false,
    http_status: res.status,
    elapsed_ms: Date.now() - started,
    claimed: body.claimed ?? null,
    sent: body.sent ?? null,
    failed: body.failed ?? null,
    cancelled: body.cancelled ?? null,
    skipped: body.skipped ?? null,
    reason: body.reason ?? null,
    claimed_ids: body.claimed_ids ?? null,
  };
}

async function runLoop(opts = {}) {
  const env = { ...loadEnvLocal(), ...process.env };
  const parentPid = opts.parentPid ? Number(opts.parentPid) : null;

  if (!(await port3078Up())) {
    logLine('refuse_start: :3078 not listening');
    writeStatus({ state: 'refused', reason: 'port_3078_down' });
    process.exit(2);
  }

  const snap = await queueSnapshot(env);
  if (snap.awaiting_count > 0) {
    logLine(
      `refuse_start: awaiting_backlog=${snap.awaiting_count} ids=${snap.awaiting_ids.join(',')}`,
    );
    writeStatus({
      state: 'refused',
      reason: 'awaiting_backlog',
      queue: snap,
    });
    process.exit(3);
  }

  const lock = acquireLock({
    parent_pid: parentPid,
    cancelled_pre_test_count: snap.cancelled_pre_test_count,
  });
  if (!lock.ok) {
    logLine(`refuse_start: already_running pid=${lock.lock?.pid}`);
    writeStatus({ state: 'refused', reason: 'already_running', lock: lock.lock });
    process.exit(4);
  }

  logLine(
    `loop_start pid=${process.pid} interval_ms=${INTERVAL_MS} cancelled_pre_test=${snap.cancelled_pre_test_count} awaiting=0 properties=${snap.properties}`,
  );
  writeStatus({
    state: 'running',
    pid: process.pid,
    parent_pid: parentPid,
    interval_ms: INTERVAL_MS,
    base_url: BASE_URL,
    queue_at_start: snap,
    last_pass: null,
    passes: 0,
  });

  let passes = 0;
  let stopping = false;

  const shutdown = (why) => {
    if (stopping) return;
    stopping = true;
    logLine(`loop_stop reason=${why}`);
    writeStatus({ state: 'stopped', stop_reason: why, pid: process.pid });
    releaseLock();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('sigint'));
  process.on('SIGTERM', () => shutdown('sigterm'));

  // First pass soon (2s), then every 60s — so control tests don't wait a full minute.
  const firstDelay = opts.immediate ? 0 : 2000;

  const doPass = async () => {
    if (stopping || stopRequested()) {
      shutdown(stopRequested() ? 'stop_file' : 'stopping');
      return;
    }
    if (parentPid && !pidAlive(parentPid)) {
      shutdown('parent_exited');
      return;
    }
    if (!(await port3078Up())) {
      shutdown('port_3078_down');
      return;
    }

    const result = await tick(env);
    passes += 1;
    const pass = {
      pass: passes,
      at: nowIso(),
      at_sofia: sofiaStamp(),
      ...result,
    };
    writeStatus({
      state: 'running',
      pid: process.pid,
      parent_pid: parentPid,
      passes,
      last_pass: pass,
    });
    logLine(
      `pass=${passes} ok=${result.ok} http=${result.http_status ?? '-'} claimed=${result.claimed ?? 0} sent=${result.sent ?? 0} failed=${result.failed ?? 0} cancelled=${result.cancelled ?? 0} skipped=${result.skipped ?? false} reason=${result.reason ?? '-'}`,
    );
  };

  await new Promise((r) => setTimeout(r, firstDelay));
  await doPass();

  const timer = setInterval(() => {
    doPass().catch((err) => {
      logLine(`pass_error ${String(err?.message || err).slice(0, 160)}`);
    });
  }, INTERVAL_MS);

  // Keep alive
  await new Promise(() => {
    /* never resolves; exit via shutdown */
  });
  clearInterval(timer);
}

function cmdStatus() {
  const lock = readLock();
  let status = null;
  try {
    if (existsSync(STATUS_PATH)) status = JSON.parse(readFileSync(STATUS_PATH, 'utf8'));
  } catch {
    status = null;
  }
  const alive = lock?.pid ? pidAlive(lock.pid) : false;
  const out = {
    lock_present: Boolean(lock),
    lock_pid: lock?.pid ?? null,
    lock_pid_alive: alive,
    single_active_handler: alive && status?.state === 'running' && status?.pid === lock?.pid,
    status_path: STATUS_PATH,
    log_path: LOG_PATH,
    status,
  };
  console.log(JSON.stringify(out, null, 2));
  process.exit(alive ? 0 : 1);
}

function cmdStop() {
  ensureDirs();
  const lock = readLock();
  writeFileSync(STOP_PATH, nowIso(), 'utf8');
  if (lock?.pid && pidAlive(lock.pid)) {
    try {
      process.kill(lock.pid, 'SIGTERM');
    } catch {
      /* stop file is enough */
    }
    console.log(JSON.stringify({ ok: true, signaled_pid: lock.pid, stop_file: true }));
  } else {
    console.log(JSON.stringify({ ok: true, signaled_pid: null, stop_file: true, note: 'no_alive_lock' }));
    try {
      if (existsSync(LOCK_PATH)) unlinkSync(LOCK_PATH);
    } catch {
      /* ignore */
    }
  }
}

function cmdStart() {
  ensureDirs();
  clearStopFile();
  const existing = readLock();
  if (existing?.pid && pidAlive(existing.pid)) {
    console.log(
      JSON.stringify({
        ok: false,
        error: 'already_running',
        pid: existing.pid,
        status_path: STATUS_PATH,
      }),
    );
    process.exit(4);
  }
  try {
    if (existsSync(LOCK_PATH)) unlinkSync(LOCK_PATH);
  } catch {
    /* ignore stale */
  }
  const out = openSync(LOG_PATH, 'a');
  const child = spawn(process.execPath, [resolve(ROOT, 'scripts/email-worker-loop-3078.mjs'), 'run'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', out, out],
    env: process.env,
  });
  child.unref();
  closeSync(out);
  // Brief wait for lock
  setTimeout(() => {
    const lock = readLock();
    const alive = Boolean(lock?.pid && pidAlive(lock.pid));
    console.log(
      JSON.stringify({
        ok: alive,
        pid: lock?.pid ?? child.pid,
        status_path: STATUS_PATH,
        log_path: LOG_PATH,
      }),
    );
    process.exit(alive ? 0 : 1);
  }, 3500);
}

const argv = process.argv.slice(2);
const cmd = argv[0] || 'status';
const parentIdx = argv.indexOf('--parent-pid');
const parentPid = parentIdx >= 0 ? argv[parentIdx + 1] : null;

if (cmd === 'status') cmdStatus();
else if (cmd === 'stop') cmdStop();
else if (cmd === 'start') cmdStart();
else if (cmd === 'run') {
  runLoop({ parentPid, immediate: argv.includes('--immediate') }).catch((err) => {
    logLine(`fatal ${String(err?.message || err)}`);
    writeStatus({ state: 'fatal', error: String(err?.message || err).slice(0, 200) });
    releaseLock();
    process.exit(1);
  });
} else {
  console.error('usage: start|stop|status|run [--parent-pid N] [--immediate]');
  process.exit(1);
}

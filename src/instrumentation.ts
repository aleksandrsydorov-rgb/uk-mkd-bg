/**
 * Server boot hook. On local firstrun :3078 only, ensure a single managed
 * email outbox loop is attached to this Next process lifecycle.
 * Never enables on Vercel/VPS. Does not print secrets.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'edge') return;
  if (process.env.VERCEL) return;
  if (process.env.EMAIL_WORKER_LOCAL_LOOP !== 'true') return;

  const dist = String(process.env.NEXT_DIST_DIR || '');
  const isFirstrun3078 =
    dist.includes('firstrun3078') ||
    String(process.env.PORT || '') === '3078' ||
    String(process.env.EMAIL_WORKER_LOOP_BASE || '').includes(':3078');
  if (!isFirstrun3078) return;

  const g = globalThis as typeof globalThis & {
    __amadeus11EmailWorkerLoopSpawned?: boolean;
  };
  if (g.__amadeus11EmailWorkerLoopSpawned) return;
  g.__amadeus11EmailWorkerLoopSpawned = true;

  // Deferred so the HTTP server is listening before the first health check.
  setTimeout(() => {
    try {
      // Dynamic require keeps Edge bundles clean; register() is Node-only above.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { spawn } = require('node:child_process') as typeof import('node:child_process');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require('node:path') as typeof import('node:path');
      const script = path.join(process.cwd(), 'scripts', 'email-worker-loop-3078.mjs');
      const child = spawn(
        process.execPath,
        [script, 'run', '--parent-pid', String(process.pid)],
        {
          cwd: process.cwd(),
          detached: false,
          stdio: 'ignore',
          env: process.env,
          windowsHide: true,
        },
      );
      child.on('error', () => {
        /* lock/status files carry diagnostics; avoid noisy boot failures */
      });
    } catch {
      /* non-fatal for app boot */
    }
  }, 4000);
}

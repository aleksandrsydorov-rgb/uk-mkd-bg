/**
 * Cabinet invite email: Accept button + public /auth/invite?token= URL.
 * Does not send mail to real owners.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const HEAD = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();

const out = execSync(
  'npx --yes tsx ./scripts/_invite-email-link-checks.ts',
  { encoding: 'utf8', cwd: process.cwd() },
);
console.log(out);
const report = JSON.parse(out.trim().split('\n').filter(Boolean).pop());
report.head = HEAD;
report.checkedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'invite-email-link-verify.json'), JSON.stringify(report, null, 2));
if (report.fail > 0) process.exitCode = 1;

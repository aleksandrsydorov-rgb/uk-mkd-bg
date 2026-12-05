/**
 * Build a single-transaction script: migration body + schema_migrations INSERT.
 * Only unwraps a single outermost BEGIN/COMMIT pair (first/last matching lines).
 * Refuses if the body still contains top-level BEGIN/COMMIT (nested txn control).
 *
 * Usage: node wrap-migration-atomic.mjs <version> <path-to.sql> > wrapped.sql
 */
import fs from 'node:fs';

const version = process.argv[2];
const file = process.argv[3];
if (!version || !file) {
  console.error('usage: wrap-migration-atomic.mjs <version> <file.sql>');
  process.exit(2);
}

const raw = fs.readFileSync(file, 'utf8');
const lines = raw.split(/\r?\n/);
const beginIdx = lines.findIndex((l) => /^\s*begin\s*;\s*$/i.test(l));
let commitIdx = -1;
for (let i = lines.length - 1; i >= 0; i -= 1) {
  if (/^\s*commit\s*;\s*$/i.test(lines[i])) {
    commitIdx = i;
    break;
  }
}

if (beginIdx < 0 || commitIdx < 0 || commitIdx <= beginIdx) {
  console.error(`ATOMIC_REFUSAL ${version}: missing outer BEGIN/COMMIT pair`);
  process.exit(3);
}

const bodyLines = lines.slice(beginIdx + 1, commitIdx);
const nested = bodyLines.some((l) => /^\s*(begin|commit|rollback)\s*;\s*$/i.test(l));
if (nested) {
  console.error(`ATOMIC_REFUSAL ${version}: nested top-level BEGIN/COMMIT/ROLLBACK in body`);
  process.exit(4);
}

const body = bodyLines.join('\n').replace(/\s+$/, '');
// Session advisory locks cannot span docker run --rm / separate psql invocations.
// Hold a transaction-scoped lock for the duration of this atomic apply+record.
const out = `-- atomic apply+record for ${version}
-- Generated wrapper: outer BEGIN/COMMIT of source stripped; registry insert in same txn.
begin;
select pg_advisory_xact_lock(872650376);

${body}

insert into supabase_migrations.schema_migrations(version)
values ('${version}')
on conflict do nothing;

commit;
`;

process.stdout.write(out.endsWith('\n') ? out : `${out}\n`);

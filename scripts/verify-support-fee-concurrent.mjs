/**
 * Concurrent acceptance: two parallel DB sessions on isolated year 2099 test rows.
 * Creates only marked test records, then deletes them. Does not touch 2026/2027 live data.
 * No emails. No batch late processor on live years.
 */
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

const CTR = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const YEAR = 2099;
const NOTE = 'sf_conc_test_2099';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

function psql(sql, { file } = {}) {
  if (file) {
    const r = spawnSync(
      'docker',
      ['exec', '-i', CTR, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', file],
      { encoding: 'utf8' },
    );
    return r;
  }
  const r = spawnSync(
    'docker',
    ['exec', '-i', CTR, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tAc', sql],
    { encoding: 'utf8', input: '' },
  );
  return r;
}

function psqlFile(contents, name) {
  const host = path.resolve('tmp', name);
  fs.mkdirSync(path.dirname(host), { recursive: true });
  fs.writeFileSync(host, contents, 'utf8');
  const remote = `/tmp/${name}`;
  spawnSync('docker', ['cp', host, `${CTR}:${remote}`], { encoding: 'utf8' });
  return remote;
}

function adminPreamble() {
  return `
select set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
select set_config('request.jwt.claim.email', 'admin@e2e.local', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
`;
}

function setup() {
  const sql = `
begin;
${adminPreamble()}
do $$
declare
  v_pid bigint;
  v_aid uuid;
  v_rate numeric;
  v_n int;
begin
  select count(*) into v_n from public.properties;
  if v_n <> 115 then raise exception 'props=%', v_n; end if;

  select p.id into v_pid from public.properties p order by p.id offset 20 limit 1;

  begin
    perform public.upsert_support_fee_annual_policy(
      ${YEAR}, true, 10, 10, public.support_fee_early_deadline(${YEAR})
    );
    perform public.publish_support_fee_annual_policy(${YEAR});
  exception when others then null;
  end;

  select r.rate into v_rate from public.resolve_support_tariff_for_year(${YEAR}) r;
  if v_rate is null then
    select r.rate into v_rate from public.resolve_support_tariff_for_year(2027) r;
  end if;
  if v_rate is null then raise exception 'no tariff'; end if;

  update public.support_fee_assessments a
     set late_penalty_ledger_id = null,
         early_discount_ledger_id = null,
         individual_discount_ledger_id = null
   where a.property_id = v_pid and a.billing_year = ${YEAR};
  delete from public.support_fee_allocations al
   using public.support_fee_assessments a
   where al.assessment_id = a.id and a.property_id = v_pid and a.billing_year = ${YEAR};
  delete from public.support_fee_assessment_terms_history h
   using public.support_fee_assessments a
   where h.assessment_id = a.id and a.property_id = v_pid and a.billing_year = ${YEAR};
  update public.support_fee_ledger l
     set reverses_ledger_id = null,
         idempotency_key = null
   where l.property_id = v_pid and (l.period = '${YEAR}' or coalesce(l.note,'') like '%${NOTE}%');
  delete from public.support_fee_ledger l
   where l.property_id = v_pid and (l.period = '${YEAR}' or coalesce(l.note,'') like '%${NOTE}%');
  delete from public.support_fee_assessments a
   where a.property_id = v_pid and a.billing_year = ${YEAR};

  perform set_config('uk.support_fee_test_as_of',
    (public.support_fee_early_deadline(${YEAR}) - interval '20 days')::text, true);

  perform public.charge_support_fee(v_pid, '${YEAR}');

  select a.id into v_aid from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = ${YEAR}
    and lower(coalesce(a.status,'open')) not in ('void','corrected')
  order by a.created_at desc limit 1;

  if v_aid is null then raise exception 'charge failed'; end if;

  update public.support_fee_assessments
     set terms_reason = '${NOTE}'
   where id = v_aid;

  raise notice 'SETUP pid=% aid=%', v_pid, v_aid;
end $$;
commit;
`;
  const remote = psqlFile(sql, 'sf_conc_setup.sql');
  const r = psql('', { file: remote });
  if (r.status !== 0) throw new Error(`setup failed: ${r.stderr || r.stdout}`);
  const metaSql = `
begin;
${adminPreamble()}
select a.property_id::text || '|' || a.id::text || '|' || a.base_amount::text || '|' || a.early_amount::text || '|' || a.remaining_due::text
from public.support_fee_assessments a
where a.billing_year = ${YEAR} and coalesce(a.terms_reason,'') = '${NOTE}'
order by a.created_at desc limit 1;
rollback;
`;
  const metaRemote = psqlFile(metaSql, 'sf_conc_meta.sql');
  const metaR = psql('', { file: metaRemote });
  const meta = (metaR.stdout || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => /^\d+\|/.test(l));
  if (!meta) throw new Error(`meta parse failed: ${metaR.stdout} ${metaR.stderr}`);
  const [pid, aid, base, early, rem] = meta.split('|');
  return { pid: Number(pid), aid, base: Number(base), early: Number(early), rem: Number(rem) };
}

function cleanup(pid) {
  const sql = `
begin;
${adminPreamble()}
do $$
declare
  v_pid bigint := ${pid};
begin
  -- Clear ledger FKs on assessments before deleting ledger rows.
  update public.support_fee_assessments a
     set late_penalty_ledger_id = null,
         early_discount_ledger_id = null,
         individual_discount_ledger_id = null
   where a.property_id = v_pid and a.billing_year = ${YEAR};

  delete from public.support_fee_allocations al
   using public.support_fee_assessments a
   where al.assessment_id = a.id and a.property_id = v_pid and a.billing_year = ${YEAR};
  delete from public.support_fee_assessment_terms_history h
   using public.support_fee_assessments a
   where h.assessment_id = a.id and a.property_id = v_pid and a.billing_year = ${YEAR};

  -- Null reverse links among test ledger rows, then delete.
  update public.support_fee_ledger l
     set reverses_ledger_id = null,
         idempotency_key = null
   where l.property_id = v_pid and (l.period = '${YEAR}' or coalesce(l.note,'') like '%${NOTE}%');
  delete from public.support_fee_ledger l
   where l.property_id = v_pid and (l.period = '${YEAR}' or coalesce(l.note,'') like '%${NOTE}%');
  delete from public.support_fee_assessments a
   where a.property_id = v_pid and a.billing_year = ${YEAR};
  update public.properties p
     set debt = (
       select coalesce(sum(round(a.remaining_due,2)),0)
       from public.support_fee_assessments a
       where a.property_id = p.id
         and lower(coalesce(a.status,'open')) not in ('void','corrected')
     )
   where p.id = v_pid;
end $$;
commit;
`;
  const remote = psqlFile(sql, 'sf_conc_cleanup.sql');
  const r = psql('', { file: remote });
  if (r.status !== 0) throw new Error(`cleanup failed: ${r.stderr || r.stdout}`);
}

function runParallel(sessionA, sessionB) {
  const fa = psqlFile(sessionA, 'sf_conc_a.sql');
  const fb = psqlFile(sessionB, 'sf_conc_b.sql');
  return new Promise((resolve) => {
    let done = 0;
    const out = { a: null, b: null };
    const finish = () => {
      done += 1;
      if (done === 2) resolve(out);
    };
    const args = (file) => [
      'exec',
      CTR,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-f',
      file,
    ];
    const ca = spawn('docker', args(fa));
    const cb = spawn('docker', args(fb));
    let aOut = '',
      bOut = '',
      aErr = '',
      bErr = '';
    ca.stdout.on('data', (d) => (aOut += d));
    ca.stderr.on('data', (d) => (aErr += d));
    cb.stdout.on('data', (d) => (bOut += d));
    cb.stderr.on('data', (d) => (bErr += d));
    ca.on('close', (code) => {
      out.a = { code, stdout: aOut, stderr: aErr };
      finish();
    });
    cb.on('close', (code) => {
      out.b = { code, stdout: bOut, stderr: bErr };
      finish();
    });
  });
}

function counts(pid, aid) {
  const row = psql(`
select
  (select count(*) from support_fee_ledger l where l.property_id=${pid} and l.period='${YEAR}' and l.kind='early_discount'
     and not exists (select 1 from support_fee_ledger r where r.reverses_ledger_id=l.id))::text
  || '|' ||
  (select count(*) from support_fee_ledger l where l.property_id=${pid} and l.period='${YEAR}' and l.kind='late_penalty'
     and not exists (
       select 1 from support_fee_ledger r
       where r.reverses_ledger_id=l.id
         and r.kind in ('late_penalty_reversal','late_increase_waive')
     ))::text
  || '|' ||
  (select count(*) from support_fee_ledger l where l.property_id=${pid} and l.period='${YEAR}' and l.kind='individual_discount'
     and not exists (select 1 from support_fee_ledger r where r.reverses_ledger_id=l.id))::text
  || '|' ||
  (select round(remaining_due,2)::text from support_fee_assessments where id='${aid}')
  || '|' ||
  (select round(coalesce(debt,0),2)::text from properties where id=${pid})
  || '|' ||
  (select count(*) from support_fee_ledger where property_id=${pid} and period='${YEAR}' and kind='payment');
`).stdout.trim();
  const [early, late, ind, rem, debt, pays] = row.split('|').map(Number);
  return { early, late, ind, rem, debt, pays, raw: row };
}

async function main() {
  let ctx;
  try {
    ctx = setup();
    note('setup_isolated_2099', true, ctx);

    const beforeDeadline = `public.support_fee_early_deadline(${YEAR}) - interval '5 days'`;
    const afterStart = `public.support_fee_year_start(${YEAR}) + interval '1 hour'`;

    // --- A: two parallel late applies ---
    {
      const a = `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${afterStart})::text, true);
select public.apply_support_fee_late_penalty('${ctx.aid}'::uuid, ${afterStart});
commit;
`;
      const b = `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${afterStart})::text, true);
select pg_sleep(0.05);
select public.apply_support_fee_late_penalty('${ctx.aid}'::uuid, ${afterStart});
commit;
`;
      const out = await runParallel(a, b);
      note('parallel_late_sessions_exit0', out.a.code === 0 && out.b.code === 0, {
        a: out.a.stderr || out.a.stdout.slice(-200),
        b: out.b.stderr || out.b.stdout.slice(-200),
      });
      const c = counts(ctx.pid, ctx.aid);
      note('parallel_late_no_duplicate', c.late === 1, c);
      // reverse late for next scenarios
      {
        const rev = psqlFile(
          `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${afterStart})::text, true);
select public.reverse_support_fee_late_penalty('${ctx.aid}'::uuid, '${NOTE} reverse', ${afterStart});
commit;
`,
          'sf_conc_rev.sql',
        );
        psql('', { file: rev });
      }
    }

    // --- B: parallel payment + late (payment before deadline path vs late after) ---
    // Reset remaining to base if needed
    {
      const half = Math.round((ctx.early / 2) * 100) / 100;
      const a = `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${beforeDeadline})::text, true);
select public.record_support_payment(
  ${ctx.pid}, ${half}, '${NOTE} pay concurrent', gen_random_uuid(),
  ${beforeDeadline}, null, null, null, ${YEAR}
);
commit;
`;
      const b = `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${afterStart})::text, true);
select pg_sleep(0.02);
select public.apply_support_fee_late_penalty('${ctx.aid}'::uuid, ${afterStart});
commit;
`;
      const out = await runParallel(a, b);
      note('parallel_pay_and_late_exit0', out.a.code === 0 && out.b.code === 0, {
        aErr: (out.a.stderr || '').slice(0, 180),
        bErr: (out.b.stderr || '').slice(0, 180),
      });
      const c = counts(ctx.pid, ctx.aid);
      note('parallel_pay_late_at_most_one_late', c.late <= 1, c);
      note('parallel_pay_late_remaining_nonneg', c.rem >= 0 && Number.isFinite(c.rem), c);
      // If both ran: either late applied on unpaid residual, or early path blocked late — no double late
      note('parallel_pay_late_ledger_consistent', c.late + c.early <= 2 && c.pays >= 1, c);
    }

    // Fresh assessment for terms concurrency (cleanup mid-property year and re-charge)
    cleanup(ctx.pid);
    ctx = setup();

    // --- C: parallel set_terms 5% and 10% after unlock ---
    {
      const a = `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${afterStart})::text, true);
select public.set_support_fee_assessment_terms('${ctx.aid}'::uuid, 'policy', 5, '${NOTE} t5', gen_random_uuid());
commit;
`;
      const b = `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${afterStart})::text, true);
select pg_sleep(0.02);
select public.set_support_fee_assessment_terms('${ctx.aid}'::uuid, 'policy', 10, '${NOTE} t10', gen_random_uuid());
commit;
`;
      const out = await runParallel(a, b);
      note('parallel_terms_exit0', out.a.code === 0 && out.b.code === 0, {
        a: (out.a.stderr || out.a.stdout).slice(-120),
        b: (out.b.stderr || out.b.stdout).slice(-120),
      });
      const pct = Number(
        psql(`select individual_discount_percent::text from support_fee_assessments where id='${ctx.aid}';`).stdout.trim(),
      );
      note('parallel_terms_final_pct_5_or_10', pct === 5 || pct === 10, { pct });
      const net = Number(
        psql(`
select coalesce(round(sum(case when kind='individual_discount' then amount
  when kind='individual_discount_reversal' then -amount else 0 end),2),0)::text
from support_fee_ledger where property_id=${ctx.pid} and period='${YEAR}'
  and kind in ('individual_discount','individual_discount_reversal');
`).stdout.trim(),
      );
      const expected10 = Math.round(ctx.base * 0.1 * 100) / 100;
      const expected5 = Math.round(ctx.base * 0.05 * 100) / 100;
      // Net must equal final pct of base (not 15%)
      const okNet =
        (pct === 10 && Math.abs(net - expected10) <= 0.02) ||
        (pct === 5 && Math.abs(net - expected5) <= 0.02);
      note('parallel_terms_no_stacked_percent', okNet, { pct, net, expected5, expected10 });
    }

    // --- D: two parallel payments same year ---
    cleanup(ctx.pid);
    ctx = setup();
    {
      const amt = Math.round((ctx.early / 3) * 100) / 100;
      const a = `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${beforeDeadline})::text, true);
select public.record_support_payment(
  ${ctx.pid}, ${amt}, '${NOTE} payA', gen_random_uuid(),
  ${beforeDeadline}, null, null, null, ${YEAR}
);
commit;
`;
      const b = `
begin;
${adminPreamble()}
select set_config('uk.support_fee_test_as_of', (${beforeDeadline})::text, true);
select public.record_support_payment(
  ${ctx.pid}, ${amt}, '${NOTE} payB', gen_random_uuid(),
  ${beforeDeadline}, null, null, null, ${YEAR}
);
commit;
`;
      const out = await runParallel(a, b);
      note('parallel_two_payments_exit0', out.a.code === 0 && out.b.code === 0);
      const c = counts(ctx.pid, ctx.aid);
      note('parallel_two_payments_both_recorded', c.pays === 2, c);
      const expectRem = Math.round((ctx.rem - 2 * amt) * 100) / 100;
      note('parallel_two_payments_remaining', Math.abs(c.rem - expectRem) <= 0.02, {
        rem: c.rem,
        expectRem,
      });
    }

    note('props_still_115', Number(psql('select count(*)::text from properties;').stdout.trim()) === 115);
  } catch (e) {
    note('fatal', false, String(e?.stack || e));
  } finally {
    if (ctx?.pid) {
      try {
        cleanup(ctx.pid);
        note('cleanup_2099', true, `pid=${ctx.pid}`);
        const left = Number(
          psql(
            `select count(*)::text from support_fee_assessments where billing_year=${YEAR} and coalesce(terms_reason,'')='${NOTE}';`,
          ).stdout.trim(),
        );
        note('cleanup_no_test_rows_left', left === 0, { left });
      } catch (e) {
        note('cleanup_failed', false, String(e));
      }
    }
  }

  const outPath = path.join(OUT, 'sf-terms-concurrent-results.json');
  fs.writeFileSync(outPath, JSON.stringify({ at: new Date().toISOString(), year: YEAR, results }, null, 2));
  console.log('WROTE', outPath);
  const failed = results.filter((r) => !r.ok);
  if (failed.length) {
    console.error('FAILED', failed);
    process.exitCode = 1;
  } else {
    console.log('ALL_CONCURRENT_CHECKS_PASSED');
  }
}

main();

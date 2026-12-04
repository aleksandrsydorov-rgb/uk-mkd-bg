#!/usr/bin/env node
/**
 * Release gate: every SQL migration / package SQL file must be valid UTF-8
 * with no BOM and no U+FFFD replacement characters.
 *
 * Exit 0 on success, 1 on failure (blocks commit / pack / release).
 */
import { scanSqlUtf8 } from './lib/sqlUtf8Gate.mjs';

const { files, bad, badCount } = scanSqlUtf8();
if (badCount) {
  console.error(
    JSON.stringify(
      {
        ok: false,
        gate: 'migrations-utf8',
        filesScanned: files,
        badCount,
        bad,
      },
      null,
      2,
    ),
  );
  console.error(
    `UTF-8 GATE FAIL: ${badCount} SQL file(s) are not valid UTF-8. Fix encoding before commit/pack/release.`,
  );
  process.exit(1);
}
console.log(
  JSON.stringify({
    ok: true,
    gate: 'migrations-utf8',
    filesScanned: files,
    badCount: 0,
  }),
);

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const DEFAULT_SQL_SCAN_DIRS = [
  path.join(root, 'supabase', 'migrations'),
  path.join(root, 'supabase', 'packages'),
];

/** @param {Buffer} buf */
export function validateUtf8Buffer(buf) {
  let i = 0;
  while (i < buf.length) {
    const c = buf[i];
    if (c <= 0x7f) {
      i += 1;
      continue;
    }
    if ((c & 0xe0) === 0xc0) {
      if (i + 1 >= buf.length || (buf[i + 1] & 0xc0) !== 0x80 || c < 0xc2) {
        return { ok: false, at: i, reason: 'invalid_2byte' };
      }
      i += 2;
      continue;
    }
    if ((c & 0xf0) === 0xe0) {
      if (
        i + 2 >= buf.length ||
        (buf[i + 1] & 0xc0) !== 0x80 ||
        (buf[i + 2] & 0xc0) !== 0x80
      ) {
        return { ok: false, at: i, reason: 'invalid_3byte' };
      }
      i += 3;
      continue;
    }
    if ((c & 0xf8) === 0xf0) {
      if (
        i + 3 >= buf.length ||
        (buf[i + 1] & 0xc0) !== 0x80 ||
        (buf[i + 2] & 0xc0) !== 0x80 ||
        (buf[i + 3] & 0xc0) !== 0x80
      ) {
        return { ok: false, at: i, reason: 'invalid_4byte' };
      }
      i += 4;
      continue;
    }
    return { ok: false, at: i, reason: 'orphan_high_byte' };
  }
  const text = buf.toString('utf8');
  if (text.includes('\uFFFD')) {
    return { ok: false, at: text.indexOf('\uFFFD'), reason: 'replacement_char' };
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { ok: false, at: 0, reason: 'utf8_bom' };
  }
  return { ok: true };
}

/** @param {string} dir @param {string[]} acc */
function walkSql(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkSql(p, acc);
    else if (ent.name.endsWith('.sql')) acc.push(p);
  }
  return acc;
}

export function scanSqlUtf8(dirs = DEFAULT_SQL_SCAN_DIRS) {
  const files = dirs.flatMap((d) => walkSql(d));
  const bad = [];
  for (const abs of files) {
    const buf = fs.readFileSync(abs);
    const result = validateUtf8Buffer(buf);
    if (!result.ok) {
      let line = 1;
      for (let i = 0; i < (result.at ?? 0) && i < buf.length; i += 1) {
        if (buf[i] === 0x0a) line += 1;
      }
      bad.push({
        file: path.relative(root, abs).replace(/\\/g, '/'),
        at: result.at,
        line,
        reason: result.reason,
      });
    }
  }
  return { files: files.length, bad, badCount: bad.length };
}

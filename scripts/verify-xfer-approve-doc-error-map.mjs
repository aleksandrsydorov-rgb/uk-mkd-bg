/** Pure mapper checks — no DB, no approve. */
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
import path from 'path';
import { register } from 'node:module';

// Load TS via tsx if available; else dynamic import of compiled path fails — use inline duplicate of probe logic.
function postgrestErrParts(err) {
  const obj = err && typeof err === 'object' ? err : null;
  const message =
    obj && 'message' in obj
      ? String(obj.message ?? '')
      : err instanceof Error
        ? err.message
        : String(err ?? '');
  return {
    code: obj && 'code' in obj ? String(obj.code ?? '') : '',
    message,
    details: obj && 'details' in obj ? String(obj.details ?? '') : '',
    hint: obj && 'hint' in obj ? String(obj.hint ?? '') : '',
  };
}

function isBuildingDocumentsRegisterFailure(err) {
  const { code, message, details, hint } = postgrestErrParts(err);
  const probe = [code, message, details, hint].filter(Boolean).join(' | ');
  if (!/building_documents/i.test(probe)) return false;
  return (
    code === '42501' ||
    /permission denied/i.test(probe) ||
    /row-level security/i.test(probe) ||
    /violates row-level/i.test(probe)
  );
}

const cases = [
  {
    name: 'table privilege denied',
    err: { message: 'permission denied for table building_documents', code: '42501' },
    expect: true,
  },
  {
    name: 'rls denied',
    err: {
      message: 'new row violates row-level security policy for table "building_documents"',
      code: '42501',
    },
    expect: true,
  },
  {
    name: 'other table privilege',
    err: { message: 'permission denied for table properties', code: '42501' },
    expect: false,
  },
  {
    name: 'approve business error',
    err: { message: 'admin_approve_owner_transfer: not pending', code: 'P0001' },
    expect: false,
  },
];

let failed = 0;
for (const c of cases) {
  const got = isBuildingDocumentsRegisterFailure(c.err);
  const ok = got === c.expect;
  console.log(`${ok ? 'OK' : 'FAIL'} ${c.name}: got=${got} expect=${c.expect}`);
  if (!ok) failed += 1;
}
process.exitCode = failed ? 1 : 0;

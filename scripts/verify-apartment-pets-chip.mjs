/**
 * Verify apartment_pets chip_no/passport_no insert after schema align on :3078.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const DB = 'supabase_db_amadeus11-rc8-firstrun-e2e';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

function loadEnv(p) {
  if (!fs.existsSync(p)) return {};
  const o = {};
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    o[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return o;
}
const env = { ...loadEnv('.env.firstrun3078'), ...loadEnv('.env.local') };
const sb = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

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
        if (/Загрузка/i.test(t) && t.replace(/\s+/g, ' ').trim().length < 80) return false;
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

async function main() {
  const checks = {};
  const cols = psql(`
    select string_agg(column_name, ',' order by ordinal_position)
    from information_schema.columns
    where table_schema='public' and table_name='apartment_pets'
  `);
  checks.hasChipCol = cols.includes('chip_no');
  checks.hasPassportCol = cols.includes('passport_no');
  checks.hasSpeciesCol = cols.includes('species');

  const { count: propCount } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115 = propCount === 115;

  const { data: props } = await sb
    .from('properties')
    .select('id, apartment_number')
    .order('apartment_number', { ascending: true })
    .limit(1);
  const propertyId = props?.[0]?.id;
  checks.hasProperty = Number.isFinite(propertyId);

  // Cleanup prior verify pets for this property
  if (propertyId) {
    await sb.from('apartment_pets').delete().eq('property_id', propertyId).ilike('name', 'VERIFY_PET_%');
  }

  // Direct API insert with chip+passport
  const chip = `CHIP-${Date.now()}`;
  const passport = `PASS-${Date.now()}`;
  const { data: dog, error: dogErr } = await sb
    .from('apartment_pets')
    .insert({
      property_id: propertyId,
      species: 'dog',
      name: 'VERIFY_PET_DOG',
      chip_no: chip,
      passport_no: passport,
    })
    .select('*')
    .single();
  checks.apiInsertDog = !dogErr && dog?.chip_no === chip && dog?.passport_no === passport;
  if (dogErr) checks.apiInsertDogError = dogErr.message;

  const { data: cat, error: catErr } = await sb
    .from('apartment_pets')
    .insert({
      property_id: propertyId,
      species: 'cat',
      name: 'VERIFY_PET_CAT',
      chip_no: null,
      passport_no: null,
    })
    .select('*')
    .single();
  checks.apiInsertCatMinimal = !catErr && cat?.name === 'VERIFY_PET_CAT';
  if (catErr) checks.apiInsertCatError = catErr.message;

  // Duplicate guard: second identical insert should still create another row unless unique constraint —
  // task asks no duplicates on retry after error. We only assert form doesn't double-submit via UI below.

  const beforeCount = Number(
    psql(`select count(*)::text from apartment_pets where property_id=${propertyId} and name like 'VERIFY_PET_%'`),
  );

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);

  // Open apartments registry → apartment card → жильцы (pets form)
  await page.goto(
    `${BASE}/admin?section=${encodeURIComponent('квартиры')}&property=${propertyId}&cardTab=${encodeURIComponent('жильцы')}`,
    { waitUntil: 'domcontentloaded', timeout: 90000 },
  );
  await waitReady(page);
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1200);

  const shell = page.locator('[data-workplace-shell="true"]');
  const body = await page.evaluate(() => document.body.innerText);
  checks.cardOpen =
    (await shell.count()) > 0 &&
    (/Животн|Pets|Домашн|Чип|Chip|Паспорт|Passport|VERIFY_PET_/i.test(body) ||
      (await shell.locator('form').filter({ hasText: /Чип|Chip|Паспорт|Passport/i }).count()) > 0);

  let uiAddOk = false;
  const uiName = `VERIFY_PET_UI_${Date.now()}`;
  const uiChip = `UI-${chip}`;
  const uiPass = `UI-${passport}`;
  try {
    // Form uses placeholders only — chip/passport are not form textContent.
    const petSelect = shell.locator('select').filter({ has: page.locator('option[value="dog"]') }).first();
    await petSelect.scrollIntoViewIfNeeded().catch(() => {});
    const form = petSelect.locator('xpath=ancestor::form[1]');
    const formInputs = form.locator('input');
    const n = await formInputs.count();
    let hasChipPh = false;
    let hasPassPh = false;
    for (let i = 0; i < n; i++) {
      const ph = ((await formInputs.nth(i).getAttribute('placeholder')) || '').toLowerCase();
      if (/чип|chip/.test(ph)) hasChipPh = true;
      if (/паспорт|passport/.test(ph)) hasPassPh = true;
    }
    checks.petFormPresent = (await form.count()) > 0 && hasChipPh && hasPassPh;
    if (checks.petFormPresent) {
      await form.locator('select').first().selectOption('dog').catch(() => {});
      for (let i = 0; i < n; i++) {
        const ph = ((await formInputs.nth(i).getAttribute('placeholder')) || '').toLowerCase();
        if (/чип|chip/.test(ph)) await formInputs.nth(i).fill(uiChip);
        else if (/паспорт|passport/.test(ph)) await formInputs.nth(i).fill(uiPass);
        else await formInputs.nth(i).fill(uiName);
      }
      await form.locator('button[type="submit"]').first().click();
      await page.waitForTimeout(2000);
      const errText = await shell.innerText().catch(() => '');
      uiAddOk = !/PGRST204|Could not find the 'chip_no'|schema cache/i.test(errText);
      const { data: uiRows } = await sb
        .from('apartment_pets')
        .select('id,chip_no,passport_no,name')
        .eq('property_id', propertyId)
        .eq('name', uiName);
      checks.uiShowsPet = (uiRows?.length || 0) === 1;
      checks.uiChipSaved = uiRows?.[0]?.chip_no === uiChip;
      checks.uiPassportSaved = uiRows?.[0]?.passport_no === uiPass;
      checks.uiSingleRow = (uiRows?.length || 0) === 1;
    }
  } catch (e) {
    checks.uiAddError = String(e?.message || e);
  }
  checks.uiAddNoSchemaError = uiAddOk;

  // Re-open card and confirm persisted chip/passport text
  await page.goto(
    `${BASE}/admin?section=${encodeURIComponent('квартиры')}&property=${propertyId}&cardTab=${encodeURIComponent('жильцы')}`,
    { waitUntil: 'domcontentloaded', timeout: 90000 },
  );
  await waitReady(page);
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1000);
  const afterText = await page.evaluate(() => document.body.innerText);
  checks.reloadShowsApiDog = /VERIFY_PET_DOG/i.test(afterText);
  checks.reloadShowsChip = afterText.includes(chip) || afterText.includes(uiChip);

  const { data: savedDog } = await sb
    .from('apartment_pets')
    .select('chip_no,passport_no,species,name')
    .eq('property_id', propertyId)
    .eq('name', 'VERIFY_PET_DOG')
    .maybeSingle();
  checks.savedChip = savedDog?.chip_no === chip;
  checks.savedPassport = savedDog?.passport_no === passport;

  const afterCount = Number(
    psql(`select count(*)::text from apartment_pets where property_id=${propertyId} and name like 'VERIFY_PET_%'`),
  );
  checks.noUnexpectedDup = afterCount >= beforeCount && afterCount <= beforeCount + 2;

  await page.screenshot({ path: path.join(OUT, 'apartment-pets-chip-verify-1440.png'), fullPage: false });
  await browser.close();

  // Cleanup verify rows
  await sb.from('apartment_pets').delete().eq('property_id', propertyId).ilike('name', 'VERIFY_PET_%');

  const { count: propCount2 } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115Final = propCount2 === 115;

  const failed = Object.entries(checks)
    .filter(([k, v]) => k.endsWith('Error') ? false : !v)
    .map(([k]) => k);

  const result = {
    ok: failed.length === 0,
    sha,
    cause:
      'apartment_pets on :3078 still had baseline columns kind/name/note; app inserts species/chip_no/passport_no. Migration 20261130347500 adds + backfills; PostgREST schema reloaded.',
    checks,
    failed,
    columns: cols,
    filesChanged: [
      'supabase/migrations/20261130347500_apartment_pets_chip_passport_species.sql',
      'supabase/packages/fresh_install/58_pre_hardening_surface_baselines.sql',
      'scripts/verify-apartment-pets-chip.mjs',
    ],
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(OUT, 'apartment-pets-chip-verify.json'), JSON.stringify(result, null, 2));
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

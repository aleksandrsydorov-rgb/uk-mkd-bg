/** Property book (книга этажной собственности) — helpers + Excel template. */

import * as XLSX from 'xlsx';
import {
  PROPERTY_BOOK_OBJECTS_SPEC,
  PROPERTY_BOOK_OWNERS_SPEC,
  buildLocalizedImportWorkbook,
  buildLocalizedImportWorkbookWithRows,
  buildLocalizedMultiSheetImportWorkbook,
  columnHeaderCandidates,
  downloadImportTemplateBuffer,
  isInstructionSheetName,
  normalizeImportHeader,
  toImportTemplateLocale,
  type ImportTemplateLocale,
  type ImportTemplateSpec,
} from '@/lib/importTemplates';
import {
  PROPERTY_BOOK_OBJECT_NUMERIC_FIELDS,
  PROPERTY_BOOK_OWNER_NUMERIC_FIELDS,
  normalizePropertyBookNumericFields,
} from '@/lib/propertyBookIdentity';
import { coerceOwnershipTypeField } from '@/lib/propertyBookImportPreview';
import {
  bookListRowHasApproveBlockers,
  bookListRowReadyToApprove,
} from '@/lib/propertyBookApproveIssues';
import {
  compareApartmentNumbers,
  compareSupportFeeSectionCodes,
} from '@/lib/supportFeeRegister';

export const OWNERSHIP_TYPES = ['sole', 'shared'] as const;
export type OwnershipType = (typeof OWNERSHIP_TYPES)[number];

/** Canonical stored purpose values on `properties.purpose` (BG Book source language). */
export const BOOK_PURPOSE_VALUES = ['Жилое', 'Коммерческое'] as const;
export type BookPurposeValue = (typeof BOOK_PURPOSE_VALUES)[number];

export function isBookPurposeValue(raw: string): raw is BookPurposeValue {
  return (BOOK_PURPOSE_VALUES as readonly string[]).includes(raw);
}

export const BOOK_ENTITY_KINDS = ['natural_person', 'legal_entity', 'sole_trader'] as const;
export type BookEntityKind = (typeof BOOK_ENTITY_KINDS)[number];

/**
 * Map template / legacy owner-type cells to canonical DB values.
 * Template codes: 1 = natural person, 0 = legal entity.
 * Empty → ''; unrecognized non-empty → null (invalid).
 * Numeric Excel 0 must not be treated as blank.
 */
export function normalizeBookEntityKindInput(raw: unknown): BookEntityKind | '' | null {
  if (raw == null) return '';
  if (typeof raw === 'number') {
    if (Number.isNaN(raw)) return null;
    if (raw === 0) return 'legal_entity';
    if (raw === 1) return 'natural_person';
    return null;
  }
  if (typeof raw === 'boolean') return raw ? 'natural_person' : 'legal_entity';
  const s = String(raw)
    .trim()
    .toLowerCase()
    .replace(/\u00a0/g, ' ')
    .replace(',', '.');
  if (!s) return '';
  if (s === '0' || s === '0.0') return 'legal_entity';
  if (s === '1' || s === '1.0') return 'natural_person';
  if (
    s === 'natural_person' ||
    s === 'individual' ||
    s === 'физлицо' ||
    s === 'физическое лицо' ||
    s === 'физическо лице'
  ) {
    return 'natural_person';
  }
  if (
    s === 'legal_entity' ||
    s === 'company' ||
    s === 'legal entity' ||
    s === 'юрлицо' ||
    s === 'юридическое лицо' ||
    s === 'юридическо лице'
  ) {
    return 'legal_entity';
  }
  if (
    s === 'sole_trader' ||
    s === 'et' ||
    s === 'ет' ||
    s === 'sole trader' ||
    s === 'единоличный торговец' ||
    s === 'едноличен търговец'
  ) {
    return 'sole_trader';
  }
  return null;
}

/** Coerce a parsed owner row field: keep invalid originals for error display. */
export function coerceBookEntityKindField(raw: unknown): string {
  const normalized = normalizeBookEntityKindInput(raw);
  if (normalized === null) return String(raw ?? '').trim();
  return normalized;
}

export type PropertyBookClarificationIssue = {
  scope?: string;
  code?: string;
  field?: string;
  registry_people_id?: number | null;
  owner_index?: number;
  label?: string;
};

export type PropertyBookListRow = {
  property_id: number;
  apartment_number: string;
  floor: number | null;
  section_code: string | null;
  block_code: string | null;
  purpose: string | null;
  area_sqm: number | null;
  ideal_parts_percent: number | null;
  ownership_type: string | null;
  owner_count: number;
  /** Active Book owners for the apartment row (all of them — not first-only). */
  owners?: Array<{
    id: number;
    email?: string | null;
    display_name?: string | null;
  }> | null;
  /** Primary phone(s) of active owners (joined when several). */
  owner_phone?: string | null;
  /** Additional phone(s) of active owners (joined when several). */
  owner_phone_secondary?: string | null;
  book_complete: boolean;
  needs_clarification?: boolean;
  /** Post-transfer review mark; cleared only via admin_clear_property_book_review_required. */
  book_review_required?: boolean;
  /** First admin approval of Book source card (distinct from field incompleteness). */
  book_card_approved?: boolean;
  book_card_approved_at?: string | null;
  /** Pre-scheme cabinet access; not a formal first-approval event. */
  book_card_legacy_access?: boolean;
  book_card_version?: number | null;
  clarification?: {
    needs_clarification?: boolean;
    book_review_required?: boolean;
    importable?: boolean;
    book_complete?: boolean;
    hard_errors?: string[];
    issues?: PropertyBookClarificationIssue[];
  } | null;
  validation: {
    ok?: boolean;
    importable?: boolean;
    errors?: string[];
    warnings?: string[];
    owner_count?: number;
    share_sum?: number;
    ideal_sum?: number;
  } | null;
};

export type PropertyBookOwnerInput = {
  entity_kind: BookEntityKind | string;
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
  entity_name?: string | null;
  eik_bulstat?: string | null;
  email?: string | null;
  ownership_share_percent?: number | string | null;
  ideal_parts_percent?: number | string | null;
};

export type PropertyBookObjectCsv = {
  apartment_number: string;
  floor?: string;
  section_code?: string;
  block_code?: string;
  purpose: string;
  area_sqm: string;
  ideal_parts_percent: string;
  ownership_type: string;
};

export type PropertyBookOwnerCsv = PropertyBookOwnerInput & {
  apartment_number: string;
};

export const BOOK_OBJECTS_SHEET = 'objects';
export const BOOK_OWNERS_SHEET = 'owners';

export const BOOK_OBJECTS_CSV_HEADERS = [
  'apartment_number',
  'section_code',
  'block_code',
  'floor',
  'purpose',
  'area_sqm',
  'living_area_sqm',
  'ideal_parts_percent',
  'ownership_type',
] as const;

export const BOOK_OWNERS_CSV_HEADERS = [
  'apartment_number',
  'section_code',
  'block_code',
  'ownership_type',
  'entity_kind',
  'ownership_share_percent',
  'ideal_parts_percent',
  'email',
  'phone',
  'phone_secondary',
  'first_name',
  'middle_name',
  'last_name',
  'entity_name',
  'eik_bulstat',
] as const;

/** Contact fields: omit from row when the workbook header is absent (preserve on import). */
const BOOK_OWNERS_SPARSE_HEADERS = new Set(['phone', 'phone_secondary']);

export function canSeePropertyBookAdmin(role?: string | null) {
  return role === 'администрация';
}

function cellToString(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (value instanceof Date) return value.toISOString();
  return String(value).trim();
}

/** normalized header candidate (all locales, key, aliases) → canonical column key. */
function headerKeyMap(spec: ImportTemplateSpec): Map<string, string> {
  const map = new Map<string, string>();
  for (const col of spec.columns) {
    for (const cand of columnHeaderCandidates(col)) {
      if (!map.has(cand)) map.set(cand, col.key);
    }
  }
  return map;
}

function sheetToRecords(
  sheet: XLSX.WorkSheet | undefined,
  requiredHeaders: readonly string[],
  spec?: ImportTemplateSpec,
  sparseHeaders: ReadonlySet<string> = new Set(),
): Record<string, string>[] {
  if (!sheet) return [];
  // raw:true keeps Excel numeric 0 (legal entity) from collapsing to a blank string.
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: true,
  });
  const keyMap = spec ? headerKeyMap(spec) : null;
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
  const headerRow = Array.isArray(aoa[0]) ? aoa[0] : [];
  const presentCanonical = new Set<string>();
  for (const cell of headerRow) {
    const rawKey = String(cell ?? '').trim();
    if (!rawKey) continue;
    const canonical = keyMap?.get(normalizeImportHeader(rawKey)) ?? rawKey;
    presentCanonical.add(canonical);
  }
  return rows.map((row, idx) => {
    const out: Record<string, string> = {};
    for (const key of Object.keys(row)) {
      const rawKey = String(key).trim();
      const canonical = keyMap?.get(normalizeImportHeader(rawKey)) ?? rawKey;
      const next = cellToString(row[key]);
      // First matching column wins; never let a duplicate header blank a filled value.
      // Treat "0" as filled (legal-entity code).
      if (canonical in out && String(out[canonical] ?? '').trim() !== '') continue;
      out[canonical] = next;
    }
    for (const h of requiredHeaders) {
      if (h in out) continue;
      // Sparse contact columns: absent header → omit key (importer preserves DB value).
      if (sparseHeaders.has(h) && !presentCanonical.has(h)) continue;
      out[h] = '';
    }
    out._row = String(idx + 2);
    return out;
  }).filter((row) =>
    requiredHeaders.some((h) => String(row[h] ?? '').trim() !== ''),
  );
}

function coerceOwnersEntityKind(rows: Record<string, string>[]): Record<string, string>[] {
  return rows.map((row) => ({
    ...row,
    entity_kind: coerceBookEntityKindField(row.entity_kind),
  }));
}

function coerceOwnersOwnershipType(rows: Record<string, string>[]): Record<string, string>[] {
  return rows.map((row) => ({
    ...row,
    ownership_type: coerceOwnershipTypeField(row.ownership_type),
  }));
}

/** Person / org fields that mean the row carries owner payload (not identity alone). */
const OWNER_PAYLOAD_KEYS = [
  'entity_kind',
  'first_name',
  // middle_name is fully optional — alone it does not count as owner payload
  'last_name',
  'entity_name',
  'eik_bulstat',
  'email',
  'phone',
  'phone_secondary',
  'ownership_share_percent',
  // ideal_parts_percent is apartment-level (Objects step); legacy owner column is ignored for payload detection
] as const;

function ownerPayloadFilled(row: Record<string, string>): boolean {
  return OWNER_PAYLOAD_KEYS.some((k) => String(row[k] ?? '').trim() !== '');
}

/**
 * Fully blank data row (no apartment, no owner fields, no count).
 * Template-preformatted empty rows must be skipped silently.
 */
export function isPropertyBookOwnerRowBlank(row: Record<string, string>): boolean {
  if (String(row.apartment_number ?? '').trim()) return false;
  if (String(row.section_code ?? '').trim() || String(row.block_code ?? '').trim()) return false;
  if (String(row.ownership_type ?? '').trim()) return false;
  return !ownerPayloadFilled(row);
}

/**
 * Apartment identity present, but no owner person/org fields.
 * Import may create one draft stub (if the apartment has no owners yet).
 */
export function isPropertyBookOwnerIdentityOnly(row: Record<string, string>): boolean {
  if (!String(row.apartment_number ?? '').trim()) return false;
  return !ownerPayloadFilled(row);
}

/**
 * Split parsed owners: drop blank rows; separate partial/full payload from identity-only.
 * Both creatable and identityOnly are sent to import RPC (server skips stub wipe when
 * owners already exist).
 */
export function partitionPropertyBookOwnerRows(rows: Record<string, string>[]): {
  creatable: Record<string, string>[];
  identityOnly: Record<string, string>[];
  blankSkipped: number;
} {
  const creatable: Record<string, string>[] = [];
  const identityOnly: Record<string, string>[] = [];
  let blankSkipped = 0;
  for (const row of rows) {
    if (isPropertyBookOwnerRowBlank(row)) {
      blankSkipped += 1;
      continue;
    }
    if (isPropertyBookOwnerIdentityOnly(row)) {
      identityOnly.push(row);
      continue;
    }
    creatable.push(row);
  }
  return { creatable, identityOnly, blankSkipped };
}

/** Owners payload for RPC: partial/full rows + identity-only stubs (blank rows already dropped). */
export function propertyBookOwnersForImport(partitioned: {
  creatable: Record<string, string>[];
  identityOnly: Record<string, string>[];
}): Record<string, string>[] {
  return [...partitioned.creatable, ...partitioned.identityOnly];
}

export type PropertyBookWorkbookPayload = {
  objects: Record<string, string>[];
  /** Owner rows sent to import RPC (partial + identity-only stubs; never blank). */
  owners: Record<string, string>[];
  /** @deprecated identity-only is now included in `owners`; kept for preview hints. */
  ownersPreviewExtra?: Record<string, string>[];
};

function specSheetNames(spec: ImportTemplateSpec): Set<string> {
  const names = new Set<string>();
  for (const loc of ['ru', 'bg', 'en'] as const) {
    names.add(spec.dataSheetName[loc].trim().toLowerCase());
  }
  for (const legacy of spec.legacySheetNames ?? []) names.add(legacy.trim().toLowerCase());
  return names;
}

export type PropertyBookParseMode = 'full' | 'objects' | 'owners';

/**
 * Parse workbook buffer.
 * - full: combined Objects + Owners (legacy wizard / admin import)
 * - objects: Objects sheet only (Owners sheet ignored if present)
 * - owners: Owners sheet only (Objects sheet ignored if present)
 * Accepts localized sheet names (ru/bg/en), legacy `objects` / `owners`, and
 * localized or snake_case column headers. Single-sheet templates are allowed
 * for objects/owners modes.
 */
export function parsePropertyBookWorkbookBuffer(
  buf: ArrayBuffer,
  mode: PropertyBookParseMode = 'full',
): PropertyBookWorkbookPayload {
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const dataSheets = wb.SheetNames.filter((n) => !isInstructionSheetName(n));

  const objectNames = specSheetNames(PROPERTY_BOOK_OBJECTS_SPEC);
  const ownerNames = specSheetNames(PROPERTY_BOOK_OWNERS_SPEC);

  const objectsName = dataSheets.find((n) => objectNames.has(n.trim().toLowerCase()));
  const ownersName = dataSheets.find((n) => ownerNames.has(n.trim().toLowerCase()));

  if (mode === 'objects') {
    const name = objectsName ?? dataSheets[0];
    if (!name) throw new Error('Excel must contain an Objects sheet');
    const objects = sheetToRecords(
      wb.Sheets[name],
      BOOK_OBJECTS_CSV_HEADERS,
      PROPERTY_BOOK_OBJECTS_SPEC,
    )
      .map((row) => normalizePropertyBookNumericFields(row, PROPERTY_BOOK_OBJECT_NUMERIC_FIELDS))
      // Apartments sub-step ignores ownership_type (filled on owners). Blank keeps DB value.
      .map((row) => ({ ...row, ownership_type: '', _sheet: name }));
    return { objects, owners: [] };
  }

  if (mode === 'owners') {
    const name = ownersName ?? dataSheets.find((n) => n !== objectsName) ?? dataSheets[0];
    if (!name) throw new Error('Excel must contain an Owners sheet');
    const owners = coerceOwnersOwnershipType(
      coerceOwnersEntityKind(
        sheetToRecords(
          wb.Sheets[name],
          BOOK_OWNERS_CSV_HEADERS,
          PROPERTY_BOOK_OWNERS_SPEC,
          BOOK_OWNERS_SPARSE_HEADERS,
        ).map((row) => normalizePropertyBookNumericFields(row, PROPERTY_BOOK_OWNER_NUMERIC_FIELDS)),
      ),
    )
      .filter((row) => !isPropertyBookOwnerRowBlank(row))
      .map((row) => ({ ...row, _sheet: name }));
    // Combined legacy workbook: keep Objects rows as ownership_type source for the owners step.
    const objects =
      objectsName && objectsName !== name
        ? sheetToRecords(
            wb.Sheets[objectsName],
            BOOK_OBJECTS_CSV_HEADERS,
            PROPERTY_BOOK_OBJECTS_SPEC,
          )
            .map((row) =>
              normalizePropertyBookNumericFields(row, PROPERTY_BOOK_OBJECT_NUMERIC_FIELDS),
            )
            .map((row) => ({ ...row, _sheet: objectsName }))
        : [];
    return { objects, owners };
  }

  const resolvedObjects = objectsName ?? dataSheets[0];
  const resolvedOwners =
    ownersName ?? dataSheets.find((n) => n !== resolvedObjects);

  if (!resolvedObjects || !resolvedOwners || resolvedObjects === resolvedOwners) {
    throw new Error('Excel must contain sheets "objects" and "owners"');
  }

  const objects = sheetToRecords(
    wb.Sheets[resolvedObjects],
    BOOK_OBJECTS_CSV_HEADERS,
    PROPERTY_BOOK_OBJECTS_SPEC,
  )
    .map((row) => normalizePropertyBookNumericFields(row, PROPERTY_BOOK_OBJECT_NUMERIC_FIELDS))
    .map((row) => ({ ...row, _sheet: resolvedObjects }));
  const owners = coerceOwnersOwnershipType(
    coerceOwnersEntityKind(
      sheetToRecords(
        wb.Sheets[resolvedOwners],
        BOOK_OWNERS_CSV_HEADERS,
        PROPERTY_BOOK_OWNERS_SPEC,
        BOOK_OWNERS_SPARSE_HEADERS,
      ).map((row) => normalizePropertyBookNumericFields(row, PROPERTY_BOOK_OWNER_NUMERIC_FIELDS)),
    ),
  )
    .filter((row) => !isPropertyBookOwnerRowBlank(row))
    .map((row) => ({ ...row, _sheet: resolvedOwners }));

  return { objects, owners };
}

/** Parse one Excel workbook (combined or step-specific). */
export async function parsePropertyBookWorkbook(
  file: File,
  mode: PropertyBookParseMode = 'full',
): Promise<PropertyBookWorkbookPayload> {
  const buf = await file.arrayBuffer();
  return parsePropertyBookWorkbookBuffer(buf, mode);
}

/** Localized base file name for the combined objects + owners template. */
export const PROPERTY_BOOK_TEMPLATE_FILE_BASE: Record<ImportTemplateLocale, string> = {
  ru: 'шаблон-книга-собственности',
  bg: 'shablon-kniga-sobstvenost',
  en: 'property-book-template',
};

const PROPERTY_BOOK_TEMPLATE_TITLE: Record<ImportTemplateLocale, string> = {
  ru: 'Книга собственности — начальный импорт',
  bg: 'Книга на собствеността — начален импорт',
  en: 'Property Book — opening import',
};

export function propertyBookTemplateFileName(locale: ImportTemplateLocale | string = 'ru'): string {
  return `${PROPERTY_BOOK_TEMPLATE_FILE_BASE[toImportTemplateLocale(locale)]}.xlsx`;
}

export function propertyBookObjectsTemplateFileName(
  locale: ImportTemplateLocale | string = 'ru',
): string {
  const loc = toImportTemplateLocale(locale);
  return `${PROPERTY_BOOK_OBJECTS_SPEC.fileBaseName[loc]}.xlsx`;
}

export function propertyBookOwnersTemplateFileName(
  locale: ImportTemplateLocale | string = 'ru',
): string {
  const loc = toImportTemplateLocale(locale);
  return `${PROPERTY_BOOK_OWNERS_SPEC.fileBaseName[loc]}.xlsx`;
}

/** Single-sheet Objects template for the apartments wizard step. */
export function buildPropertyBookObjectsTemplateBuffer(
  locale: ImportTemplateLocale | string = 'ru',
): ArrayBuffer {
  return buildLocalizedImportWorkbook(PROPERTY_BOOK_OBJECTS_SPEC, toImportTemplateLocale(locale));
}

export type PropertyBookOwnerIdentitySeed = {
  apartment_number: string;
  section_code?: string | null;
  block_code?: string | null;
};

/**
 * Canonical entrance order for template prefill: Latin A/B/C and Cyrillic А/Б/В
 * share the same rank so A→Б→В (not code-point order).
 */
function propertyBookSectionSortKey(section: string): string {
  const s = String(section ?? '').trim();
  const map: Record<string, string> = {
    A: '01',
    a: '01',
    А: '01',
    а: '01',
    B: '02',
    b: '02',
    Б: '02',
    б: '02',
    C: '03',
    c: '03',
    В: '03',
    в: '03',
    D: '04',
    d: '04',
    Г: '04',
    г: '04',
  };
  return map[s] ?? `99:${s.toLocaleLowerCase()}`;
}

/**
 * Sort apartments for the owners template: by entrance (section), then natural
 * apartment number, then block. Preserves exact labels including empty blocks.
 */
export function sortPropertyBookOwnerIdentitySeeds(
  rows: PropertyBookOwnerIdentitySeed[],
): PropertyBookOwnerIdentitySeed[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...rows].sort((a, b) => {
    const secKey = propertyBookSectionSortKey(String(a.section_code ?? '')).localeCompare(
      propertyBookSectionSortKey(String(b.section_code ?? '')),
    );
    if (secKey !== 0) return secKey;
    const apt = collator.compare(
      String(a.apartment_number ?? '').trim(),
      String(b.apartment_number ?? '').trim(),
    );
    if (apt !== 0) return apt;
    return collator.compare(String(a.block_code ?? '').trim(), String(b.block_code ?? '').trim());
  });
}

/** Single-sheet Owners template for the owners wizard step (optionally prefilled). */
export function buildPropertyBookOwnersTemplateBuffer(
  locale: ImportTemplateLocale | string = 'ru',
  identityRows?: PropertyBookOwnerIdentitySeed[],
): ArrayBuffer {
  const loc = toImportTemplateLocale(locale);
  if (!identityRows?.length) {
    return buildLocalizedImportWorkbook(PROPERTY_BOOK_OWNERS_SPEC, loc);
  }
  const sorted = sortPropertyBookOwnerIdentitySeeds(identityRows);
  const rows = sorted.map((r) => ({
    apartment_number: String(r.apartment_number ?? ''),
    section_code: r.section_code != null ? String(r.section_code) : '',
    block_code: r.block_code != null ? String(r.block_code) : '',
  }));
  return buildLocalizedImportWorkbookWithRows(PROPERTY_BOOK_OWNERS_SPEC, loc, rows, {
    extraBlankRows: 40,
  });
}

/** Localized multi-sheet template: Objects + Owners data sheets + one Instructions sheet. */
export function buildPropertyBookTemplateBuffer(
  locale: ImportTemplateLocale | string = 'ru',
): ArrayBuffer {
  const loc = toImportTemplateLocale(locale);
  const notes = Object.fromEntries(
    (['ru', 'bg', 'en'] as const).map((l) => [
      l,
      [
        ...(PROPERTY_BOOK_OBJECTS_SPEC.notes?.[l] ?? []),
        ...(PROPERTY_BOOK_OWNERS_SPEC.notes?.[l] ?? []),
      ],
    ]),
  ) as Record<ImportTemplateLocale, string[]>;
  return buildLocalizedMultiSheetImportWorkbook(
    [
      { spec: PROPERTY_BOOK_OBJECTS_SPEC, locale: loc },
      { spec: PROPERTY_BOOK_OWNERS_SPEC, locale: loc },
    ],
    loc,
    { title: PROPERTY_BOOK_TEMPLATE_TITLE, notes },
  );
}

/** One Excel template: localized Objects + Owners + Instructions. */
export function downloadPropertyBookExcelTemplate(
  localeOrFileName?: ImportTemplateLocale | string,
  fileName?: string,
) {
  const isFileName = typeof localeOrFileName === 'string' && localeOrFileName.endsWith('.xlsx');
  const locale = toImportTemplateLocale(isFileName ? 'ru' : localeOrFileName);
  const name = fileName ?? (isFileName ? (localeOrFileName as string) : propertyBookTemplateFileName(locale));
  downloadImportTemplateBuffer(buildPropertyBookTemplateBuffer(locale), name);
}

export type PropertyBookListFilters = {
  completeness:
    | 'all'
    | 'complete'
    | 'incomplete'
    | 'needs_clarification'
    | 'ready_to_approve'
    | 'approved'
    | 'legacy_access';
  block: string;
  section: string;
  floor: string;
  apartmentQuery: string;
};

/** Match key for import: apartment_number. Other object/owner fields may be empty → clarification. */
export const PROPERTY_BOOK_IMPORT_REQUIRED_FIELDS = ['apartment_number'] as const;
export const PROPERTY_BOOK_IMPORT_CLARIFICATION_OBJECT_FIELDS = [
  'purpose',
  'area_sqm',
  'ideal_parts_percent',
] as const;

export const EMPTY_PROPERTY_BOOK_LIST_FILTERS: PropertyBookListFilters = {
  completeness: 'all',
  block: '',
  section: '',
  floor: '',
  apartmentQuery: '',
};

export function propertyBookListFiltersActive(f: PropertyBookListFilters): boolean {
  return (
    f.completeness !== 'all' ||
    Boolean(f.block.trim()) ||
    Boolean(f.section.trim()) ||
    Boolean(f.floor.trim()) ||
    Boolean(f.apartmentQuery.trim())
  );
}

export function collectPropertyBookFilterOptions(rows: PropertyBookListRow[]): {
  blocks: string[];
  sections: string[];
  floors: string[];
} {
  const blocks = new Set<string>();
  const sections = new Set<string>();
  const floors = new Set<string>();
  for (const row of rows) {
    const block = String(row.block_code ?? '').trim();
    const section = String(row.section_code ?? '').trim();
    if (block) blocks.add(block);
    if (section) sections.add(section);
    if (row.floor != null && Number.isFinite(Number(row.floor))) {
      floors.add(String(row.floor));
    }
  }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return {
    blocks: [...blocks].sort(collator.compare),
    sections: [...sections].sort(collator.compare),
    floors: [...floors].sort(collator.compare),
  };
}

function bookListRowIsFormallyApproved(row: PropertyBookListRow): boolean {
  return row.book_card_approved === true || Boolean(row.book_card_approved_at);
}

export function filterPropertyBookListRows(
  rows: PropertyBookListRow[],
  filters: PropertyBookListFilters,
): PropertyBookListRow[] {
  const block = filters.block.trim();
  const section = filters.section.trim();
  const floor = filters.floor.trim();
  const aptQ = filters.apartmentQuery.trim().toLowerCase();

  const list = rows.filter((row) => {
    if (filters.completeness === 'complete' && !row.book_complete) return false;
    if (filters.completeness === 'incomplete' && row.book_complete) return false;
    if (filters.completeness === 'needs_clarification') {
      const reviewRequired =
        row.book_review_required === true ||
        row.clarification?.book_review_required === true ||
        (row.clarification?.issues ?? []).some(
          (i) => String((i as { code?: string }).code ?? '') === 'post_transfer_review',
        );
      // Post-transfer review counts even if formal approval was still set historically.
      if (!reviewRequired) {
        // Amber status only — not “every unapproved card”.
        if (bookListRowIsFormallyApproved(row)) return false;
        if (row.book_card_legacy_access === true) return false;
        if (!bookListRowHasApproveBlockers(row)) return false;
      }
    }
    if (filters.completeness === 'ready_to_approve') {
      if (row.book_card_legacy_access === true && !bookListRowIsFormallyApproved(row)) {
        return false;
      }
      if (!bookListRowReadyToApprove(row)) return false;
    }
    if (filters.completeness === 'approved' && !bookListRowIsFormallyApproved(row)) {
      return false;
    }
    if (filters.completeness === 'legacy_access') {
      if (row.book_card_legacy_access !== true || bookListRowIsFormallyApproved(row)) {
        return false;
      }
    }
    if (block && String(row.block_code ?? '').trim() !== block) return false;
    if (section && String(row.section_code ?? '').trim() !== section) return false;
    if (floor && String(row.floor ?? '') !== floor) return false;
    if (aptQ) {
      const hay = [
        row.apartment_number,
        row.owner_phone,
        row.owner_phone_secondary,
      ]
        .map((v) => String(v ?? '').toLowerCase())
        .join(' ');
      if (!hay.includes(aptQ)) return false;
    }
    return true;
  });

  // Display order: section A→Б→В → block → natural apartment number (overrides RPC order).
  return list.sort((a, b) => {
    const bySection = compareSupportFeeSectionCodes(
      String(a.section_code ?? ''),
      String(b.section_code ?? ''),
    );
    if (bySection !== 0) return bySection;
    const byBlock = compareSupportFeeSectionCodes(
      String(a.block_code ?? ''),
      String(b.block_code ?? ''),
    );
    if (byBlock !== 0) return byBlock;
    const byApt = compareApartmentNumbers(a.apartment_number, b.apartment_number);
    if (byApt !== 0) return byApt;
    return Number(a.property_id) - Number(b.property_id);
  });
}

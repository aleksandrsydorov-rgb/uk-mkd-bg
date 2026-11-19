/**
 * Presentation helpers for utility module registers (water / electricity / internet).
 * Enrichment is assembled client-side from existing tables — no new RPCs or formulas.
 */

import type { UtilityFinanceRegisterRow, UtilityFinanceStatusFilter } from '@/lib/utilityFinanceRegister';
import { compareApartmentNumbers } from '@/lib/supportFeeRegister';

export type UtilityRegisterSort =
  | 'section_apartment'
  | 'apartment'
  | 'balance_desc'
  | 'balance_asc'
  | 'section';

export type UtilityModuleRegisterFilters = {
  query: string;
  status: UtilityFinanceStatusFilter;
  section: string; // '' = all
  /** Block within section; '' = all. Options come from the property book. */
  block: string;
  /** Electricity month filter: '' = latest overall; 'YYYY-MM' filters reading snapshot only. */
  periodYm: string;
  /** Water reading range start (YYYY-MM-DD, inclusive). Empty = unbounded / no range filter. */
  periodFrom: string;
  /** Water reading range end (YYYY-MM-DD, inclusive). Empty = unbounded / no range filter. */
  periodTo: string;
  connection: string; // '' = all; internet connection status
  sort: UtilityRegisterSort;
};

export const EMPTY_UTILITY_MODULE_FILTERS: UtilityModuleRegisterFilters = {
  query: '',
  status: 'all',
  section: '',
  block: '',
  periodYm: '',
  periodFrom: '',
  periodTo: '',
  connection: '',
  sort: 'section_apartment',
};

const sectionCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Entrance labels on this complex mix Latin A with Cyrillic Б/В.
 * Default localeCompare can put Cyrillic before Latin; pin a readable A→Б→В order
 * without merging Latin/Cyrillic codes into one bucket.
 */
function sectionPrimaryRank(raw: string): number {
  const s = raw.trim();
  if (!s) return Number.POSITIVE_INFINITY;
  const ch = s[0] ?? '';
  const up = ch.toLocaleUpperCase();
  const latin = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const li = latin.indexOf(up);
  if (li >= 0) return li * 2;
  // Cyrillic counterparts sit just after the matching Latin letter when both exist.
  if (up === 'А') return 0 * 2 + 1;
  if (up === 'Б') return 1 * 2 + 1;
  if (up === 'В') return 21 * 2 + 1; // after Latin V
  const cyr = 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЬЮЯ';
  const ci = cyr.indexOf(up);
  if (ci >= 0) return 200 + ci;
  return 1000 + (ch.codePointAt(0) ?? 0);
}

export function compareSectionCodes(a: string, b: string): number {
  const as = String(a ?? '').trim();
  const bs = String(b ?? '').trim();
  // Identical labels (including both empty): avoid Infinity-Infinity → NaN from rank math.
  if (as === bs) return 0;
  const byRank = sectionPrimaryRank(as) - sectionPrimaryRank(bs);
  if (byRank !== 0) return byRank;
  return sectionCollator.compare(as, bs);
}

export function compareSectionThenBlockThenApartment(
  a: UtilityFinanceRegisterRow & { sectionCode?: string; blockCode?: string },
  b: UtilityFinanceRegisterRow & { sectionCode?: string; blockCode?: string },
): number {
  const bySection = compareSectionCodes(String(a.sectionCode ?? ''), String(b.sectionCode ?? ''));
  if (bySection !== 0) return bySection;
  const byBlock = compareSectionCodes(String(a.blockCode ?? ''), String(b.blockCode ?? ''));
  if (byBlock !== 0) return byBlock;
  return compareApartmentNumbers(a.apartmentNumber, b.apartmentNumber);
}

export type WaterReadingSnap = {
  propertyId: number;
  previousValue: number | null;
  currentValue: number | null;
  consumptionM3: number | null;
  readingDate: string | null;
};

export type ElectricityChargeSnap = {
  propertyId: number;
  previousDay: number | null;
  currentDay: number | null;
  consumptionDay: number | null;
  previousNight: number | null;
  currentNight: number | null;
  consumptionNight: number | null;
  readingDate: string | null;
};

export type InternetSubSnap = {
  propertyId: number;
  status: string;
};

export type WaterRegisterRow = UtilityFinanceRegisterRow & {
  sectionCode: string;
  blockCode: string;
  previousM3: number | null;
  currentM3: number | null;
  consumptionM3: number | null;
};

export type ElectricityRegisterRow = UtilityFinanceRegisterRow & {
  sectionCode: string;
  blockCode: string;
  previousDay: number | null;
  currentDay: number | null;
  consumptionDay: number | null;
  previousNight: number | null;
  currentNight: number | null;
  consumptionNight: number | null;
};

export type InternetRegisterRow = UtilityFinanceRegisterRow & {
  sectionCode: string;
  blockCode: string;
  connectionStatus: string;
  tariffLabel: string | null;
};

export function readingInPeriod(readingDate: string | null | undefined, periodYm: string): boolean {
  if (!periodYm) return true;
  if (!readingDate) return false;
  return String(readingDate).slice(0, 7) === periodYm;
}

/** Calendar day YYYY-MM-DD from a date / timestamptz string (complex TZ stores date columns as dates). */
export function calendarReadingDate(readingDate: string | null | undefined): string {
  return String(readingDate ?? '').trim().slice(0, 10);
}

export function isActiveWaterReading(r: {
  reversed_at?: string | null;
  status?: string | null;
}): boolean {
  if (r.reversed_at) return false;
  if (String(r.status ?? '').toLowerCase() === 'reversed') return false;
  return true;
}

/** Ensure end date is never earlier than start (inclusive range). */
export function clampWaterPeriodRange(periodFrom: string, periodTo: string): {
  periodFrom: string;
  periodTo: string;
} {
  const from = calendarReadingDate(periodFrom);
  const to = calendarReadingDate(periodTo);
  if (from && to && to < from) return { periodFrom: from, periodTo: from };
  return { periodFrom: from, periodTo: to };
}

type WaterReadingRow = {
  property_id: number;
  previous_value: number | string | null;
  current_value: number | string | null;
  consumption_m3: number | string | null;
  reading_date: string;
  created_at?: string | null;
  reversed_at?: string | null;
  status?: string | null;
};

function compareWaterReadingNewestFirst(a: WaterReadingRow, b: WaterReadingRow): number {
  const byDate = calendarReadingDate(b.reading_date).localeCompare(calendarReadingDate(a.reading_date));
  if (byDate !== 0) return byDate;
  return String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));
}

/** Latest water reading per property (optionally within YYYY-MM). */
export function pickLatestWaterSnaps(rows: WaterReadingRow[], periodYm = ''): Map<number, WaterReadingSnap> {
  const map = new Map<number, WaterReadingSnap>();
  const sorted = [...rows].sort(compareWaterReadingNewestFirst);
  for (const r of sorted) {
    if (!isActiveWaterReading(r)) continue;
    if (!readingInPeriod(r.reading_date, periodYm)) continue;
    const pid = Number(r.property_id);
    if (!Number.isFinite(pid) || map.has(pid)) continue;
    map.set(pid, {
      propertyId: pid,
      previousValue: numOrNull(r.previous_value),
      currentValue: numOrNull(r.current_value),
      consumptionM3: numOrNull(r.consumption_m3),
      readingDate: r.reading_date ?? null,
    });
  }
  return map;
}

/**
 * Water register snaps for an inclusive calendar date range (complex local dates).
 * — previous = current_value of the latest active reading strictly before `periodFrom`
 * — current = current_value of the latest active reading inside [from, to]
 * — consumption = sum of stored consumption_m3 for active readings inside the range
 *   (existing per-reading mechanism; covers replacements / corrections already posted)
 * Missing pieces stay null (UI shows «—»); no invented zeros or interpolation.
 * When both bounds are empty, falls back to latest overall.
 */
export function pickWaterSnapsForDateRange(
  rows: WaterReadingRow[],
  periodFrom = '',
  periodTo = '',
): Map<number, WaterReadingSnap> {
  const { periodFrom: from, periodTo: to } = clampWaterPeriodRange(periodFrom, periodTo);
  if (!from && !to) return pickLatestWaterSnaps(rows, '');

  const byProperty = new Map<number, WaterReadingRow[]>();
  for (const r of rows) {
    if (!isActiveWaterReading(r)) continue;
    const pid = Number(r.property_id);
    if (!Number.isFinite(pid)) continue;
    const list = byProperty.get(pid);
    if (list) list.push(r);
    else byProperty.set(pid, [r]);
  }

  const map = new Map<number, WaterReadingSnap>();
  for (const [pid, list] of byProperty) {
    const sorted = [...list].sort(compareWaterReadingNewestFirst);
    const inRange: WaterReadingRow[] = [];
    const before: WaterReadingRow[] = [];
    for (const r of sorted) {
      const d = calendarReadingDate(r.reading_date);
      if (!d) continue;
      if (from && d < from) {
        before.push(r);
        continue;
      }
      if (to && d > to) continue;
      inRange.push(r);
    }

    const endReading = inRange[0] ?? null;
    const baseline = from ? (before[0] ?? null) : null;

    let consumptionM3: number | null = null;
    if (inRange.length > 0) {
      let sum = 0;
      let complete = true;
      for (const r of inRange) {
        const c = numOrNull(r.consumption_m3);
        if (c == null) {
          complete = false;
          break;
        }
        sum += c;
      }
      consumptionM3 = complete ? sum : null;
    }

    map.set(pid, {
      propertyId: pid,
      previousValue: baseline ? numOrNull(baseline.current_value) : null,
      currentValue: endReading ? numOrNull(endReading.current_value) : null,
      consumptionM3,
      readingDate: endReading?.reading_date ?? null,
    });
  }
  return map;
}

type ElectricityChargeRow = {
  property_id: number;
  previous_day: number | string | null;
  current_day: number | string | null;
  consumption_day: number | string | null;
  previous_night: number | string | null;
  current_night: number | string | null;
  consumption_night: number | string | null;
  reading_date: string;
};

function electricitySnapFromRow(pid: number, r: ElectricityChargeRow): ElectricityChargeSnap {
  return {
    propertyId: pid,
    previousDay: numOrNull(r.previous_day),
    currentDay: numOrNull(r.current_day),
    consumptionDay: numOrNull(r.consumption_day),
    previousNight: numOrNull(r.previous_night),
    currentNight: numOrNull(r.current_night),
    consumptionNight: numOrNull(r.consumption_night),
    readingDate: r.reading_date ?? null,
  };
}

/** Latest electricity charge snap per property (optionally within YYYY-MM). */
export function pickLatestElectricitySnaps(
  rows: ElectricityChargeRow[],
  periodYm = '',
): Map<number, ElectricityChargeSnap> {
  const map = new Map<number, ElectricityChargeSnap>();
  const sorted = [...rows].sort((a, b) => String(b.reading_date).localeCompare(String(a.reading_date)));
  for (const r of sorted) {
    if (!readingInPeriod(r.reading_date, periodYm)) continue;
    const pid = Number(r.property_id);
    if (!Number.isFinite(pid) || map.has(pid)) continue;
    map.set(pid, electricitySnapFromRow(pid, r));
  }
  return map;
}

function compareElectricityChargeNewestFirst(a: ElectricityChargeRow, b: ElectricityChargeRow): number {
  const byDate = calendarReadingDate(b.reading_date).localeCompare(calendarReadingDate(a.reading_date));
  if (byDate !== 0) return byDate;
  return 0;
}

/**
 * Electricity register snaps for an inclusive calendar date range.
 * Source = electricity_charges (posted day/night pair per confirmation), not raw meter_readings.
 * — previous day/night = current on latest charge strictly before `periodFrom`
 * — current day/night = current on latest charge inside [from, to]
 * — consumption = sum of consumption_day / consumption_night for charges in range
 * When both bounds are empty → latest overall.
 * Limitation: after meter replacement, charge rows are not always 1:1 with physical meters;
 * summed consumption may span multiple devices in the range.
 */
export function pickElectricitySnapsForDateRange(
  rows: ElectricityChargeRow[],
  periodFrom = '',
  periodTo = '',
): Map<number, ElectricityChargeSnap> {
  const { periodFrom: from, periodTo: to } = clampWaterPeriodRange(periodFrom, periodTo);
  if (!from && !to) return pickLatestElectricitySnaps(rows, '');

  const byProperty = new Map<number, ElectricityChargeRow[]>();
  for (const r of rows) {
    const pid = Number(r.property_id);
    if (!Number.isFinite(pid)) continue;
    const list = byProperty.get(pid);
    if (list) list.push(r);
    else byProperty.set(pid, [r]);
  }

  const map = new Map<number, ElectricityChargeSnap>();
  for (const [pid, list] of byProperty) {
    const sorted = [...list].sort(compareElectricityChargeNewestFirst);
    const inRange: ElectricityChargeRow[] = [];
    const before: ElectricityChargeRow[] = [];
    for (const r of sorted) {
      const d = calendarReadingDate(r.reading_date);
      if (!d) continue;
      if (from && d < from) {
        before.push(r);
        continue;
      }
      if (to && d > to) continue;
      inRange.push(r);
    }

    const endCharge = inRange[0] ?? null;
    const baseline = from ? (before[0] ?? null) : null;

    let consumptionDay: number | null = null;
    let consumptionNight: number | null = null;
    if (inRange.length > 0) {
      let sumDay = 0;
      let sumNight = 0;
      let completeDay = true;
      let completeNight = true;
      for (const r of inRange) {
        const cd = numOrNull(r.consumption_day);
        const cn = numOrNull(r.consumption_night);
        if (cd == null) completeDay = false;
        else sumDay += cd;
        if (cn == null) completeNight = false;
        else sumNight += cn;
      }
      consumptionDay = completeDay ? sumDay : null;
      consumptionNight = completeNight ? sumNight : null;
    }

    if (!endCharge && !baseline && consumptionDay == null && consumptionNight == null) continue;

    map.set(pid, {
      propertyId: pid,
      previousDay: baseline ? numOrNull(baseline.current_day) : null,
      previousNight: baseline ? numOrNull(baseline.current_night) : null,
      currentDay: endCharge ? numOrNull(endCharge.current_day) : null,
      currentNight: endCharge ? numOrNull(endCharge.current_night) : null,
      consumptionDay,
      consumptionNight,
      readingDate: endCharge?.reading_date ?? null,
    });
  }
  return map;
}

export function indexInternetSubs(
  rows: Array<{ property_id: number; status: string }>,
): Map<number, InternetSubSnap> {
  const map = new Map<number, InternetSubSnap>();
  for (const r of rows) {
    const pid = Number(r.property_id);
    if (!Number.isFinite(pid)) continue;
    map.set(pid, { propertyId: pid, status: String(r.status ?? '') });
  }
  return map;
}

export function buildWaterRegisterRows(
  base: UtilityFinanceRegisterRow[],
  properties: Array<{
    id: number;
    section_code?: string | null;
    block_code?: string | null;
  }>,
  snaps: Map<number, WaterReadingSnap>,
): WaterRegisterRow[] {
  const byId = new Map(properties.map((p) => [p.id, p]));
  return base.map((row) => {
    const p = byId.get(row.propertyId);
    const snap = snaps.get(row.propertyId);
    return {
      ...row,
      sectionCode: String(p?.section_code ?? '').trim(),
      blockCode: String(p?.block_code ?? '').trim(),
      previousM3: snap?.previousValue ?? null,
      currentM3: snap?.currentValue ?? null,
      consumptionM3: snap?.consumptionM3 ?? null,
    };
  });
}

export function buildElectricityRegisterRows(
  base: UtilityFinanceRegisterRow[],
  properties: Array<{
    id: number;
    section_code?: string | null;
    block_code?: string | null;
  }>,
  snaps: Map<number, ElectricityChargeSnap>,
): ElectricityRegisterRow[] {
  const byId = new Map(properties.map((p) => [p.id, p]));
  return base.map((row) => {
    const p = byId.get(row.propertyId);
    const snap = snaps.get(row.propertyId);
    return {
      ...row,
      sectionCode: String(p?.section_code ?? '').trim(),
      blockCode: String(p?.block_code ?? '').trim(),
      previousDay: snap?.previousDay ?? null,
      currentDay: snap?.currentDay ?? null,
      consumptionDay: snap?.consumptionDay ?? null,
      previousNight: snap?.previousNight ?? null,
      currentNight: snap?.currentNight ?? null,
      consumptionNight: snap?.consumptionNight ?? null,
    };
  });
}

export function buildInternetRegisterRows(
  base: UtilityFinanceRegisterRow[],
  properties: Array<{
    id: number;
    section_code?: string | null;
    block_code?: string | null;
  }>,
  subs: Map<number, InternetSubSnap>,
  tariffLabel: string | null,
): InternetRegisterRow[] {
  const byId = new Map(properties.map((p) => [p.id, p]));
  return base.map((row) => {
    const p = byId.get(row.propertyId);
    const sub = subs.get(row.propertyId);
    const connectionStatus = sub?.status || 'none';
    // Complex tariff is shown only when a subscription exists — never imply a plan for «none».
    const hasSubscription = Boolean(sub) && connectionStatus !== 'none';
    return {
      ...row,
      sectionCode: String(p?.section_code ?? '').trim(),
      blockCode: String(p?.block_code ?? '').trim(),
      connectionStatus,
      tariffLabel: hasSubscription ? tariffLabel : null,
    };
  });
}

export function listSectionsFromProperties(
  properties: Array<{ section_code?: string | null }>,
): string[] {
  const set = new Set<string>();
  for (const p of properties) {
    const s = String(p.section_code ?? '').trim();
    if (s) set.add(s);
  }
  return [...set].sort(compareSectionCodes);
}

export function filterUtilityModuleRows<
  T extends UtilityFinanceRegisterRow & { sectionCode?: string; blockCode?: string },
>(rows: T[], filters: UtilityModuleRegisterFilters): T[] {
  const q = String(filters.query ?? '').trim().toLowerCase();
  return rows.filter((row) => {
    if (q) {
      const apt = String(row.apartmentNumber ?? '').toLowerCase();
      const owner = String(row.ownerName ?? '').toLowerCase();
      const section = String(row.sectionCode ?? '').toLowerCase();
      if (!apt.includes(q) && !owner.includes(q) && !section.includes(q)) return false;
    }
    if (filters.status === 'debt' && row.status !== 'debt') return false;
    if (filters.status === 'credit' && row.status !== 'credit') return false;
    if (filters.status === 'settled' && row.status !== 'settled') return false;
    if (filters.section && String(row.sectionCode ?? '') !== filters.section) return false;
    if (filters.block && String(row.blockCode ?? '') !== filters.block) return false;
    return true;
  });
}

export function sortUtilityModuleRows<
  T extends UtilityFinanceRegisterRow & { sectionCode?: string; blockCode?: string },
>(rows: T[], sort: UtilityRegisterSort): T[] {
  const copy = [...rows];
  if (sort === 'balance_desc') {
    return copy.sort((a, b) => b.balanceEur - a.balanceEur);
  }
  if (sort === 'balance_asc') {
    return copy.sort((a, b) => a.balanceEur - b.balanceEur);
  }
  if (sort === 'section_apartment') {
    return copy.sort(compareSectionThenBlockThenApartment);
  }
  if (sort === 'section') {
    return copy.sort((a, b) => {
      const s = compareSectionCodes(String(a.sectionCode ?? ''), String(b.sectionCode ?? ''));
      if (s !== 0) return s;
      return compareApartmentNumbers(a.apartmentNumber, b.apartmentNumber);
    });
  }
  return copy.sort((a, b) => compareApartmentNumbers(a.apartmentNumber, b.apartmentNumber));
}

export function utilityModuleFiltersActive(f: UtilityModuleRegisterFilters): boolean {
  return (
    f.status !== 'all' ||
    Boolean(String(f.query ?? '').trim()) ||
    Boolean(f.section) ||
    Boolean(f.block) ||
    Boolean(f.periodYm) ||
    Boolean(f.periodFrom) ||
    Boolean(f.periodTo) ||
    Boolean(f.connection) ||
    f.sort !== 'section_apartment'
  );
}

export function parseUtilityRegisterSort(raw: string | null | undefined): UtilityRegisterSort {
  if (
    raw === 'balance_desc' ||
    raw === 'balance_asc' ||
    raw === 'section' ||
    raw === 'apartment' ||
    raw === 'section_apartment'
  ) {
    return raw;
  }
  return 'section_apartment';}

export function formatSectionBlock(sectionCode: string, blockCode: string): string {
  const s = sectionCode.trim();
  const b = blockCode.trim();
  if (s && b) return `${s} / ${b}`;
  if (s) return s;
  if (b) return b;
  return '—';
}

function numOrNull(v: number | string | null | undefined): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

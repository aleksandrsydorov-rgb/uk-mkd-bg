/**
 * Presentation helpers for the electricity readings register.
 * One physical meter = one row (day+night stay paired). Property book is source of truth.
 */

import { compareApartmentNumbers } from '@/lib/supportFeeRegister';
import {
  calendarReadingDate,
  clampWaterPeriodRange,
  compareSectionCodes,
} from '@/lib/utilityModuleRegister';
import { apartmentQueryMatches } from '@/lib/waterMetersRegister';
import {
  pairElectricityReadings,
  type ElectricityMeter,
  type ElectricityPair,
  type MeterReadingRow,
} from '@/lib/electricity';

export type ElectricityReadingRegisterFilters = {
  query: string;
  section: string;
  block: string;
  periodFrom: string;
  periodTo: string;
};

export const EMPTY_ELECTRICITY_READING_FILTERS: ElectricityReadingRegisterFilters = {
  query: '',
  section: '',
  block: '',
  periodFrom: '',
  periodTo: '',
};

export type ElectricityReadingRegisterRow = {
  meterId: string | null;
  propertyId: number;
  apartmentNumber: string;
  sectionCode: string;
  blockCode: string;
  ownerName: string | null;
  meterNumber: string;
  previousDay: number | null;
  previousNight: number | null;
  currentDay: number | null;
  currentNight: number | null;
  readingDate: string | null;
  submittedBy: string | null;
  pairKey: string | null;
  dayReadingId: number | null;
  nightReadingId: number | null;
};

export function electricityReadingFiltersActive(f: ElectricityReadingRegisterFilters): boolean {
  return (
    Boolean(String(f.query ?? '').trim()) ||
    Boolean(f.section) ||
    Boolean(f.block) ||
    Boolean(f.periodFrom) ||
    Boolean(f.periodTo)
  );
}

function readingInDateRange(
  readingDate: string | null | undefined,
  periodFrom: string,
  periodTo: string,
): boolean {
  const d = calendarReadingDate(readingDate);
  if (!d) return false;
  const { periodFrom: from, periodTo: to } = clampWaterPeriodRange(periodFrom, periodTo);
  if (from && d < from) return false;
  if (to && d > to) return false;
  return true;
}

function sortReadingRows(a: ElectricityReadingRegisterRow, b: ElectricityReadingRegisterRow): number {
  const bySection = compareSectionCodes(a.sectionCode, b.sectionCode);
  if (bySection !== 0) return bySection;
  const byBlock = compareSectionCodes(a.blockCode, b.blockCode);
  if (byBlock !== 0) return byBlock;
  const byApt = compareApartmentNumbers(a.apartmentNumber, b.apartmentNumber);
  if (byApt !== 0) return byApt;
  return String(a.meterNumber).localeCompare(String(b.meterNumber), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function emptyAptRow(prop: {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
}): ElectricityReadingRegisterRow {
  return {
    meterId: null,
    propertyId: Number(prop.id),
    apartmentNumber: prop.apartment_number != null ? String(prop.apartment_number) : '',
    sectionCode: String(prop.section_code ?? '').trim(),
    blockCode: String(prop.block_code ?? '').trim(),
    ownerName: prop.owner_name?.trim() ? String(prop.owner_name).trim() : null,
    meterNumber: '',
    previousDay: null,
    previousNight: null,
    currentDay: null,
    currentNight: null,
    readingDate: null,
    submittedBy: null,
    pairKey: null,
    dayReadingId: null,
    nightReadingId: null,
  };
}

/** pairElectricityReadings returns newest-first; keep that order when picking latest in range. */
function latestPairInRange(pairsNewestFirst: ElectricityPair[], periodFrom: string, periodTo: string) {
  return (
    pairsNewestFirst.find((p) => readingInDateRange(p.reading_date, periodFrom, periodTo)) ?? null
  );
}

/**
 * One row per current meter with latest day/night pair inside the date range,
 * or a single empty apartment row when no current meter.
 * Previous values come from the paired sequence of that meter only.
 */
export function buildElectricityReadingRegisterRows(
  meters: Array<Pick<ElectricityMeter, 'id' | 'property_id' | 'meter_number' | 'retired_at'>>,
  readings: MeterReadingRow[],
  properties: Array<{
    id: number;
    apartment_number: string | number | null;
    section_code?: string | null;
    block_code?: string | null;
    owner_name?: string | null;
  }>,
  periodFrom = '',
  periodTo = '',
): ElectricityReadingRegisterRow[] {
  const metersByProp = new Map<number, typeof meters>();
  for (const m of meters) {
    if (m.retired_at) continue;
    const pid = Number(m.property_id);
    if (!Number.isFinite(pid)) continue;
    const list = metersByProp.get(pid);
    if (list) list.push(m);
    else metersByProp.set(pid, [m]);
  }

  const allPairs = pairElectricityReadings(readings, meters as ElectricityMeter[]);

  const rows: ElectricityReadingRegisterRow[] = [];
  for (const prop of properties) {
    const pid = Number(prop.id);
    if (!Number.isFinite(pid)) continue;
    const propMeters = metersByProp.get(pid) ?? [];
    if (propMeters.length === 0) {
      rows.push(emptyAptRow(prop));
      continue;
    }
    for (const m of propMeters) {
      const meterPairs = allPairs.filter((p) => p.electricity_meter_id === m.id);
      const latest = latestPairInRange(meterPairs, periodFrom, periodTo);
      rows.push({
        meterId: String(m.id),
        propertyId: pid,
        apartmentNumber: prop.apartment_number != null ? String(prop.apartment_number) : '',
        sectionCode: String(prop.section_code ?? '').trim(),
        blockCode: String(prop.block_code ?? '').trim(),
        ownerName: prop.owner_name?.trim() ? String(prop.owner_name).trim() : null,
        meterNumber: m.meter_number != null ? String(m.meter_number) : '',
        previousDay: latest?.prevDay ?? null,
        previousNight: latest?.prevNight ?? null,
        currentDay: latest?.day ?? null,
        currentNight: latest?.night ?? null,
        readingDate: latest?.reading_date ? calendarReadingDate(latest.reading_date) : null,
        submittedBy: latest?.submitted_by?.trim() || null,
        pairKey: latest?.key ?? null,
        dayReadingId: latest?.day_reading_id ?? null,
        nightReadingId: latest?.night_reading_id ?? null,
      });
    }
  }
  return rows.sort(sortReadingRows);
}

export function filterElectricityReadingRegisterRows(
  rows: ElectricityReadingRegisterRow[],
  filters: ElectricityReadingRegisterFilters,
  opts?: { hideOwnerSearch?: boolean },
): ElectricityReadingRegisterRow[] {
  const q = String(filters.query ?? '').trim().toLowerCase();
  const hideOwner = opts?.hideOwnerSearch === true;
  return rows.filter((row) => {
    if (filters.section && row.sectionCode !== filters.section) return false;
    if (filters.block && row.blockCode !== filters.block) return false;
    if (!q) return true;
    const meter = row.meterNumber.toLowerCase();
    if (apartmentQueryMatches(row.apartmentNumber, q) || meter.includes(q)) return true;
    if (hideOwner) return false;
    const owner = String(row.ownerName ?? '').toLowerCase();
    return owner.includes(q);
  });
}

export function countElectricityReadingRegisterStats(rows: ElectricityReadingRegisterRow[]): {
  apartments: number;
  meters: number;
  rows: number;
} {
  const aptIds = new Set<number>();
  let meters = 0;
  for (const row of rows) {
    aptIds.add(row.propertyId);
    if (row.meterId) meters += 1;
  }
  return { apartments: aptIds.size, meters, rows: rows.length };
}

/** True when several active meters exist and no concrete meter_id is selected. */
export function electricitySubmitMeterAmbiguous(
  activeMetersForProperty: Array<{ id: string }>,
  selectedMeterId: string | null | undefined,
): boolean {
  if (activeMetersForProperty.length <= 1) return false;
  const selected = (selectedMeterId ?? '').trim();
  if (!selected) return true;
  return !activeMetersForProperty.some((m) => m.id === selected);
}

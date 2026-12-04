/**
 * Presentation helpers for the electricity meters register.
 * Same join rules as water: property book is source of truth; one physical meter = one row.
 * Day/night registers live on the same meter row — never split into two devices.
 */

import {
  apartmentQueryMatches,
  compareApartmentNumbers,
  countWaterMeterRegisterStats,
  formatSectionBlock,
  listBlocksFromProperties,
  listSectionsFromProperties,
  type WaterMeterRegisterFilters,
  type WaterMeterRegisterRow,
} from '@/lib/waterMetersRegister';
import { compareSectionCodes } from '@/lib/utilityModuleRegister';

export type ElectricityBillingSubject = 'natural' | 'legal';

export type ElectricityMeterRegisterRow = WaterMeterRegisterRow & {
  billingSubject: ElectricityBillingSubject | null;
  billingSubjectConfirmed: boolean;
};

export type ElectricityMeterRegisterFilters = WaterMeterRegisterFilters;

export const EMPTY_ELECTRICITY_METER_FILTERS: ElectricityMeterRegisterFilters = {
  query: '',
  section: '',
  block: '',
};

export function electricityMeterFiltersActive(f: ElectricityMeterRegisterFilters): boolean {
  return Boolean(String(f.query ?? '').trim()) || Boolean(f.section) || Boolean(f.block);
}

function sortElectricityMeterRows(
  a: ElectricityMeterRegisterRow,
  b: ElectricityMeterRegisterRow,
): number {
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

export function normalizeElectricityBillingSubject(
  raw: string | null | undefined,
): ElectricityBillingSubject | null {
  if (raw === 'legal' || raw === 'natural') return raw;
  return null;
}

export function buildElectricityMeterRegisterRows(
  meters: Array<{
    id: string;
    property_id: number;
    meter_number: string | null;
    installed_at: string | null;
    retired_at?: string | null;
    billing_subject?: string | null;
    billing_subject_confirmed_at?: string | null;
  }>,
  properties: Array<{
    id: number;
    apartment_number: string | number | null;
    section_code?: string | null;
    block_code?: string | null;
  }>,
): ElectricityMeterRegisterRow[] {
  const metersByProp = new Map<number, typeof meters>();
  for (const m of meters) {
    if (m.retired_at) continue;
    const pid = Number(m.property_id);
    if (!Number.isFinite(pid)) continue;
    const list = metersByProp.get(pid);
    if (list) list.push(m);
    else metersByProp.set(pid, [m]);
  }

  const rows: ElectricityMeterRegisterRow[] = [];
  for (const prop of properties) {
    const pid = Number(prop.id);
    if (!Number.isFinite(pid)) continue;
    const apartmentNumber = prop.apartment_number != null ? String(prop.apartment_number) : '';
    const sectionCode = String(prop.section_code ?? '').trim();
    const blockCode = String(prop.block_code ?? '').trim();
    const propMeters = metersByProp.get(pid) ?? [];
    if (propMeters.length === 0) {
      rows.push({
        meterId: null,
        propertyId: pid,
        apartmentNumber,
        sectionCode,
        blockCode,
        meterNumber: '',
        installedAt: null,
        billingSubject: null,
        billingSubjectConfirmed: false,
      });
      continue;
    }
    for (const m of propMeters) {
      rows.push({
        meterId: String(m.id),
        propertyId: pid,
        apartmentNumber,
        sectionCode,
        blockCode,
        meterNumber: m.meter_number != null ? String(m.meter_number) : '',
        installedAt: m.installed_at ? String(m.installed_at) : null,
        billingSubject: normalizeElectricityBillingSubject(m.billing_subject) ?? 'natural',
        billingSubjectConfirmed: Boolean(m.billing_subject_confirmed_at),
      });
    }
  }
  return rows.sort(sortElectricityMeterRows);
}

export function filterElectricityMeterRegisterRows(
  rows: ElectricityMeterRegisterRow[],
  filters: ElectricityMeterRegisterFilters,
): ElectricityMeterRegisterRow[] {
  const q = String(filters.query ?? '').trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.section && row.sectionCode !== filters.section) return false;
    if (filters.block && row.blockCode !== filters.block) return false;
    if (!q) return true;
    const meter = row.meterNumber.toLowerCase();
    return apartmentQueryMatches(row.apartmentNumber, q) || meter.includes(q);
  });
}

export function countElectricityMeterRegisterStats(rows: ElectricityMeterRegisterRow[]) {
  return countWaterMeterRegisterStats(rows);
}

export {
  apartmentQueryMatches,
  compareApartmentNumbers,
  formatSectionBlock,
  listBlocksFromProperties,
  listSectionsFromProperties,
};

/**
 * Presentation helpers for the electricity meters register.
 * Same join rules as water: property book is source of truth; one physical meter = one row.
 * Day/night registers live on the same meter row — never split into two devices.
 */

import {
  apartmentQueryMatches,
  buildWaterMeterRegisterRows,
  compareApartmentNumbers,
  countWaterMeterRegisterStats,
  filterWaterMeterRegisterRows,
  formatSectionBlock,
  listBlocksFromProperties,
  listSectionsFromProperties,
  type WaterMeterRegisterFilters,
  type WaterMeterRegisterRow,
} from '@/lib/waterMetersRegister';

export type ElectricityMeterRegisterRow = WaterMeterRegisterRow;
export type ElectricityMeterRegisterFilters = WaterMeterRegisterFilters;

export const EMPTY_ELECTRICITY_METER_FILTERS: ElectricityMeterRegisterFilters = {
  query: '',
  section: '',
  block: '',
};

export function electricityMeterFiltersActive(f: ElectricityMeterRegisterFilters): boolean {
  return Boolean(String(f.query ?? '').trim()) || Boolean(f.section) || Boolean(f.block);
}

export function buildElectricityMeterRegisterRows(
  meters: Array<{
    id: string;
    property_id: number;
    meter_number: string | null;
    installed_at: string | null;
    retired_at?: string | null;
  }>,
  properties: Array<{
    id: number;
    apartment_number: string | number | null;
    section_code?: string | null;
    block_code?: string | null;
  }>,
): ElectricityMeterRegisterRow[] {
  return buildWaterMeterRegisterRows(meters, properties);
}

export function filterElectricityMeterRegisterRows(
  rows: ElectricityMeterRegisterRow[],
  filters: ElectricityMeterRegisterFilters,
): ElectricityMeterRegisterRow[] {
  return filterWaterMeterRegisterRows(rows, filters);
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

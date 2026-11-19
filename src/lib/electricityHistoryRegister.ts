/**
 * Electricity history apartment register — same contract as water:
 * property book is source of truth; meters/readings left-join; empty apts stay listed.
 */

export {
  EMPTY_WATER_HISTORY_FILTERS as EMPTY_ELECTRICITY_HISTORY_FILTERS,
  buildWaterHistoryRegisterRows as buildElectricityHistoryRegisterRows,
  filterWaterHistoryRegisterRows as filterElectricityHistoryRegisterRows,
  waterHistoryFiltersActive as electricityHistoryFiltersActive,
  clampWaterPeriodRange,
  formatSectionBlock,
  listSectionsFromProperties,
  listBlocksFromProperties,
  type WaterHistoryRegisterFilters as ElectricityHistoryRegisterFilters,
  type WaterHistoryRegisterRow as ElectricityHistoryRegisterRow,
} from '@/lib/waterHistoryRegister';

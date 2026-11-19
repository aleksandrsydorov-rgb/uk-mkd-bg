/**
 * Internet history apartment register — same contract as water/electricity history.
 */

export {
  EMPTY_WATER_HISTORY_FILTERS as EMPTY_INTERNET_HISTORY_FILTERS,
  buildWaterHistoryRegisterRows as buildInternetHistoryRegisterRows,
  filterWaterHistoryRegisterRows as filterInternetHistoryRegisterRows,
  waterHistoryFiltersActive as internetHistoryFiltersActive,
  clampWaterPeriodRange,
  formatSectionBlock,
  listSectionsFromProperties,
  listBlocksFromProperties,
  type WaterHistoryRegisterFilters as InternetHistoryRegisterFilters,
  type WaterHistoryRegisterRow as InternetHistoryRegisterRow,
} from '@/lib/waterHistoryRegister';

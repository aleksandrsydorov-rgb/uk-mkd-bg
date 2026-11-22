'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import {
  EMPTY_ELECTRICITY_HISTORY_FILTERS,
  buildElectricityHistoryRegisterRows,
  clampWaterPeriodRange,
  electricityHistoryFiltersActive,
  filterElectricityHistoryRegisterRows,
  formatSectionBlock,
  listBlocksFromProperties,
  listSectionsFromProperties,
  type ElectricityHistoryRegisterFilters,
  type ElectricityHistoryRegisterRow,
} from '@/lib/electricityHistoryRegister';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminTableShell,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { AdminUtilityRegisterFiltersBar } from '@/components/admin/AdminUtilityRegisterFiltersBar';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

export function AdminElectricityHistoryRegister({
  supabase,
  properties,
  canOperate,
  refreshSignal = 0,
  focusPropertyId,
  onOpenHistory,
  listScrollRef,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  refreshSignal?: number;
  focusPropertyId?: number | '';
  onOpenHistory: (row: ElectricityHistoryRegisterRow, rowEl: HTMLElement | null) => void;
  listScrollRef?: React.MutableRefObject<HTMLDivElement | null>;
}) {
  const { t } = useI18n();
  const [filters, setFilters] = useState<ElectricityHistoryRegisterFilters>(() => {
    if (typeof window === 'undefined') return EMPTY_ELECTRICITY_HISTORY_FILTERS;
    return readHistoryFiltersFromSearch(window.location.search);
  });
  const userEditRef = useRef(false);
  const [rows, setRows] = useState<ElectricityHistoryRegisterRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canOperate) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    const [metersRes, readingsRes] = await Promise.all([
      supabase.from('electricity_meters').select('property_id, meter_number').limit(8000),
      supabase
        .from('meter_readings')
        .select('property_id, reading_date, meter_type')
        .in('meter_type', ['electricity_day', 'electricity_night'])
        .order('reading_date', { ascending: false })
        .limit(12000),
    ]);
    setLoading(false);
    if (metersRes.error && !isMissingRelation(metersRes.error, 'electricity_meters')) {
      setError(toUserFacingMessage(metersRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setRows([]);
      return;
    }
    if (readingsRes.error && !isMissingRelation(readingsRes.error, 'meter_readings')) {
      setError(
        toUserFacingMessage(readingsRes.error, t, { context: 'load', fallback: t('common.errLoad') }),
      );
    }
    const readingRows = ((readingsRes.data ?? []) as Array<{
      property_id: number;
      reading_date: string;
      meter_type?: string | null;
    }>).map((r) => ({ property_id: r.property_id, reading_date: r.reading_date }));
    setRows(
      buildElectricityHistoryRegisterRows(
        (metersRes.data ?? []) as Parameters<typeof buildElectricityHistoryRegisterRows>[0],
        readingRows,
        properties,
        filters.periodFrom,
        filters.periodTo,
      ),
    );
  }, [canOperate, filters.periodFrom, filters.periodTo, properties, supabase, t]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      if (userEditRef.current) return;
      const next = readHistoryFiltersFromSearch(window.location.search);
      setFilters((prev) => (historyFiltersEqual(prev, next) ? prev : next));
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  useEffect(() => {
    if (!userEditRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const q = filters.query.trim();
    if (q) params.set('ehQ', q);
    else params.delete('ehQ');
    if (filters.section) params.set('ehSection', filters.section);
    else params.delete('ehSection');
    if (filters.block) params.set('ehBlock', filters.block);
    else params.delete('ehBlock');
    if (filters.periodFrom) params.set('ehFrom', filters.periodFrom);
    else params.delete('ehFrom');
    if (filters.periodTo) params.set('ehTo', filters.periodTo);
    else params.delete('ehTo');
    const qs = params.toString();
    const current = window.location.search.replace(/^\?/, '');
    if (qs === current) {
      userEditRef.current = false;
      return;
    }
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(window.history.state, '', url);
    userEditRef.current = false;
  }, [filters.query, filters.section, filters.block, filters.periodFrom, filters.periodTo]);

  const sections = useMemo(() => listSectionsFromProperties(properties), [properties]);
  const blocks = useMemo(
    () => listBlocksFromProperties(properties, filters.section),
    [properties, filters.section],
  );
  const visible = useMemo(() => filterElectricityHistoryRegisterRows(rows, filters), [rows, filters]);
  const filtersActive = electricityHistoryFiltersActive(filters);
  const countLabel = t('admin.waterRegCountApts', { a: String(visible.length) });

  function patchFilters(patch: Partial<ElectricityHistoryRegisterFilters>) {
    userEditRef.current = true;
    setFilters((f) => {
      let next = { ...f, ...patch };
      if (patch.section !== undefined && patch.section !== f.section) next = { ...next, block: '' };
      if (patch.periodFrom !== undefined || patch.periodTo !== undefined) {
        const clamped = clampWaterPeriodRange(
          patch.periodFrom !== undefined ? patch.periodFrom : next.periodFrom,
          patch.periodTo !== undefined ? patch.periodTo : next.periodTo,
        );
        next = { ...next, periodFrom: clamped.periodFrom, periodTo: clamped.periodTo };
      }
      return next;
    });
  }

  return (
    <div
      ref={(node) => {
        if (listScrollRef) listScrollRef.current = node;
      }}
      className="space-y-4"
    >
      <AdminUtilityRegisterFiltersBar
        countLabel={countLabel}
        search={{
          value: filters.query,
          onChange: (query) => patchFilters({ query }),
          placeholder: t('admin.waterHistorySearchPh'),
        }}
        section={{
          value: filters.section,
          onChange: (section) => patchFilters({ section }),
          options: sections.map((s) => ({ value: s, label: s })),
        }}
        block={{
          value: filters.block,
          onChange: (block) => patchFilters({ block }),
          options: blocks.map((b) => ({ value: b, label: b })),
        }}
        periodFrom={{
          value: filters.periodFrom,
          onChange: (periodFrom) => patchFilters({ periodFrom }),
        }}
        periodTo={{
          value: filters.periodTo,
          onChange: (periodTo) => patchFilters({ periodTo }),
          min: filters.periodFrom || undefined,
        }}
        reset={{
          disabled: !filtersActive,
          onClick: () => {
            userEditRef.current = true;
            setFilters(EMPTY_ELECTRICITY_HISTORY_FILTERS);
          },
        }}
        hint={{
          summary: t('admin.elHistoryRangeHintShort'),
          detail: t('admin.elHistoryRangeHint'),
        }}
      />

      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : visible.length === 0 ? (
        <AdminEmptyState
          title={filtersActive ? t('admin.utilFinEmptyFilter') : t('admin.waterHistoryEmpty')}
        />
      ) : (
        <>
          <AdminTableShell className="hidden md:block">
            <table className="w-full min-w-[48rem] text-sm">
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColSection')}</th>
                  <th className={adminTableCellClass}>{t('form.colOwner')}</th>
                  <th className={adminTableCellClass}>{t('admin.waterHistoryColLast')}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const selected =
                    focusPropertyId !== '' &&
                    focusPropertyId != null &&
                    Number(focusPropertyId) === row.propertyId;
                  return (
                    <tr
                      key={row.propertyId}
                      data-property-id={row.propertyId}
                      tabIndex={0}
                      className={`${adminTableRowClass} cursor-pointer focus-visible:bg-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
                        selected ? 'bg-accent-bg/60' : ''
                      }`}
                      onClick={(e) => onOpenHistory(row, e.currentTarget)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenHistory(row, e.currentTarget);
                        }
                      }}
                    >
                      <td className={adminTableCellClass}>
                        {formatPropertyIdentity(
                          {
                            apartment_number: row.apartmentNumber || null,
                            section_code: row.sectionCode || null,
                            block_code: row.blockCode || null,
                          },
                          t,
                        )}
                      </td>
                      <td className={adminTableCellClass}>
                        {formatSectionBlock(row.sectionCode, row.blockCode)}
                      </td>
                      <td className={adminTableCellClass}>
                        <span className="whitespace-pre-line break-words">
                          {row.ownerName?.trim() ? row.ownerName : '—'}
                        </span>
                      </td>
                      <td className={`${adminTableCellClass} tabular-nums`}>
                        {row.lastEventDate
                          ? formatOwnerDate(row.lastEventDate)
                          : t('admin.waterHistoryNoEntries')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </AdminTableShell>

          <ul className="space-y-2 md:hidden">
            {visible.map((row) => {
              const selected =
                focusPropertyId !== '' &&
                focusPropertyId != null &&
                Number(focusPropertyId) === row.propertyId;
              return (
                <li key={row.propertyId}>
                  <button
                    type="button"
                    data-property-id={row.propertyId}
                    className={`w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-left hover:bg-hover/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                      selected ? 'border-accent/40 bg-accent-bg/40' : ''
                    }`}
                    onClick={(e) => onOpenHistory(row, e.currentTarget)}
                  >
                    <p className="text-sm font-medium text-foreground">
                      {formatPropertyIdentity(
                        {
                          apartment_number: row.apartmentNumber || null,
                          section_code: row.sectionCode || null,
                          block_code: row.blockCode || null,
                        },
                        t,
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {formatSectionBlock(row.sectionCode, row.blockCode)}
                      {row.ownerName?.trim() ? ` · ${row.ownerName}` : ''}
                    </p>
                    <p className="mt-1 text-sm tabular-nums text-foreground">
                      {row.lastEventDate
                        ? formatOwnerDate(row.lastEventDate)
                        : t('admin.waterHistoryNoEntries')}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

export function readElectricityHistoryFiltersFromSearch(search: string): ElectricityHistoryRegisterFilters {
  return readHistoryFiltersFromSearch(search);
}

function readHistoryFiltersFromSearch(search: string): ElectricityHistoryRegisterFilters {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const clamped = clampWaterPeriodRange(
    (params.get('ehFrom') ?? '').trim(),
    (params.get('ehTo') ?? '').trim(),
  );
  return {
    query: (params.get('ehQ') ?? '').trim(),
    section: (params.get('ehSection') ?? '').trim(),
    block: (params.get('ehBlock') ?? '').trim(),
    periodFrom: clamped.periodFrom,
    periodTo: clamped.periodTo,
  };
}

function historyFiltersEqual(
  a: ElectricityHistoryRegisterFilters,
  b: ElectricityHistoryRegisterFilters,
): boolean {
  return (
    a.query === b.query &&
    a.section === b.section &&
    a.block === b.block &&
    a.periodFrom === b.periodFrom &&
    a.periodTo === b.periodTo
  );
}

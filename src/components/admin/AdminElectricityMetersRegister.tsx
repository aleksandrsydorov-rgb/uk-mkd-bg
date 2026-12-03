'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { displayElectricityMeterNumber } from '@/lib/electricity';
import {
  EMPTY_ELECTRICITY_METER_FILTERS,
  buildElectricityMeterRegisterRows,
  countElectricityMeterRegisterStats,
  electricityMeterFiltersActive,
  filterElectricityMeterRegisterRows,
  formatSectionBlock,
  listBlocksFromProperties,
  listSectionsFromProperties,
  type ElectricityMeterRegisterFilters,
  type ElectricityMeterRegisterRow,
} from '@/lib/electricityMetersRegister';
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

export function AdminElectricityMetersRegister({
  supabase,
  properties,
  canOperate,
  focusMeterId,
  refreshSignal = 0,
  onOpenMeter,
  listScrollRef,
  hideOwnerSearch = false,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  focusMeterId?: string | null;
  refreshSignal?: number;
  onOpenMeter: (row: ElectricityMeterRegisterRow, rowEl: HTMLElement | null) => void;
  listScrollRef?: React.MutableRefObject<HTMLDivElement | null>;
  /** Reserved for engineer field workplace — meters search already omits owner. */
  hideOwnerSearch?: boolean;
}) {
  void hideOwnerSearch;
  const { t } = useI18n();
  const [filters, setFilters] = useState<ElectricityMeterRegisterFilters>(() => {
    if (typeof window === 'undefined') return EMPTY_ELECTRICITY_METER_FILTERS;
    return readMeterFiltersFromSearch(window.location.search);
  });
  const userEditRef = useRef(false);
  const [rows, setRows] = useState<ElectricityMeterRegisterRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canOperate) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: qErr } = await supabase
      .from('electricity_meters')
      .select('id, property_id, meter_number, installed_at, retired_at')
      .is('retired_at', null)
      .order('installed_at', { ascending: false })
      .limit(5000);
    setLoading(false);
    if (qErr && !isMissingRelation(qErr, 'electricity_meters')) {
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setRows([]);
      return;
    }
    setRows(
      buildElectricityMeterRegisterRows(
        (data ?? []) as Parameters<typeof buildElectricityMeterRegisterRows>[0],
        properties,
      ),
    );
  }, [canOperate, properties, supabase, t]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      if (userEditRef.current) return;
      const next = readMeterFiltersFromSearch(window.location.search);
      setFilters((prev) => (meterFiltersEqual(prev, next) ? prev : next));
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  useEffect(() => {
    if (!userEditRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const q = filters.query.trim();
    if (q) params.set('emQ', q);
    else params.delete('emQ');
    if (filters.section) params.set('emSection', filters.section);
    else params.delete('emSection');
    if (filters.block) params.set('emBlock', filters.block);
    else params.delete('emBlock');
    const qs = params.toString();
    const current = window.location.search.replace(/^\?/, '');
    if (qs === current) {
      userEditRef.current = false;
      return;
    }
    const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(window.history.state, '', url);
    userEditRef.current = false;
  }, [filters.query, filters.section, filters.block]);

  const sections = useMemo(() => listSectionsFromProperties(properties), [properties]);
  const blocks = useMemo(
    () => listBlocksFromProperties(properties, filters.section),
    [properties, filters.section],
  );
  const visible = useMemo(() => filterElectricityMeterRegisterRows(rows, filters), [rows, filters]);
  const stats = useMemo(() => countElectricityMeterRegisterStats(visible), [visible]);
  const filtersActive = electricityMeterFiltersActive(filters);
  const countLabel =
    stats.meters !== stats.apartments
      ? t('admin.waterRegCountAptsMeters', {
          a: String(stats.apartments),
          m: String(stats.meters),
        })
      : t('admin.waterRegCountApts', { a: String(stats.apartments) });

  function patchFilters(patch: Partial<ElectricityMeterRegisterFilters>) {
    userEditRef.current = true;
    setFilters((f) => {
      const next = { ...f, ...patch };
      if (patch.section !== undefined && patch.section !== f.section) {
        next.block = '';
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
          placeholder: t('admin.waterMetersSearchPh'),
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
        reset={{
          disabled: !filtersActive,
          onClick: () => {
            userEditRef.current = true;
            setFilters(EMPTY_ELECTRICITY_METER_FILTERS);
          },
        }}
      />

      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : visible.length === 0 ? (
        <AdminEmptyState
          title={filtersActive ? t('admin.utilFinEmptyFilter') : t('admin.waterMetersEmpty')}
        />
      ) : (
        <>
          <AdminTableShell className="hidden md:block overflow-x-visible">
            <table className="w-full table-fixed text-sm">
              <colgroup>
                <col className="w-[28%]" />
                <col className="w-[18%]" />
                <col className="w-[32%]" />
                <col className="w-[22%]" />
              </colgroup>
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColSection')}</th>
                  <th className={adminTableCellClass}>{t('account.elMeterNumber')}</th>
                  <th className={adminTableCellClass}>{t('account.elInstalledAt')}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const rowKey = row.meterId ?? `apt-${row.propertyId}`;
                  const selected = Boolean(focusMeterId) && focusMeterId === row.meterId;
                  const meterLabel = row.meterNumber.trim()
                    ? displayElectricityMeterNumber(row.meterNumber) || row.meterNumber
                    : '—';
                  return (
                    <tr
                      key={rowKey}
                      data-meter-id={row.meterId ?? ''}
                      data-property-id={row.propertyId}
                      tabIndex={0}
                      className={`${adminTableRowClass} cursor-pointer focus-visible:bg-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
                        selected ? 'bg-accent-bg/60' : ''
                      }`}
                      onClick={(e) => onOpenMeter(row, e.currentTarget)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenMeter(row, e.currentTarget);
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
                        <button
                          type="button"
                          className="font-medium text-accent underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenMeter(row, e.currentTarget);
                          }}
                        >
                          {meterLabel}
                        </button>
                      </td>
                      <td className={`${adminTableCellClass} tabular-nums`}>
                        {row.installedAt ? formatOwnerDate(row.installedAt) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </AdminTableShell>

          <ul className="space-y-2 md:hidden">
            {visible.map((row) => {
              const rowKey = row.meterId ?? `apt-${row.propertyId}`;
              const selected = Boolean(focusMeterId) && focusMeterId === row.meterId;
              const meterLabel = row.meterNumber.trim()
                ? displayElectricityMeterNumber(row.meterNumber) || row.meterNumber
                : '—';
              return (
                <li key={rowKey}>
                  <button
                    type="button"
                    data-meter-id={row.meterId ?? ''}
                    data-property-id={row.propertyId}
                    className={`w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-left hover:bg-hover/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                      selected ? 'border-accent/40 bg-accent-bg/40' : ''
                    }`}
                    onClick={(e) => onOpenMeter(row, e.currentTarget)}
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
                    </p>
                    <p className="mt-1 text-sm font-medium text-accent">{meterLabel}</p>
                    <p className="mt-0.5 text-xs tabular-nums text-secondary">
                      {t('account.elInstalledAt')}:{' '}
                      {row.installedAt ? formatOwnerDate(row.installedAt) : '—'}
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

function readMeterFiltersFromSearch(search: string): ElectricityMeterRegisterFilters {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    query: (params.get('emQ') ?? '').trim(),
    section: (params.get('emSection') ?? '').trim(),
    block: (params.get('emBlock') ?? '').trim(),
  };
}

function meterFiltersEqual(
  a: ElectricityMeterRegisterFilters,
  b: ElectricityMeterRegisterFilters,
): boolean {
  return a.query === b.query && a.section === b.section && a.block === b.block;
}

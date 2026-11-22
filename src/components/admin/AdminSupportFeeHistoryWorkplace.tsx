'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { listBlocksFromProperties } from '@/lib/waterMetersRegister';
import {
  EMPTY_SUPPORT_FEE_REGISTER_FILTERS,
  buildSupportFeeHistoryRegisterRows,
  formatSupportFeeSectionBlock,
  listSupportFeeSectionsFromProperties,
  readSupportFeeFiltersFromSearch,
  sortSupportFeeModuleRows,
  supportFeeHistoryKindLabelKey,
  supportFeeRegisterFiltersActive,
  writeSupportFeeFiltersToParams,
  type SupportFeeHistoryRegisterRow,
  type SupportFeeRegisterFilters,
} from '@/lib/supportFeeRegister';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminTableShell,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import {
  AdminUtilityRegisterFiltersBar,
  utilityRegisterFilterLabelClass,
  utilityRegisterFilterSelectWideClass,
} from '@/components/admin/AdminUtilityRegisterFiltersBar';
import {
  HistoryJournalFilterBar,
  HistoryJournalKindFilter,
  type WaterFinanceKindFilter,
} from '@/components/admin/HistoryJournalFilterBar';
import { AdminSupportFeeApartmentFinanceHistory } from '@/components/admin/AdminSupportFeeApartmentFinanceHistory';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import { PropertyIdentityLink } from '@/components/admin/PropertyIdentityLink';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

/**
 * Такса поддержки → История: apartment register + WorkplaceCardShell finance history.
 */
export function AdminSupportFeeHistoryWorkplace({
  supabase,
  properties,
  canOperate,
  onFillUk,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  onFillUk?: () => void;
}) {
  const { t, locale } = useI18n();
  const pathname = usePathname() || '/admin';
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const savedScrollTop = useRef(0);
  const userFilterEditRef = useRef(false);

  const [filters, setFilters] = useState<SupportFeeRegisterFilters>(() => {
    if (typeof window === 'undefined') return EMPTY_SUPPORT_FEE_REGISTER_FILTERS;
    return readSupportFeeFiltersFromSearch(window.location.search, 'sf');
  });
  const [shellPropertyId, setShellPropertyId] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if ((params.get('tab') ?? '') !== 'history') return null;
    const pidRaw = Number(params.get('property') ?? '');
    return Number.isFinite(pidRaw) && pidRaw > 0 ? pidRaw : null;
  });
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [kindFilter, setKindFilter] = useState<WaterFinanceKindFilter>('all');
  const [rows, setRows] = useState<SupportFeeHistoryRegisterRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = useMemo(
    () => properties.find((p) => p.id === shellPropertyId) ?? null,
    [properties, shellPropertyId],
  );

  const sectionOptions = useMemo(
    () => listSupportFeeSectionsFromProperties(properties),
    [properties],
  );
  const blockOptions = useMemo(
    () => listBlocksFromProperties(properties, filters.section),
    [filters.section, properties],
  );

  const syncPropertyUrl = useCallback(
    (pid: number | null) => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      params.set('section', 'такса');
      params.set('tab', 'history');
      if (pid) params.set('property', String(pid));
      else params.delete('property');
      writeSupportFeeFiltersToParams(params, filters, 'sf');
      const qs = params.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      window.history.pushState(window.history.state, '', url);
    },
    [filters, pathname],
  );

  const openShell = useCallback(
    (row: SupportFeeHistoryRegisterRow, rowEl: HTMLElement | null) => {
      savedScrollTop.current = listScrollRef.current?.scrollTop ?? window.scrollY;
      setShellPropertyId(row.propertyId);
      syncPropertyUrl(row.propertyId);
      rowEl?.blur();
    },
    [syncPropertyUrl],
  );

  const closeShell = useCallback(() => {
    setShellPropertyId(null);
    syncPropertyUrl(null);
    requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = savedScrollTop.current;
    });
  }, [syncPropertyUrl]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => {
      const params = new URLSearchParams(window.location.search);
      if ((params.get('tab') ?? '') !== 'history') {
        setShellPropertyId(null);
        return;
      }
      const pidRaw = Number(params.get('property') ?? '');
      setShellPropertyId(Number.isFinite(pidRaw) && pidRaw > 0 ? pidRaw : null);
      if (!userFilterEditRef.current) {
        setFilters(readSupportFeeFiltersFromSearch(window.location.search, 'sf'));
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!userFilterEditRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    params.set('section', 'такса');
    params.set('tab', 'history');
    writeSupportFeeFiltersToParams(params, filters, 'sf');
    const qs = params.toString();
    const current = window.location.search.replace(/^\?/, '');
    if (qs !== current) {
      window.history.replaceState(window.history.state, '', `${pathname}?${qs}`);
    }
    userFilterEditRef.current = false;
  }, [filters, pathname]);

  const load = useCallback(async () => {
    if (!canOperate) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: qErr } = await supabase
      .from('support_fee_ledger')
      .select('property_id, kind, amount, created_at, note, reversal_reason')
      .order('created_at', { ascending: false })
      .limit(4000);
    setLoading(false);
    if (qErr) {
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setRows([]);
      return;
    }
    setRows(
      buildSupportFeeHistoryRegisterRows(
        properties,
        (data ?? []) as Array<{
          property_id: number;
          kind: string;
          amount: number;
          created_at: string;
          note?: string | null;
          reversal_reason?: string | null;
        }>,
      ),
    );
  }, [canOperate, properties, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const q = filters.apartmentQuery.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (q) {
        const apt = String(row.apartmentNumber ?? '').toLowerCase();
        const owner = String(row.ownerName ?? '').toLowerCase();
        if (!apt.includes(q) && !owner.includes(q)) return false;
      }
      if (filters.section && row.sectionCode !== filters.section) return false;
      if (filters.block && row.blockCode !== filters.block) return false;
      return true;
    });
    return sortSupportFeeModuleRows(
      filtered.map((r) => ({ ...r, balanceEur: 0 })),
      filters.sort,
    );
  }, [filters, rows]);

  const filtersActive = supportFeeRegisterFiltersActive({
    ...filters,
    // History register ignores year/balance for reset detection of unused fields.
    year: null,
    balance: 'all',
    status: 'all',
    pricing: 'all',
  });

  const shellTitle = selected
    ? formatPropertyIdentity(
        {
          apartment_number: selected.apartment_number,
          section_code: selected.section_code,
          block_code: selected.block_code,
        },
        t,
      )
    : t('admin.fee');

  return (
    <div ref={listScrollRef} className="space-y-3">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      <AdminUtilityRegisterFiltersBar
        countLabel={t('admin.sfRegisterCount', { n: String(visible.length) })}
        search={{
          value: filters.apartmentQuery,
          onChange: (apartmentQuery) => {
            userFilterEditRef.current = true;
            setFilters((f) => ({ ...f, apartmentQuery }));
          },
          placeholder: t('admin.utilRegSearchAptPh'),
        }}
        section={{
          value: filters.section,
          onChange: (section) => {
            userFilterEditRef.current = true;
            setFilters((f) => ({
              ...f,
              section,
              block:
                section && f.block && !listBlocksFromProperties(properties, section).includes(f.block)
                  ? ''
                  : f.block,
            }));
          },
          options: sectionOptions.map((s) => ({ value: s, label: s })),
        }}
        block={{
          value: filters.block,
          onChange: (block) => {
            userFilterEditRef.current = true;
            setFilters((f) => ({ ...f, block }));
          },
          options: blockOptions.map((b) => ({ value: b, label: b })),
        }}
        extras={
          <label className={utilityRegisterFilterLabelClass}>
            {t('admin.utilRegFilterSort')}
            <select
              value={filters.sort}
              onChange={(e) => {
                userFilterEditRef.current = true;
                setFilters((f) => ({
                  ...f,
                  sort: e.target.value as SupportFeeRegisterFilters['sort'],
                }));
              }}
              className={utilityRegisterFilterSelectWideClass}
            >
              <option value="section_apartment">{t('admin.utilRegSortSectionApt')}</option>
              <option value="apartment">{t('admin.utilRegSortApt')}</option>
              <option value="section">{t('admin.utilRegSortSection')}</option>
            </select>
          </label>
        }
        reset={{
          disabled: !filtersActive,
          onClick: () => {
            userFilterEditRef.current = true;
            setFilters(EMPTY_SUPPORT_FEE_REGISTER_FILTERS);
          },
        }}
      />

      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : visible.length === 0 ? (
        <AdminEmptyState title={t('admin.sfRegisterEmptyFilter')} />
      ) : (
        <AdminTableShell>
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className={adminTableHeadRowClass}>
                <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                <th className={adminTableCellClass}>{t('admin.utilRegColSection')}</th>
                <th className={adminTableCellClass}>{t('form.colOwner')}</th>
                <th className={adminTableCellClass}>{t('admin.feeLastOperation')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const prop = properties.find((p) => p.id === row.propertyId);
                return (
                  <tr
                    key={row.propertyId}
                    tabIndex={0}
                    role="button"
                    aria-label={t('admin.utilFinOpenCard')}
                    className={`${adminTableRowClass} cursor-pointer hover:bg-hover/70 focus-visible:bg-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40`}
                    onClick={(e) => openShell(row, e.currentTarget)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      openShell(row, e.currentTarget);
                    }}
                  >
                    <td className={adminTableCellClass}>
                      {prop ? (
                        <PropertyIdentityLink property={prop} module="support" />
                      ) : (
                        `№ ${row.apartmentNumber}`
                      )}
                    </td>
                    <td className={adminTableCellClass}>
                      {formatSupportFeeSectionBlock(row.sectionCode, row.blockCode)}
                    </td>
                    <td className={`${adminTableCellClass} whitespace-pre-line break-words`}>{row.ownerName ?? '—'}</td>
                    <td className={adminTableCellClass}>
                      {row.lastOperationAt ? (
                        <span>
                          <span className="tabular-nums whitespace-nowrap">
                            {formatOwnerDate(row.lastOperationAt, locale)}
                          </span>
                          {' · '}
                          {row.lastOperationKind
                            ? t(supportFeeHistoryKindLabelKey(row.lastOperationKind))
                            : '—'}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </AdminTableShell>
      )}

      <WorkplaceCardShell
        open={shellPropertyId != null}
        title={shellTitle}
        onClose={closeShell}
        closeLabel={t('common.close')}
      >
        <div className="space-y-3">
          <HistoryJournalFilterBar
            periodFrom={periodFrom}
            periodTo={periodTo}
            onPeriodFromChange={setPeriodFrom}
            onPeriodToChange={setPeriodTo}
            onClear={() => {
              setPeriodFrom('');
              setPeriodTo('');
              setKindFilter('all');
            }}
            clearActive={Boolean(periodFrom || periodTo || kindFilter !== 'all')}
            extra={<HistoryJournalKindFilter value={kindFilter} onChange={setKindFilter} />}
            hint={<p>{t('admin.feeHistoryFinanceLead')}</p>}
          />
          {shellPropertyId ? (
            <AdminSupportFeeApartmentFinanceHistory
              supabase={supabase}
              propertyId={shellPropertyId}
              apartmentNumber={selected?.apartment_number}
              onFillUk={onFillUk}
              periodFrom={periodFrom}
              periodTo={periodTo}
              kindFilter={kindFilter}
            />
          ) : null}
        </div>
      </WorkplaceCardShell>
    </div>
  );
}

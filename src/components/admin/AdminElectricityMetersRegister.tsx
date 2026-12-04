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
  type ElectricityBillingSubject,
  type ElectricityMeterRegisterFilters,
  type ElectricityMeterRegisterRow,
} from '@/lib/electricityMetersRegister';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminTableShell,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { AdminUtilityRegisterFiltersBar } from '@/components/admin/AdminUtilityRegisterFiltersBar';
import { Check } from 'lucide-react';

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
  const [draftSubject, setDraftSubject] = useState<Record<string, ElectricityBillingSubject>>({});
  const [draftReason, setDraftReason] = useState<Record<string, string>>({});
  const [busyMeterId, setBusyMeterId] = useState<string | null>(null);
  const [rowNotice, setRowNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canOperate) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: qErr } = await supabase
      .from('electricity_meters')
      .select(
        'id, property_id, meter_number, installed_at, retired_at, billing_subject, billing_subject_confirmed_at',
      )
      .is('retired_at', null)
      .order('installed_at', { ascending: false })
      .limit(5000);
    setLoading(false);
    if (qErr && !isMissingRelation(qErr, 'electricity_meters')) {
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setRows([]);
      return;
    }
    const next = buildElectricityMeterRegisterRows(
      (data ?? []) as Parameters<typeof buildElectricityMeterRegisterRows>[0],
      properties,
    );
    setRows(next);
    setDraftSubject((prev) => {
      const out: Record<string, ElectricityBillingSubject> = {};
      for (const row of next) {
        if (!row.meterId || !row.billingSubject) continue;
        out[row.meterId] = prev[row.meterId] ?? row.billingSubject;
      }
      return out;
    });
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

  async function confirmTariff(row: ElectricityMeterRegisterRow) {
    if (!row.meterId || !row.billingSubject) return;
    const next = draftSubject[row.meterId] ?? row.billingSubject;
    const needsReason = row.billingSubjectConfirmed && next !== row.billingSubject;
    const reason = (draftReason[row.meterId] ?? '').trim();
    if (needsReason && !reason) {
      setError(t('admin.elBillingSubjectReasonRequired'));
      return;
    }
    setBusyMeterId(row.meterId);
    setError(null);
    setRowNotice(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc(
        'admin_set_electricity_meter_billing_subject',
        {
          p_meter_id: row.meterId,
          p_subject: next,
          p_reason: reason || null,
        },
      );
      if (rpcErr) throw rpcErr;
      const payload = data as {
        billing_subject?: string;
        billing_subject_confirmed_at?: string | null;
        unchanged?: boolean;
      } | null;
      const subject =
        payload?.billing_subject === 'legal' || payload?.billing_subject === 'natural'
          ? payload.billing_subject
          : next;
      setRows((prev) =>
        prev.map((r) =>
          r.meterId === row.meterId
            ? {
                ...r,
                billingSubject: subject,
                billingSubjectConfirmed: true,
              }
            : r,
        ),
      );
      setDraftSubject((prev) => ({ ...prev, [row.meterId!]: subject }));
      setDraftReason((prev) => ({ ...prev, [row.meterId!]: '' }));
      setRowNotice(
        payload?.unchanged
          ? t('admin.elBillingSubjectUnchanged')
          : t('admin.elBillingSubjectSaved'),
      );
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setBusyMeterId(null);
    }
  }

  function renderTariffCell(row: ElectricityMeterRegisterRow) {
    if (!row.meterId || !row.billingSubject) {
      return <span className="text-muted">—</span>;
    }
    const draft = draftSubject[row.meterId] ?? row.billingSubject;
    const needsReason = row.billingSubjectConfirmed && draft !== row.billingSubject;
    const dirty = draft !== row.billingSubject || !row.billingSubjectConfirmed;
    const busy = busyMeterId === row.meterId;
    const confirmTitle = !row.billingSubjectConfirmed
      ? `${t('admin.elBillingSubjectConfirm')} · ${t('admin.elBillingSubjectNeedsConfirm')}`
      : t('admin.elBillingSubjectConfirm');
    return (
      <div
        className="flex min-w-0 flex-nowrap items-center gap-1.5"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <select
          className={`${adminFieldClass} h-8 min-w-0 flex-1 basis-[7.5rem] py-0.5 text-xs ${
            !row.billingSubjectConfirmed ? 'border-amber-400/80' : ''
          }`}
          value={draft}
          disabled={!canOperate || busy}
          aria-label={t('admin.elBillingSubjectLabel')}
          title={
            !row.billingSubjectConfirmed
              ? t('admin.elBillingSubjectNeedsConfirm')
              : t('admin.elBillingSubjectLabel')
          }
          onChange={(e) => {
            const value = e.target.value === 'legal' ? 'legal' : 'natural';
            setDraftSubject((prev) => ({ ...prev, [row.meterId!]: value }));
          }}
        >
          <option value="natural">{t('admin.elBillingSubjectNaturalShort')}</option>
          <option value="legal">{t('admin.elBillingSubjectLegalShort')}</option>
        </select>
        {needsReason ? (
          <input
            className={`${adminFieldClass} h-8 min-w-[6.5rem] flex-1 py-0.5 text-xs`}
            value={draftReason[row.meterId] ?? ''}
            disabled={!canOperate || busy}
            placeholder={t('admin.elBillingSubjectReasonPh')}
            title={t('admin.elBillingSubjectReason')}
            onChange={(e) =>
              setDraftReason((prev) => ({ ...prev, [row.meterId!]: e.target.value }))
            }
          />
        ) : null}
        <button
          type="button"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white hover:bg-accent-hover disabled:opacity-40"
          disabled={!canOperate || busy || !dirty}
          title={confirmTitle}
          aria-label={confirmTitle}
          onClick={() => void confirmTariff(row)}
        >
          <Check className="h-4 w-4" strokeWidth={2.25} aria-hidden />
        </button>
      </div>
    );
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
      {rowNotice ? <AdminInlineAlert tone="success">{rowNotice}</AdminInlineAlert> : null}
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
                <col className="w-[24%]" />
                <col className="w-[12%]" />
                <col className="w-[16%]" />
                <col className="w-[30%]" />
                <col className="w-[18%]" />
              </colgroup>
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                  <th className={adminTableCellClass}>{t('admin.utilRegColSection')}</th>
                  <th className={adminTableCellClass}>{t('account.elMeterNumber')}</th>
                  <th className={adminTableCellClass}>{t('admin.elBillingSubjectCol')}</th>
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
                      <td className={adminTableCellClass}>{renderTariffCell(row)}</td>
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
                  <div
                    data-meter-id={row.meterId ?? ''}
                    data-property-id={row.propertyId}
                    className={`w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-left ${
                      selected ? 'border-accent/40 bg-accent-bg/40' : ''
                    }`}
                  >
                    <button
                      type="button"
                      className="w-full text-left hover:bg-hover/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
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
                    <div className="mt-2 border-t border-border pt-2">{renderTariffCell(row)}</div>
                  </div>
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

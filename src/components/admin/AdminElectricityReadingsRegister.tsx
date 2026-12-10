'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { formatKwh } from '@/lib/utilities';
import { displayElectricityMeterNumber, type MeterReadingRow } from '@/lib/electricity';
import {
  clampWaterPeriodRange,
  formatSectionBlock,
  listSectionsFromProperties,
} from '@/lib/utilityModuleRegister';
import { listBlocksFromProperties } from '@/lib/waterMetersRegister';
import {
  EMPTY_ELECTRICITY_READING_FILTERS,
  buildElectricityReadingRegisterRows,
  countElectricityReadingRegisterStats,
  electricityReadingFiltersActive,
  filterElectricityReadingRegisterRows,
  type ElectricityReadingRegisterFilters,
  type ElectricityReadingRegisterRow,
} from '@/lib/electricityReadingsRegister';
import { presentMeterReadingSourceLabel } from '@/lib/meterReadingHistory';
import {
  AdminEmptyState,
  AdminInlineAlert,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { AdminUtilityRegisterFiltersBar } from '@/components/admin/AdminUtilityRegisterFiltersBar';
import { SubmitReadingIconButton } from '@/components/admin/SubmitReadingIconButton';

function whoEnteredLabel(
  submittedBy: string | null | undefined,
  t: (key: string) => string,
  staffNameByEmail: Record<string, string>,
): string {
  const email = submittedBy?.trim() || null;
  if (!email) return '—';
  return presentMeterReadingSourceLabel(
    { source: 'staff', submittedBy: email },
    t,
    staffNameByEmail,
  );
}

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

function fmtKwh(v: number | null, locale: string): string {
  if (v == null) return '—';
  return formatKwh(v, locale);
}

export function AdminElectricityReadingsRegister({
  supabase,
  properties,
  canOperate,
  canSubmit,
  refreshSignal = 0,
  focusMeterId,
  onOpenReading,
  onOpenSubmit,
  onSubmitReading,
  listScrollRef,
  hideOwnerSearch = false,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  canSubmit: boolean;
  refreshSignal?: number;
  focusMeterId?: string | null;
  onOpenReading: (row: ElectricityReadingRegisterRow, rowEl: HTMLElement | null) => void;
  onOpenSubmit: () => void;
  onSubmitReading: (row: ElectricityReadingRegisterRow, rowEl: HTMLElement | null) => void;
  listScrollRef?: React.MutableRefObject<HTMLDivElement | null>;
  hideOwnerSearch?: boolean;
}) {
  const { t, locale } = useI18n();
  const [filters, setFilters] = useState<ElectricityReadingRegisterFilters>(() => {
    if (typeof window === 'undefined') return EMPTY_ELECTRICITY_READING_FILTERS;
    return readReadingFiltersFromSearch(window.location.search);
  });
  const userEditRef = useRef(false);
  const [rows, setRows] = useState<ElectricityReadingRegisterRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staffNameByEmail, setStaffNameByEmail] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!canOperate) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    const [metersRes, readingsRes] = await Promise.all([
      supabase
        .from('electricity_meters')
        .select('id, property_id, meter_number, retired_at')
        .is('retired_at', null)
        .limit(5000),
      supabase
        .from('meter_readings')
        .select(
          'id, property_id, meter_type, value, reading_date, submitted_by, submitted_source, idempotency_key, electricity_meter_id, created_at',
        )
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
      setError(toUserFacingMessage(readingsRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
    }
    setRows(
      buildElectricityReadingRegisterRows(
        (metersRes.data ?? []) as Parameters<typeof buildElectricityReadingRegisterRows>[0],
        (readingsRes.data ?? []) as MeterReadingRow[],
        properties,
        filters.periodFrom,
        filters.periodTo,
      ),
    );
  }, [canOperate, filters.periodFrom, filters.periodTo, properties, supabase, t]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const staffEmailsKey = useMemo(() => {
    const emails = new Set<string>();
    for (const row of rows) {
      const email = row.submittedBy?.trim().toLowerCase();
      if (email) emails.add(email);
    }
    return [...emails].sort().join('\0');
  }, [rows]);

  useEffect(() => {
    if (!staffEmailsKey) {
      setStaffNameByEmail({});
      return;
    }
    const emails = staffEmailsKey.split('\0').filter(Boolean);
    let cancelled = false;
    void (async () => {
      const { data, error: rpcErr } = await supabase.rpc('lookup_staff_display_names', {
        p_emails: emails,
      });
      if (cancelled) return;
      if (rpcErr || !Array.isArray(data)) {
        setStaffNameByEmail({});
        return;
      }
      const next: Record<string, string> = {};
      for (const row of data as Array<{ email?: string | null; name?: string | null }>) {
        const email = String(row.email ?? '')
          .trim()
          .toLowerCase();
        const name = String(row.name ?? '').trim();
        if (email && name) next[email] = name;
      }
      setStaffNameByEmail(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, staffEmailsKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => {
      if (userEditRef.current) return;
      const next = readReadingFiltersFromSearch(window.location.search);
      setFilters((prev) => (readingFiltersEqual(prev, next) ? prev : next));
    };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  useEffect(() => {
    if (!userEditRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const q = filters.query.trim();
    if (q) params.set('erQ', q);
    else params.delete('erQ');
    if (filters.section) params.set('erSection', filters.section);
    else params.delete('erSection');
    if (filters.block) params.set('erBlock', filters.block);
    else params.delete('erBlock');
    if (filters.periodFrom) params.set('erFrom', filters.periodFrom);
    else params.delete('erFrom');
    if (filters.periodTo) params.set('erTo', filters.periodTo);
    else params.delete('erTo');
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
  const visible = useMemo(
    () => filterElectricityReadingRegisterRows(rows, filters, { hideOwnerSearch }),
    [rows, filters, hideOwnerSearch],
  );
  const stats = useMemo(() => countElectricityReadingRegisterStats(visible), [visible]);
  const filtersActive = electricityReadingFiltersActive(filters);
  const countLabel =
    stats.meters !== stats.apartments
      ? t('admin.waterRegCountAptsMeters', {
          a: String(stats.apartments),
          m: String(stats.meters),
        })
      : t('admin.waterRegCountApts', { a: String(stats.apartments) });

  function patchFilters(patch: Partial<ElectricityReadingRegisterFilters>) {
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

  const hdrClass =
    'px-1 py-1.5 text-center align-middle text-[10px] font-medium uppercase leading-tight tracking-wide text-muted';
  const numClass = 'px-1 py-1.5 align-middle text-center text-[13px] tabular-nums whitespace-nowrap';
  const leftClass = 'px-1.5 py-1.5 align-middle text-left text-[13px]';
  const twoLine = (top: string, bottom: string) => (
    <th className={hdrClass} title={`${top} · ${bottom}`}>
      <span className="block whitespace-normal">{top}</span>
      <span className="mt-0.5 block whitespace-normal font-normal normal-case tracking-normal">
        {bottom}
      </span>
    </th>
  );

  return (
    <div
      ref={(node) => {
        if (listScrollRef) listScrollRef.current = node;
      }}
      className="space-y-4"
    >
      <AdminUtilityRegisterFiltersBar
        countLabel={countLabel}
        primaryAction={
          canSubmit ? (
            <SubmitReadingIconButton tone="accent" onClick={() => onOpenSubmit()} />
          ) : null
        }
        search={{
          value: filters.query,
          onChange: (query) => patchFilters({ query }),
          placeholder: t(
            hideOwnerSearch ? 'admin.engineerReadingsSearchPh' : 'admin.elReadingsSearchPh',
          ),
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
            setFilters(EMPTY_ELECTRICITY_READING_FILTERS);
          },
        }}
        hint={{
          summary: t('admin.waterReadingsRangeHintShort'),
          detail: t('admin.elReadingsRangeHint'),
        }}
      />

      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : visible.length === 0 ? (
        <AdminEmptyState
          title={filtersActive ? t('admin.utilFinEmptyFilter') : t('admin.waterReadingsEmpty')}
        />
      ) : (
        <>
          <div className="hidden min-w-0 overflow-x-visible rounded-[14px] border border-border bg-surface shadow-card xl:block">
            <table className="w-full table-fixed text-[13px]">
              <colgroup>
                <col className="w-[12%]" />
                <col className="w-[9%]" />
                <col className="w-[11%]" />
                <col className="w-[9%]" />
                <col className="w-[9%]" />
                <col className="w-[9%]" />
                <col className="w-[9%]" />
                <col className="w-[10%]" />
                <col className="w-[12%]" />
                {canSubmit ? <col className="w-[3.25rem]" /> : null}
              </colgroup>
              <thead>
                <tr className={`${adminTableHeadRowClass} text-center`}>
                  <th className={hdrClass}>{t('admin.utilRegColApt')}</th>
                  <th className={hdrClass}>{t('admin.utilRegColSection')}</th>
                  <th className={hdrClass}>{t('account.elMeterNumber')}</th>
                  {twoLine(t('admin.utilRegHdrPrevious'), t('admin.utilRegHdrDayKwh'))}
                  {twoLine(t('admin.utilRegHdrPrevious'), t('admin.utilRegHdrNightKwh'))}
                  {twoLine(t('admin.utilRegHdrCurrent'), t('admin.utilRegHdrDayKwh'))}
                  {twoLine(t('admin.utilRegHdrCurrent'), t('admin.utilRegHdrNightKwh'))}
                  <th className={hdrClass}>{t('admin.waterReadingsColDate')}</th>
                  <th className={hdrClass}>{t('admin.waterReadingsColWho')}</th>
                  {canSubmit ? (
                    <th className={hdrClass}>{t('admin.colActions')}</th>
                  ) : null}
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
                      onClick={(e) => onOpenReading(row, e.currentTarget)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenReading(row, e.currentTarget);
                        }
                      }}
                    >
                      <td className={leftClass}>
                        {formatPropertyIdentity(
                          {
                            apartment_number: row.apartmentNumber || null,
                            section_code: row.sectionCode || null,
                            block_code: row.blockCode || null,
                          },
                          t,
                        )}
                      </td>
                      <td className={numClass}>
                        {formatSectionBlock(row.sectionCode, row.blockCode)}
                      </td>
                      <td className={numClass}>{meterLabel}</td>
                      <td className={numClass}>{fmtKwh(row.previousDay, locale)}</td>
                      <td className={numClass}>{fmtKwh(row.previousNight, locale)}</td>
                      <td className={numClass}>{fmtKwh(row.currentDay, locale)}</td>
                      <td className={numClass}>{fmtKwh(row.currentNight, locale)}</td>
                      <td className={numClass}>
                        {row.readingDate ? formatOwnerDate(row.readingDate) : '—'}
                      </td>
                      <td className={`${leftClass} break-words whitespace-normal`}>
                        {whoEnteredLabel(row.submittedBy, t, staffNameByEmail)}
                      </td>
                      {canSubmit ? (
                        <td className="overflow-visible px-0.5 py-1 align-middle text-center">
                          <div className="flex justify-center">
                            <SubmitReadingIconButton
                              tone="quiet"
                              onClick={(e) => onSubmitReading(row, e.currentTarget)}
                            />
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="space-y-2 xl:hidden">
            {visible.map((row) => {
              const meterLabel = row.meterNumber.trim()
                ? displayElectricityMeterNumber(row.meterNumber) || row.meterNumber
                : '—';
              const fields = [
                { label: t('admin.utilRegColSection'), value: formatSectionBlock(row.sectionCode, row.blockCode) },
                { label: t('account.elMeterNumber'), value: meterLabel },
                {
                  label: `${t('admin.utilRegHdrPrevious')} · ${t('admin.utilRegHdrDayKwh')}`,
                  value: fmtKwh(row.previousDay, locale),
                },
                {
                  label: `${t('admin.utilRegHdrPrevious')} · ${t('admin.utilRegHdrNightKwh')}`,
                  value: fmtKwh(row.previousNight, locale),
                },
                {
                  label: `${t('admin.utilRegHdrCurrent')} · ${t('admin.utilRegHdrDayKwh')}`,
                  value: fmtKwh(row.currentDay, locale),
                },
                {
                  label: `${t('admin.utilRegHdrCurrent')} · ${t('admin.utilRegHdrNightKwh')}`,
                  value: fmtKwh(row.currentNight, locale),
                },
                {
                  label: t('admin.waterReadingsColDate'),
                  value: row.readingDate ? formatOwnerDate(row.readingDate) : '—',
                },
                {
                  label: t('admin.waterReadingsColWho'),
                  value: whoEnteredLabel(row.submittedBy, t, staffNameByEmail),
                },
              ];
              return (
                <li
                  key={row.meterId ?? `apt-${row.propertyId}`}
                  className="min-w-0 rounded-[14px] border border-border bg-surface p-3 shadow-card"
                >
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={(e) => onOpenReading(row, e.currentTarget)}
                  >
                    <p className="text-sm font-medium">
                      {formatPropertyIdentity(
                        {
                          apartment_number: row.apartmentNumber || null,
                          section_code: row.sectionCode || null,
                          block_code: row.blockCode || null,
                        },
                        t,
                      )}
                    </p>
                    <dl className="mt-2 space-y-1.5 text-sm">
                      {fields.map((f) => (
                        <div key={f.label} className="flex min-w-0 justify-between gap-3">
                          <dt className="min-w-0 flex-1 text-muted break-words">{f.label}</dt>
                          <dd className="shrink-0 text-right tabular-nums whitespace-nowrap">{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </button>
                  {canSubmit ? (
                    <div className="mt-3 flex justify-center">
                      <SubmitReadingIconButton
                        tone="quiet"
                        onClick={(e) => onSubmitReading(row, e.currentTarget)}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function readReadingFiltersFromSearch(search: string): ElectricityReadingRegisterFilters {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return {
    query: (params.get('erQ') ?? '').trim(),
    section: (params.get('erSection') ?? '').trim(),
    block: (params.get('erBlock') ?? '').trim(),
    periodFrom: (params.get('erFrom') ?? '').trim(),
    periodTo: (params.get('erTo') ?? '').trim(),
  };
}

function readingFiltersEqual(
  a: ElectricityReadingRegisterFilters,
  b: ElectricityReadingRegisterFilters,
): boolean {
  return (
    a.query === b.query &&
    a.section === b.section &&
    a.block === b.block &&
    a.periodFrom === b.periodFrom &&
    a.periodTo === b.periodTo
  );
}

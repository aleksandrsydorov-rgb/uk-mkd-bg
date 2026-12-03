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
  INTERNET_BILLING_METHODS,
  canConfirmInternetPeriod,
  internetBillingMethodLabelKey,
  internetStatusMessageKey,
  type InternetBillingMethod,
  type InternetPeriodQuote,
  type InternetSubscription,
} from '@/lib/internet';
import { formatEur } from '@/lib/utilities';
import { compareApartmentNumbers } from '@/lib/supportFeeRegister';
import { compareSectionCodes, formatSectionBlock, listSectionsFromProperties } from '@/lib/utilityModuleRegister';
import { listBlocksFromProperties } from '@/lib/waterMetersRegister';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminTableShell,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { AdminUtilityRegisterFiltersBar } from '@/components/admin/AdminUtilityRegisterFiltersBar';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import { StatusBadge } from '@/components/account/ownerUi';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { Cable, PowerOff } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name: string | null;
};

type ConnRow = {
  propertyId: number;
  apartmentNumber: string;
  sectionCode: string;
  blockCode: string;
  ownerName: string | null;
  status: string;
  periodStart: string | null;
  periodEnd: string | null;
  /** Linked enable/disable WO still open or in progress. */
  openTaskStatus: string | null;
};

function firstRow<T>(data: T[] | T | null | undefined): T | null {
  if (!data) return null;
  return Array.isArray(data) ? (data[0] ?? null) : data;
}

function statusTone(status: string): 'success' | 'warning' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'pending_enable' || status === 'pending_disable') return 'warning';
  return 'neutral';
}

/**
 * Internet → Connections: apartment register + management shell (existing RPCs).
 */
export function AdminInternetConnectionsWorkplace({
  supabase,
  properties,
  staffRole,
  staffActive = true,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staffRole: string;
  staffActive?: boolean | null;
}) {
  const { t, locale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const fieldClass = adminFieldClass;
  const canConfirmPeriod = canConfirmInternetPeriod(staffRole, staffActive);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const savedScroll = useRef(0);

  const [query, setQuery] = useState('');
  const [section, setSection] = useState('');
  const [block, setBlock] = useState('');
  const [connFilter, setConnFilter] = useState('');
  const [rows, setRows] = useState<ConnRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [shellId, setShellId] = useState<number | null>(null);

  const [subscription, setSubscription] = useState<InternetSubscription | null>(null);
  const [openingPending, setOpeningPending] = useState(false);
  const [openingState, setOpeningState] = useState<'active' | 'inactive'>('inactive');
  const [openingConnDate, setOpeningConnDate] = useState('');
  const [openingConfirmBusy, setOpeningConfirmBusy] = useState(false);
  const [debtBusy, setDebtBusy] = useState(false);
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [periodMethod, setPeriodMethod] = useState<InternetBillingMethod>('package_plus_days');
  const [periodQuote, setPeriodQuote] = useState<InternetPeriodQuote | null>(null);
  const [periodQuoteBusy, setPeriodQuoteBusy] = useState(false);
  const [periodConfirmBusy, setPeriodConfirmBusy] = useState(false);
  const periodKeyRef = useRef(crypto.randomUUID());
  const [detailLoading, setDetailLoading] = useState(false);

  const loadRegister = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: qErr } = await supabase
      .from('internet_subscriptions')
      .select(
        'property_id, status, period_start, period_end, enable_work_order_id, disable_work_order_id',
      )
      .limit(8000);
    if (qErr && !isMissingRelation(qErr, 'internet_subscriptions')) {
      setLoading(false);
      setError(toUserFacingMessage(qErr, t, { context: 'load', fallback: t('common.errLoad') }));
      setRows([]);
      return;
    }
    const woIds = new Set<string>();
    for (const s of data ?? []) {
      const enableId = s.enable_work_order_id != null ? String(s.enable_work_order_id) : '';
      const disableId = s.disable_work_order_id != null ? String(s.disable_work_order_id) : '';
      if (enableId) woIds.add(enableId);
      if (disableId) woIds.add(disableId);
    }
    const openByWoId = new Map<string, string>();
    if (woIds.size > 0) {
      const { data: woData, error: woErr } = await supabase
        .from('work_orders')
        .select('id, status')
        .in('id', [...woIds])
        .in('status', ['open', 'in_progress']);
      if (!woErr) {
        for (const wo of woData ?? []) {
          openByWoId.set(String(wo.id), String(wo.status ?? ''));
        }
      }
    }
    setLoading(false);
    const byProp = new Map<
      number,
      {
        status: string;
        period_start: string | null;
        period_end: string | null;
        openTaskStatus: string | null;
      }
    >();
    for (const s of data ?? []) {
      const enableId = s.enable_work_order_id != null ? String(s.enable_work_order_id) : '';
      const disableId = s.disable_work_order_id != null ? String(s.disable_work_order_id) : '';
      const openTaskStatus =
        (enableId && openByWoId.get(enableId)) ||
        (disableId && openByWoId.get(disableId)) ||
        null;
      byProp.set(Number(s.property_id), {
        status: String(s.status ?? 'inactive'),
        period_start: s.period_start ?? null,
        period_end: s.period_end ?? null,
        openTaskStatus,
      });
    }
    const next: ConnRow[] = properties.map((p) => {
      const sub = byProp.get(p.id);
      return {
        propertyId: p.id,
        apartmentNumber: p.apartment_number != null ? String(p.apartment_number) : '',
        sectionCode: String(p.section_code ?? '').trim(),
        blockCode: String(p.block_code ?? '').trim(),
        ownerName: p.owner_name,
        status: sub?.status ?? 'none',
        periodStart: sub?.period_start ?? null,
        periodEnd: sub?.period_end ?? null,
        openTaskStatus: sub?.openTaskStatus ?? null,
      };
    });
    next.sort((a, b) => {
      const s = compareSectionCodes(a.sectionCode, b.sectionCode);
      if (s !== 0) return s;
      const bl = compareSectionCodes(a.blockCode, b.blockCode);
      if (bl !== 0) return bl;
      return compareApartmentNumbers(a.apartmentNumber, b.apartmentNumber);
    });
    setRows(next);
  }, [properties, supabase, t]);

  useEffect(() => {
    void loadRegister();
  }, [loadRegister]);

  const loadDetail = useCallback(async () => {
    if (!shellId) {
      setSubscription(null);
      setOpeningPending(false);
      return;
    }
    setDetailLoading(true);
    const [subRes, pendingRes] = await Promise.all([
      supabase.from('internet_subscriptions').select('*').eq('property_id', shellId).maybeSingle(),
      supabase
        .from('utility_opening_pending' as never)
        .select('id')
        .eq('property_id', shellId)
        .eq('utility', 'internet')
        .eq('status', 'needs_initial')
        .limit(1),
    ]);
    setDetailLoading(false);
    if (subRes.error && !isMissingRelation(subRes.error, 'internet_subscriptions')) {
      setError(toUserFacingMessage(subRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
      setSubscription(null);
    } else {
      setSubscription((subRes.data as InternetSubscription | null) ?? null);
    }
    setOpeningPending(Array.isArray(pendingRes.data) && pendingRes.data.length > 0);
  }, [shellId, supabase, t]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const sections = useMemo(() => listSectionsFromProperties(properties), [properties]);
  const blocks = useMemo(() => listBlocksFromProperties(properties, section), [properties, section]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (section && row.sectionCode !== section) return false;
      if (block && row.blockCode !== block) return false;
      if (connFilter && row.status !== connFilter) return false;
      if (!q) return true;
      const owner = String(row.ownerName ?? '').toLowerCase();
      return row.apartmentNumber.toLowerCase().includes(q) || owner.includes(q);
    });
  }, [rows, query, section, block, connFilter]);

  const selected = useMemo(
    () => properties.find((p) => p.id === shellId) ?? null,
    [properties, shellId],
  );

  function openShell(row: ConnRow, el: HTMLElement | null) {
    savedScroll.current = listScrollRef.current?.scrollTop ?? 0;
    setShellId(row.propertyId);
    setError(null);
    setSuccess(null);
    el?.blur();
  }

  function closeShell() {
    setShellId(null);
    requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = savedScroll.current;
    });
  }

  async function handleConfirmOpening(e: React.FormEvent) {
    e.preventDefault();
    if (!shellId || openingConfirmBusy) return;
    setOpeningConfirmBusy(true);
    setError(null);
    const { error: rpcErr } = await supabase.rpc('admin_confirm_internet_opening' as never, {
      p_property_id: shellId,
      p_connection_state: openingState,
      p_connection_date: openingConnDate.trim() || null,
      p_transition_date: null,
      p_paid_through: null,
      p_opening_debt: null,
      p_opening_credit: null,
      p_source_reference: null,
      p_notes: null,
    } as never);
    setOpeningConfirmBusy(false);
    if (rpcErr) {
      setError(toUserFacingMessage(rpcErr, t, { fallback: t('admin.errGeneric') }));
      return;
    }
    setSuccess(t('common.saved'));
    setOpeningPending(false);
    await Promise.all([loadDetail(), loadRegister()]);
  }

  async function handleDebtDisconnect() {
    if (!shellId) return;
    const ok = await confirm({
      title: t('common.confirmAction'),
      description: t('admin.internetDebtDisconnectConfirm'),
      confirmLabel: t('common.yes'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setDebtBusy(true);
    const { error: rpcErr } = await supabase.rpc('admin_internet_disconnect_debt', {
      p_property_id: shellId,
    });
    setDebtBusy(false);
    if (rpcErr) {
      setError(toUserFacingMessage(rpcErr, t, { context: 'finance', fallback: t('common.errFinance') }));
      return;
    }
    setSuccess(t('admin.okInternetDebtOff'));
    await Promise.all([loadDetail(), loadRegister()]);
  }

  async function handlePeriodQuote() {
    if (!shellId || !periodStart || !periodEnd || periodQuoteBusy) return;
    setPeriodQuoteBusy(true);
    setPeriodQuote(null);
    const { data, error: rpcErr } = await supabase.rpc('compute_internet_period_quote', {
      p_period_start: periodStart,
      p_period_end: periodEnd,
      p_billing_method: periodMethod,
      p_on_date: periodStart,
    });
    setPeriodQuoteBusy(false);
    if (rpcErr) {
      setError(toUserFacingMessage(rpcErr, t, { fallback: t('admin.errGeneric') }));
      return;
    }
    setPeriodQuote(firstRow(data as InternetPeriodQuote[] | InternetPeriodQuote | null));
  }

  async function handlePeriodConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!canConfirmPeriod || !shellId || !periodStart || !periodEnd || periodConfirmBusy) return;
    setPeriodConfirmBusy(true);
    const key = periodKeyRef.current;
    const { error: rpcErr } = await supabase.rpc('confirm_internet_paid_period', {
      p_property_id: shellId,
      p_period_start: periodStart,
      p_period_end: periodEnd,
      p_billing_method: periodMethod,
      p_idempotency_key: key,
    });
    setPeriodConfirmBusy(false);
    if (rpcErr) {
      setError(toUserFacingMessage(rpcErr, t, { context: 'finance', fallback: t('common.errFinance') }));
      return;
    }
    periodKeyRef.current = crypto.randomUUID();
    setPeriodQuote(null);
    setSuccess(t('admin.internetPeriodConfirmOk'));
    await Promise.all([loadDetail(), loadRegister()]);
  }

  const filtersActive = Boolean(query || section || block || connFilter);

  return (
    <div ref={listScrollRef} className="space-y-4">
      {dialog}
      <AdminUtilityRegisterFiltersBar
        countLabel={t('admin.waterRegCountApts', { a: String(visible.length) })}
        search={{
          value: query,
          onChange: setQuery,
          placeholder: t('admin.utilRegSearchAptPh'),
        }}
        section={{
          value: section,
          onChange: (s) => {
            setSection(s);
            setBlock('');
          },
          options: sections.map((s) => ({ value: s, label: s })),
        }}
        block={{
          value: block,
          onChange: setBlock,
          options: blocks.map((b) => ({ value: b, label: b })),
        }}
        extras={
          <label className="block text-xs text-muted">
            {t('admin.utilRegFilterConnection')}
            <select
              className={`${adminFieldClass} mt-1 block min-h-10 w-[11rem]`}
              value={connFilter}
              onChange={(e) => setConnFilter(e.target.value)}
            >
              <option value="">{t('admin.sfFilterAll')}</option>
              <option value="active">{t('admin.internetStatusActive')}</option>
              <option value="inactive">{t('admin.internetStatusInactive')}</option>
              <option value="pending_enable">{t('admin.internetPendingEnable')}</option>
              <option value="pending_disable">{t('admin.internetPendingDisable')}</option>
              <option value="none">{t('admin.internetStatusNone')}</option>
            </select>
          </label>
        }
        reset={{
          disabled: !filtersActive,
          onClick: () => {
            setQuery('');
            setSection('');
            setBlock('');
            setConnFilter('');
          },
        }}
      />

      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : visible.length === 0 ? (
        <AdminEmptyState title={t('admin.utilFinEmptyFilter')} />
      ) : (
        <>
          <AdminTableShell className="hidden md:block">
            <table className="w-full min-w-[48rem] text-sm">
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={adminTableCellClass}>{t('admin.utilRegColApt')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.utilRegColSection')}</th>
                  <th className={adminTableCellClass}>{t('form.colOwner')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('admin.status')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('account.internetPeriodFrom')}</th>
                  <th className={`${adminTableCellClass} text-center`}>{t('account.internetPeriodTo')}</th>
                  <th className={`${adminTableCellClass} text-center`}>
                    <span className="sr-only">{t('admin.internetConnectionsActions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.propertyId}
                    className={`${adminTableRowClass} cursor-pointer`}
                    onClick={(e) => openShell(row, e.currentTarget)}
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
                    <td className={`${adminTableCellClass} text-center`}>
                      {formatSectionBlock(row.sectionCode, row.blockCode) || '—'}
                    </td>
                    <td className={`${adminTableCellClass} whitespace-pre-line break-words`}>
                      {row.ownerName?.trim() || '—'}
                    </td>
                    <td className={`${adminTableCellClass} text-center`}>
                      <div className="inline-flex flex-col items-center gap-1">
                        <StatusBadge
                          label={
                            row.status === 'none'
                              ? t('admin.internetStatusNone')
                              : t(internetStatusMessageKey(row.status))
                          }
                          tone={statusTone(row.status)}
                        />
                        {row.openTaskStatus ? (
                          <StatusBadge
                            label={
                              row.openTaskStatus === 'in_progress'
                                ? t('admin.woStatusInProgress')
                                : t('admin.woStatusOpen')
                            }
                            tone={row.openTaskStatus === 'in_progress' ? 'info' : 'warning'}
                          />
                        ) : null}
                      </div>
                    </td>
                    <td className={`${adminTableCellClass} text-center tabular-nums`}>
                      {row.periodStart ? formatOwnerDate(row.periodStart, locale) : '—'}
                    </td>
                    <td className={`${adminTableCellClass} text-center tabular-nums`}>
                      {row.periodEnd ? formatOwnerDate(row.periodEnd, locale) : '—'}
                    </td>
                    <td className={`${adminTableCellClass} text-center`} onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center justify-center gap-1">
                        <IconButton
                          icon={Cable}
                          label={t('admin.internetConnectionsOpen')}
                          onClick={(e) => openShell(row, e.currentTarget)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableShell>
          <ul className="space-y-2 md:hidden">
            {visible.map((row) => (
              <li key={row.propertyId}>
                <button
                  type="button"
                  className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-left"
                  onClick={(e) => openShell(row, e.currentTarget)}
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
                  <p className="mt-1 text-sm text-secondary">
                    {row.status === 'none'
                      ? t('admin.internetStatusNone')
                      : t(internetStatusMessageKey(row.status))}
                    {row.openTaskStatus
                      ? ` · ${
                          row.openTaskStatus === 'in_progress'
                            ? t('admin.woStatusInProgress')
                            : t('admin.woStatusOpen')
                        }`
                      : ''}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <WorkplaceCardShell
        open={shellId != null}
        title={
          selected
            ? formatPropertyIdentity(selected, t)
            : t('admin.internetTabConnections')
        }
        onClose={closeShell}
        closeLabel={t('common.close')}
      >
        <div className="space-y-4">
          {detailLoading ? (
            <p className="text-sm text-muted">{t('common.loading')}</p>
          ) : (
            <>
              {(() => {
                const confirmedAt = (subscription as { opening_confirmed_at?: string | null } | null)
                  ?.opening_confirmed_at;
                const needsInitial = openingPending || !subscription || confirmedAt == null;
                if (!needsInitial) return null;
                return (
                  <div className={`${adminCardClass} p-4`}>
                    <AdminInlineAlert tone="warning">
                      {t('admin.openingStatus_needs_initial_internet')}
                    </AdminInlineAlert>
                    <form onSubmit={handleConfirmOpening} className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 text-sm">
                        {t('admin.internet')}
                        <select
                          className={fieldClass}
                          value={openingState}
                          onChange={(e) =>
                            setOpeningState(e.target.value === 'active' ? 'active' : 'inactive')
                          }
                        >
                          <option value="inactive">{t('admin.internetStatusInactive')}</option>
                          <option value="active">{t('admin.internetStatusActive')}</option>
                        </select>
                      </label>
                      <label className="grid gap-1 text-sm">
                        {t('account.internetConnectedSince')}
                        <input
                          className={fieldClass}
                          type="date"
                          value={openingConnDate}
                          onChange={(e) => setOpeningConnDate(e.target.value)}
                        />
                      </label>
                      <div className="sm:col-span-2">
                        <AdminPrimaryButton type="submit" disabled={openingConfirmBusy}>
                          {openingConfirmBusy ? t('common.saving') : t('common.confirm')}
                        </AdminPrimaryButton>
                      </div>
                    </form>
                  </div>
                );
              })()}

              <div className={`${adminCardClass} p-4 space-y-2 text-sm`}>
                {subscription ? (
                  <>
                    <p className="font-semibold text-foreground">
                      {t(internetStatusMessageKey(subscription.status))}
                    </p>
                    {subscription.period_start ? (
                      <p>
                        {t('account.internetConnectedSince')}:{' '}
                        {formatOwnerDate(subscription.period_start, locale)}
                      </p>
                    ) : null}
                    {subscription.status === 'active' ? (
                      <AdminPrimaryButton
                        type="button"
                        className="mt-2"
                        disabled={debtBusy}
                        onClick={() => void handleDebtDisconnect()}
                      >
                        <span className="inline-flex items-center gap-2">
                          <PowerOff className="h-4 w-4" aria-hidden />
                          {debtBusy ? t('common.saving') : t('admin.internetDebtDisconnect')}
                        </span>
                      </AdminPrimaryButton>
                    ) : null}
                  </>
                ) : (
                  <p className="text-muted">{t('admin.internetNoSub')}</p>
                )}
              </div>

              <div className={`${adminCardClass} p-4`}>
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
                  {t('admin.internetPeriodTitle')}
                </p>
                <form onSubmit={handlePeriodConfirm} className="mt-3 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('account.internetPeriodFrom')}
                      <input
                        className={fieldClass}
                        type="date"
                        value={periodStart}
                        onChange={(e) => {
                          setPeriodStart(e.target.value);
                          setPeriodQuote(null);
                        }}
                        required
                      />
                    </label>
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('account.internetPeriodTo')}
                      <input
                        className={fieldClass}
                        type="date"
                        value={periodEnd}
                        onChange={(e) => {
                          setPeriodEnd(e.target.value);
                          setPeriodQuote(null);
                        }}
                        required
                      />
                    </label>
                  </div>
                  <fieldset className="space-y-2">
                    <legend className="text-sm text-secondary">{t('admin.internetBillingMethod')}</legend>
                    {INTERNET_BILLING_METHODS.map((method) => (
                      <label key={method} className="flex items-center gap-2 text-sm text-secondary">
                        <input
                          type="radio"
                          name="internet-billing-method"
                          checked={periodMethod === method}
                          onChange={() => {
                            setPeriodMethod(method);
                            setPeriodQuote(null);
                          }}
                        />
                        {t(internetBillingMethodLabelKey(method))}
                      </label>
                    ))}
                  </fieldset>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={periodQuoteBusy || !periodStart || !periodEnd}
                      onClick={() => void handlePeriodQuote()}
                      className="rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold disabled:opacity-50"
                    >
                      {periodQuoteBusy ? t('common.loading') : t('admin.internetPeriodQuote')}
                    </button>
                    {canConfirmPeriod ? (
                      <button
                        type="submit"
                        disabled={periodConfirmBusy || !periodQuote}
                        className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {periodConfirmBusy ? t('common.saving') : t('admin.internetPeriodConfirm')}
                      </button>
                    ) : null}
                  </div>
                  {periodQuote ? (
                    <p className="text-sm font-semibold">
                      {t('admin.internetPeriodTotal')}: {formatEur(Number(periodQuote.amount_eur), locale)}
                    </p>
                  ) : null}
                </form>
              </div>
            </>
          )}
        </div>
      </WorkplaceCardShell>
    </div>
  );
}

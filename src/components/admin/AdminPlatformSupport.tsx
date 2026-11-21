'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import { Inbox } from 'lucide-react';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminTabBar,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
import {
  buildClientTechContext,
  canSeePlatformSupportAdmin,
  createLocalPlatformControlAdapter,
  platformAccountStatusTone,
  platformInvoiceStatusTone,
  platformSupportVisibleDuringSuspension,
  type PlatformAccount,
  type PlatformInvoice,
  type PlatformSupportConversation,
  type PlatformSupportDeliveryMode,
  type PlatformBillingSyncMode,
} from '@/lib/platformControl';
import type { BuildingModulesState } from '@/lib/modules';

type TabKey = 'support' | 'billing';

function money(amount: number | null | undefined, currency: string) {
  if (amount == null || !Number.isFinite(amount)) return '—';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency || 'EUR',
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency || 'EUR'}`;
  }
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const d = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: value.length > 10 ? '2-digit' : undefined,
    minute: value.length > 10 ? '2-digit' : undefined,
  });
}

function periodLabel(inv: PlatformInvoice) {
  if (!inv.billing_period_start && !inv.billing_period_end) return '—';
  const a = inv.billing_period_start ?? '…';
  const b = inv.billing_period_end ?? '…';
  return `${a} — ${b}`;
}

export function AdminPlatformSupport({
  supabase,
  staffRole,
  buildingModules,
}: {
  supabase: SupabaseClient<Database>;
  staffRole: string;
  buildingModules: BuildingModulesState;
}) {
  const { t } = useI18n();
  const canSee = canSeePlatformSupportAdmin(staffRole);
  const service = useMemo(() => createLocalPlatformControlAdapter(supabase), [supabase]);
  const deliveryMode: PlatformSupportDeliveryMode = service.getSupportDeliveryMode();
  const billingMode: PlatformBillingSyncMode = service.getBillingSyncMode();
  const awaitingMaster = deliveryMode === 'awaiting_master';

  const [tab, setTab] = useState<TabKey>('support');
  const [account, setAccount] = useState<PlatformAccount | null>(null);
  const [conversation, setConversation] = useState<PlatformSupportConversation | null>(null);
  const [invoices, setInvoices] = useState<PlatformInvoice[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [migrationNeeded, setMigrationNeeded] = useState(false);
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);

  const activeModules = useMemo(
    () =>
      Object.entries(buildingModules)
        .filter(([, enabled]) => enabled)
        .map(([key]) => key),
    [buildingModules],
  );

  const load = useCallback(async () => {
    if (!canSee) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [acc, conv, inv] = await Promise.all([
        service.getPlatformAccount(),
        service.getSupportConversation(),
        service.getInvoices(),
      ]);
      setAccount(acc);
      setConversation(conv);
      setInvoices(inv);
      setMigrationNeeded(false);
    } catch (e) {
      const err = e as { message?: string };
      if (
        isMissingRelation(err, 'platform_support') ||
        isMissingRelation(err, 'platform_support_get_account')
      ) {
        setMigrationNeeded(true);
        setError(t('admin.platformMigrationNeeded'));
      } else {
        setError(ownerVisibleError(e, t('admin.errGeneric')));
      }
    } finally {
      setLoading(false);
    }
  }, [canSee, service, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab !== 'support' || !conversation || conversation.unread_count <= 0) return;
    let cancelled = false;
    void (async () => {
      try {
        await service.markSupportMessagesRead();
        if (cancelled) return;
        const refreshed = await service.getSupportConversation();
        if (!cancelled) setConversation(refreshed);
      } catch {
        /* non-blocking */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, conversation, service]);

  async function sendMessage() {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    setQueuedNotice(null);
    try {
      await service.sendSupportMessage(
        body,
        buildClientTechContext({
          activeModules,
          pagePath: typeof window !== 'undefined' ? window.location.pathname : '/admin',
          installationId: account?.installation_id,
          complexName: account?.complex_name || undefined,
        }),
      );
      setDraft('');
      const conv = await service.getSupportConversation();
      setConversation(conv);
      if (awaitingMaster) {
        setQueuedNotice(t('admin.platformQueuedLocalOk'));
      }
    } catch (e) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  if (!canSee) {
    return <AdminEmptyState title={t('admin.platformTitle')} text={t('admin.platformAccessDenied')} />;
  }

  if (account && !platformSupportVisibleDuringSuspension(account.status)) {
    return <AdminEmptyState title={t('admin.platformTitle')} text={t('admin.platformAccessDenied')} />;
  }

  const statusLabel = (status: string) => {
    const key = `admin.platformStatus_${status}` as const;
    const v = t(key);
    return v === key ? status : v;
  };

  const invoiceStatusLabel = (status: string) => {
    const key = `admin.platformInvoice_${status}` as const;
    const v = t(key);
    return v === key ? status : v;
  };

  const tabs = [
    {
      id: 'support' as const,
      label: (
        <span className="inline-flex items-center gap-1.5">
          {t('admin.platformTabSupport')}
          {(conversation?.unread_count ?? 0) > 0 ? (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[11px] text-white">
              {conversation?.unread_count}
            </span>
          ) : null}
        </span>
      ),
    },
    { id: 'billing' as const, label: t('admin.platformTabBilling') },
  ];

  const messages = conversation?.messages ?? [];

  return (
    <div className="min-w-0 space-y-4">
      <p className="text-sm text-secondary">{t('admin.platformLead')}</p>

      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {migrationNeeded ? (
        <AdminInlineAlert tone="warning">{t('admin.platformMigrationNeeded')}</AdminInlineAlert>
      ) : null}
      {queuedNotice ? (
        <AdminInlineAlert tone="info" onDismiss={() => setQueuedNotice(null)}>
          {queuedNotice}
        </AdminInlineAlert>
      ) : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <p className="text-xs text-muted">{t('admin.platformStatusLabel')}</p>
            <div className="mt-1.5">
              {account ? (
                <StatusBadge
                  tone={platformAccountStatusTone(account.status)}
                  label={statusLabel(account.status)}
                />
              ) : (
                <span className="text-sm text-muted">—</span>
              )}
            </div>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted">{t('admin.platformNextPayment')}</p>
            <p className="mt-1.5 text-sm font-semibold text-foreground">
              {formatDate(account?.next_payment_date)}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-xs text-muted">{t('admin.platformDebt')}</p>
            <p className="mt-1.5 text-sm font-semibold text-foreground">
              {money(account?.debt_amount, account?.currency ?? 'EUR')}
            </p>
          </div>
        </div>

        <div className="border-t border-border pt-4">
          <AdminTabBar
            aria-label={t('admin.platformTitle')}
            tabs={tabs}
            active={tab}
            onChange={(id) => setTab(id === 'billing' ? 'billing' : 'support')}
            className="border-0 bg-transparent p-0 shadow-none"
          />
        </div>

        <div className="border-t border-border pt-4">
          {loading ? (
            <p className="text-sm text-muted">{t('admin.loading')}</p>
          ) : tab === 'support' ? (
            <div className="grid gap-5 lg:grid-cols-2 lg:gap-6">
              <div className="min-w-0 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">
                    {t('admin.platformSupportTitle')}
                  </h3>
                  <p className="mt-0.5 text-xs text-secondary">{t('admin.platformSupportSub')}</p>
                </div>

                {awaitingMaster ? (
                  <AdminInlineAlert tone="warning">
                    {t('admin.platformAwaitingMasterSupport')}
                  </AdminInlineAlert>
                ) : null}

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-muted">
                    {awaitingMaster
                      ? t('admin.platformNewLocalNote')
                      : t('admin.platformNewMessage')}
                  </span>
                  <textarea
                    className={`${adminFieldClass} min-h-[120px] resize-y`}
                    value={draft}
                    disabled={busy || migrationNeeded}
                    placeholder={
                      awaitingMaster
                        ? t('admin.platformMessagePhPreMaster')
                        : t('admin.platformMessagePh')
                    }
                    onChange={(e) => setDraft(e.target.value)}
                  />
                </label>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  {awaitingMaster ? (
                    <p className="text-xs text-muted">{t('admin.platformLocalSaveHint')}</p>
                  ) : (
                    <span className="hidden sm:block" />
                  )}
                  <AdminPrimaryButton
                    className="shrink-0"
                    disabled={busy || migrationNeeded || !draft.trim()}
                    onClick={() => void sendMessage()}
                  >
                    {busy
                      ? t('common.saving')
                      : awaitingMaster
                        ? t('admin.platformSaveLocal')
                        : t('admin.platformSend')}
                  </AdminPrimaryButton>
                </div>
              </div>

              <div className="min-w-0 space-y-3 border-t border-border pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                <h3 className="text-sm font-semibold text-foreground">
                  {awaitingMaster
                    ? t('admin.platformLocalRecordsTitle')
                    : t('admin.platformMessagesTitle')}
                </h3>

                {(messages.length ?? 0) === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
                    <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-surface-secondary text-muted">
                      <Inbox className="h-6 w-6" aria-hidden strokeWidth={1.75} />
                    </span>
                    <p className="text-sm text-muted">
                      {awaitingMaster
                        ? t('admin.platformLocalRecordsEmpty')
                        : t('admin.platformSupportEmpty')}
                    </p>
                  </div>
                ) : (
                  <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                    {messages.map((msg) => {
                      const mine = msg.sender_role === 'complex_admin';
                      return (
                        <div
                          key={msg.id}
                          className={`max-w-[95%] rounded-xl px-3 py-2 text-sm ${
                            mine
                              ? 'ml-auto bg-accent/10 text-foreground'
                              : 'mr-auto border border-border bg-surface text-foreground'
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-muted">
                            <span>
                              {mine
                                ? t('admin.platformRoleAdmin')
                                : t('admin.platformRoleOperator')}
                            </span>
                            <span>{formatDate(msg.created_at)}</span>
                          </div>
                          <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                          <p className="mt-1 text-[11px] text-muted">
                            {mine
                              ? awaitingMaster
                                ? t('admin.platformQueuedLocal')
                                : msg.read_by_platform_operator
                                  ? t('admin.platformReadByOperator')
                                  : t('admin.platformUnreadByOperator')
                              : msg.read_by_complex_admin
                                ? t('admin.platformReadByAdmin')
                                : t('admin.platformUnreadByAdmin')}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {billingMode === 'awaiting_master' ? (
                <AdminInlineAlert tone="info">{t('admin.platformAwaitingMasterBilling')}</AdminInlineAlert>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="text-xs text-muted">{t('admin.platformBillingStatus')}</p>
                  <p className="mt-1 text-sm font-semibold">
                    {account ? statusLabel(account.status) : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted">{t('admin.platformFixedPrice')}</p>
                  <p className="mt-1 text-sm font-semibold">
                    {money(account?.fixed_service_price, account?.currency ?? 'EUR')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted">{t('admin.platformNextPayment')}</p>
                  <p className="mt-1 text-sm font-semibold">
                    {formatDate(account?.next_payment_date)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted">{t('admin.platformAmountDue')}</p>
                  <p className="mt-1 text-sm font-semibold">
                    {money(account?.amount_due, account?.currency ?? 'EUR')}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.platformInvoiceNumber')}</th>
                      <th className={adminTableCellClass}>{t('admin.platformInvoicePeriod')}</th>
                      <th className={adminTableCellClass}>{t('admin.platformInvoiceIssue')}</th>
                      <th className={adminTableCellClass}>{t('admin.platformInvoiceDue')}</th>
                      <th className={adminTableCellClass}>{t('admin.platformInvoiceAmount')}</th>
                      <th className={adminTableCellClass}>{t('admin.platformInvoiceStatus')}</th>
                      <th className={adminTableCellClass}>{t('admin.platformInvoiceDocument')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.length === 0 ? (
                      <tr className={adminTableRowClass}>
                        <td className={`${adminTableCellClass} text-muted`} colSpan={7}>
                          {t('admin.platformInvoicesEmpty')}
                        </td>
                      </tr>
                    ) : (
                      invoices.map((inv) => (
                        <tr key={inv.id} className={adminTableRowClass}>
                          <td className={adminTableCellClass}>{inv.invoice_number}</td>
                          <td className={adminTableCellClass}>{periodLabel(inv)}</td>
                          <td className={adminTableCellClass}>{formatDate(inv.issue_date)}</td>
                          <td className={adminTableCellClass}>{formatDate(inv.due_date)}</td>
                          <td className={adminTableCellClass}>{money(inv.amount, inv.currency)}</td>
                          <td className={adminTableCellClass}>
                            <StatusBadge
                              tone={platformInvoiceStatusTone(inv.status)}
                              label={invoiceStatusLabel(inv.status)}
                            />
                            {inv.status === 'PAID' && inv.paid_at ? (
                              <p className="mt-1 text-[11px] text-muted">
                                {t('admin.platformPaidAt')}: {formatDate(inv.paid_at)}
                                {inv.payment_reference
                                  ? ` · ${t('admin.platformPaymentRef')}: ${inv.payment_reference}`
                                  : ''}
                              </p>
                            ) : null}
                          </td>
                          <td className={adminTableCellClass}>
                            {inv.document_url ? (
                              <a
                                href={inv.document_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-accent hover:underline"
                              >
                                {t('admin.platformOpenDocument')}
                              </a>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

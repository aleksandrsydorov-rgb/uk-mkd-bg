'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import { internetStatusMessageKey } from '@/lib/internet';
import { formatPropertyIdentityFromList, type PropertyIdentityFields } from '@/lib/propertyIdentity';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';

export type EngineerInternetWorkplaceRow = {
  work_order_id: string;
  title: string;
  instructions: string | null;
  wo_status: string;
  priority: string;
  internet_action: string | null;
  apartment_number: string | null;
  property_id: number | null;
  section_code: string | null;
  block_code: string | null;
  subscription_id: string | null;
  subscription_status: string | null;
  disable_reason: string | null;
  period_end: string | null;
  claimable: boolean;
  assigned_to_me: boolean;
  created_at: string;
  completed_at: string | null;
};

type InternetTab = 'new' | 'active' | 'completed';

function actionLabel(action: string | null, t: (k: string) => string) {
  if (action === 'enable') return t('admin.internetActionEnable');
  if (action === 'disable') return t('admin.internetActionDisable');
  return action || '—';
}

function disableReasonLabel(reason: string | null, t: (k: string) => string) {
  const r = String(reason ?? '').trim().toLowerCase();
  if (!r) return '';
  if (r === 'debt') return t('admin.engineerInternetReasonDebt');
  if (r === 'owner' || r === 'owner_request' || r === 'owner_early') {
    return t('admin.engineerInternetReasonOwner');
  }
  if (r === 'expiry' || r === 'expired') return t('admin.engineerInternetReasonExpiry');
  if (r === 'admin') return t('admin.engineerInternetReasonAdmin');
  return reason as string;
}

function woTone(status: string): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (status === 'open') return 'warning';
  if (status === 'in_progress') return 'info';
  if (status === 'completed') return 'success';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

export function AdminEngineerInternet({
  supabase,
  locale,
  properties = [],
  initialExpandedId = null,
  onOpenCountChange,
}: {
  supabase: SupabaseClient<Database>;
  locale: string;
  properties?: PropertyIdentityFields[];
  initialExpandedId?: string | null;
  /** Sync sidebar «Интернет» badge with new + active workplace rows. */
  onOpenCountChange?: (count: number) => void;
  /** @deprecated Internet tasks have no expense path. */
  onAddExpense?: (workOrderId: string) => void;
  /** @deprecated Claimable queue is shown inline. */
  onOpenClaimPool?: () => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<EngineerInternetWorkplaceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<InternetTab>('new');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('list_engineer_internet_workplace');
      if (rpcErr) {
        if (isMissingRelation(rpcErr, 'list_engineer_internet_workplace')) {
          setRows([]);
          setError(t('admin.engineerInternetRpcMissing'));
        } else {
          throw rpcErr;
        }
      } else {
        setRows((data as EngineerInternetWorkplaceRow[] | null) ?? []);
      }
    } catch (e: unknown) {
      setRows([]);
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (initialExpandedId) setPanelTab('active');
  }, [initialExpandedId]);

  const newRows = useMemo(
    () => rows.filter((r) => r.claimable && !r.assigned_to_me),
    [rows],
  );
  const activeRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.assigned_to_me && (r.wo_status === 'open' || r.wo_status === 'in_progress'),
      ),
    [rows],
  );
  const completedRows = useMemo(
    () => rows.filter((r) => r.assigned_to_me && r.wo_status === 'completed'),
    [rows],
  );

  // First load: prefer the tab that actually has work.
  const seededTabRef = useRef(false);
  useEffect(() => {
    if (seededTabRef.current || loading || initialExpandedId) return;
    seededTabRef.current = true;
    if (newRows.length > 0) setPanelTab('new');
    else if (activeRows.length > 0) setPanelTab('active');
    else if (completedRows.length > 0) setPanelTab('completed');
  }, [loading, newRows.length, activeRows.length, completedRows.length, initialExpandedId]);

  // Keep nav badge in sync with what the engineer sees (new + active).
  useEffect(() => {
    if (loading || !onOpenCountChange) return;
    onOpenCountChange(newRows.length + activeRows.length);
  }, [loading, newRows.length, activeRows.length, onOpenCountChange]);

  const visible = useMemo(() => {
    if (panelTab === 'new') return newRows;
    if (panelTab === 'completed') return completedRows;
    return activeRows;
  }, [panelTab, newRows, activeRows, completedRows]);

  const panelTabs = useMemo(
    () => [
      {
        id: 'new' as const,
        label: t('admin.engineerInternetTabNew'),
        count: newRows.length > 0 ? newRows.length : undefined,
      },
      {
        id: 'active' as const,
        label: t('admin.engineerInternetTabActive'),
        count: activeRows.length > 0 ? activeRows.length : undefined,
      },
      {
        id: 'completed' as const,
        label: t('admin.engineerInternetTabCompleted'),
        count: completedRows.length > 0 ? completedRows.length : undefined,
      },
    ],
    [t, newRows.length, activeRows.length, completedRows.length],
  );

  const emptyTitle =
    panelTab === 'new'
      ? t('admin.engineerInternetEmptyNew')
      : panelTab === 'completed'
        ? t('admin.engineerInternetEmptyCompleted')
        : t('admin.engineerInternetEmptyActive');

  async function handleClaim(workOrderId: string) {
    setBusyId(workOrderId);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('claim_system_work_order', {
        p_work_order_id: workOrderId,
      });
      if (rpcErr) throw rpcErr;
      await load();
      setPanelTab('active');
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function handleComplete(row: EngineerInternetWorkplaceRow) {
    const woId = row.work_order_id;
    setBusyId(woId);
    setError(null);
    try {
      if (row.wo_status === 'open') {
        const { error: startErr } = await supabase.rpc('start_work_order', {
          p_work_order_id: woId,
        });
        if (startErr) throw startErr;
      }
      const { error: rpcErr } = await supabase.rpc('complete_work_order', {
        p_work_order_id: woId,
        p_completion_note: null,
        p_labor_cost_eur: 0,
      });
      if (rpcErr) throw rpcErr;
      const propertyId = Number(row.property_id ?? 0);
      const internetAction = String(row.internet_action ?? '').trim();
      if (propertyId > 0 && (internetAction === 'enable' || internetAction === 'disable')) {
        void import('@/lib/email/eventProducers')
          .then(({ notifyPropertyOwnersEvent }) =>
            notifyPropertyOwnersEvent(supabase, {
              eventKey: 'internet_subscription_changed',
              propertyId,
              entityId: `inet_wo:${woId}:${internetAction}`,
              payload: { work_order_id: woId, internet_action: internetAction },
            }),
          )
          .catch(() => undefined);
      }
      await load();
      setPanelTab('completed');
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  function placeLine(row: EngineerInternetWorkplaceRow) {
    return formatPropertyIdentityFromList(
      properties,
      row.property_id,
      t,
      row.apartment_number,
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      <SectionPanelTabs
        aria-label={t('admin.internet')}
        value={panelTab}
        onChange={(id) => setPanelTab(id as InternetTab)}
        items={panelTabs}
      />

      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : visible.length === 0 ? (
        <AdminEmptyState title={emptyTitle} />
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {visible.map((row) => {
            const subStatus = row.subscription_status
              ? t(internetStatusMessageKey(row.subscription_status))
              : '—';
            const isNew = panelTab === 'new';
            const canComplete =
              !isNew && (row.wo_status === 'open' || row.wo_status === 'in_progress');
            return (
              <div
                key={row.work_order_id}
                className="overflow-hidden rounded-[12px] border border-border bg-surface"
              >
                <div className="flex gap-2 p-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-1.5">
                      <p className="min-w-0 flex-1 line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                        {row.title}
                      </p>
                      <StatusBadge
                        tone={isNew ? 'warning' : woTone(row.wo_status)}
                        label={
                          isNew
                            ? actionLabel(row.internet_action, t)
                            : row.wo_status === 'in_progress'
                              ? t('admin.woStatusInProgress')
                              : row.wo_status === 'completed'
                                ? t('admin.woStatusCompleted')
                                : t('admin.woStatusOpen')
                        }
                      />
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {!isNew ? `${actionLabel(row.internet_action, t)} · ` : ''}
                      {placeLine(row)}
                      {row.disable_reason
                        ? ` · ${disableReasonLabel(row.disable_reason, t)}`
                        : ''}
                    </p>
                    {!isNew ? (
                      <>
                        <p className="mt-0.5 truncate text-[11px] text-secondary">
                          {t('admin.engineerInternetConnStatus')}: {subStatus}
                          {row.period_end
                            ? ` · ${t('admin.engineerInternetPeriodEnd')}: ${row.period_end}`
                            : ''}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-muted">
                          {formatOwnerDateTime(
                            row.wo_status === 'completed' && row.completed_at
                              ? row.completed_at
                              : row.created_at,
                            locale,
                          )}
                        </p>
                      </>
                    ) : null}
                    {isNew ? (
                      <div className="mt-1.5 flex justify-end">
                        <AdminPrimaryButton
                          type="button"
                          className="!min-h-8 !px-2.5 !py-1 !text-xs"
                          disabled={busyId === row.work_order_id}
                          onClick={() => void handleClaim(row.work_order_id)}
                        >
                          {busyId === row.work_order_id
                            ? t('common.saving')
                            : t('admin.woTakeIntoWork')}
                        </AdminPrimaryButton>
                      </div>
                    ) : null}
                    {canComplete ? (
                      <div className="mt-1.5 flex justify-end">
                        <AdminPrimaryButton
                          type="button"
                          className="!min-h-8 !px-2.5 !py-1 !text-xs"
                          disabled={busyId === row.work_order_id}
                          onClick={() => void handleComplete(row)}
                        >
                          {busyId === row.work_order_id
                            ? t('common.saving')
                            : t('admin.woComplete')}
                        </AdminPrimaryButton>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

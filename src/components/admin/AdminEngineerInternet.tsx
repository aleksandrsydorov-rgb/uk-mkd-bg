'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import { internetStatusMessageKey } from '@/lib/internet';
import { formatPropertyIdentityFromList, type PropertyIdentityFields } from '@/lib/propertyIdentity';
import {
  AdminCard,
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminFieldClass,
  adminFormPanelClass,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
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

function actionLabel(action: string | null, t: (k: string) => string) {
  if (action === 'enable') return t('admin.internetActionEnable');
  if (action === 'disable') return t('admin.internetActionDisable');
  return action || '—';
}

function disableReasonLabel(reason: string | null, t: (k: string) => string) {
  const r = String(reason ?? '').trim().toLowerCase();
  if (!r) return '';
  if (r === 'debt') return t('admin.engineerInternetReasonDebt');
  if (r === 'owner' || r === 'owner_request') return t('admin.engineerInternetReasonOwner');
  if (r === 'expiry' || r === 'expired') return t('admin.engineerInternetReasonExpiry');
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
  onAddExpense,
}: {
  supabase: SupabaseClient<Database>;
  locale: string;
  properties?: PropertyIdentityFields[];
  initialExpandedId?: string | null;
  onAddExpense?: (workOrderId: string) => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<EngineerInternetWorkplaceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(initialExpandedId);
  const [completeId, setCompleteId] = useState<string | null>(null);
  const [completionNote, setCompletionNote] = useState('');
  const [laborCost, setLaborCost] = useState('');
  const [panel, setPanel] = useState<'queue' | 'mine'>('queue');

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
    if (initialExpandedId) {
      setExpandedId(initialExpandedId);
      setPanel('mine');
    }
  }, [initialExpandedId]);

  const queue = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.claimable ||
          (r.wo_status !== 'completed' &&
            (r.assigned_to_me || r.wo_status === 'open' || r.wo_status === 'in_progress')),
      ),
    [rows],
  );
  const mine = useMemo(
    () => rows.filter((r) => r.assigned_to_me && r.wo_status !== 'completed'),
    [rows],
  );
  const visible = panel === 'queue' ? queue : mine;

  async function handleClaim(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('claim_system_work_order', {
        p_work_order_id: id,
      });
      if (rpcErr) throw rpcErr;
      setPanel('mine');
      setExpandedId(id);
      await load();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function handleStart(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('start_work_order', { p_work_order_id: id });
      if (rpcErr) throw rpcErr;
      await load();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    if (!completeId) return;
    const labor = Number(String(laborCost).replace(',', '.'));
    if (!Number.isFinite(labor) || labor < 0) {
      setError(t('admin.woLaborCostRequired'));
      return;
    }
    setBusyId(completeId);
    setError(null);
    const woId = completeId;
    try {
      const row = rows.find((r) => r.work_order_id === woId);
      const { error: rpcErr } = await supabase.rpc('complete_work_order', {
        p_work_order_id: woId,
        p_completion_note: completionNote.trim() || null,
        p_labor_cost_eur: labor,
      });
      if (rpcErr) {
        const raw = rpcErr.message || '';
        if (/labor cost required/i.test(raw)) {
          setError(t('admin.woLaborCostRequired'));
          return;
        }
        throw rpcErr;
      }
      const propertyId = Number(row?.property_id ?? 0);
      const internetAction = String(row?.internet_action ?? '').trim();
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
      setCompleteId(null);
      setCompletionNote('');
      setLaborCost('');
      await load();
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
      <p className="text-sm text-secondary">{t('admin.engineerInternetLead')}</p>
      <p className="text-xs text-muted">{t('admin.engineerInternetScope')}</p>
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('admin.internet')}>
        {(
          [
            { id: 'queue' as const, label: t('admin.engineerInternetQueue'), count: queue.length },
            { id: 'mine' as const, label: t('admin.engineerInternetMine'), count: mine.length },
          ] as const
        ).map((tab) => {
          const active = panel === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setPanel(tab.id)}
              className={`min-h-9 rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                active
                  ? 'border-accent/40 bg-accent-bg font-semibold text-accent'
                  : 'border-border bg-surface text-secondary hover:bg-hover hover:text-foreground'
              }`}
            >
              {tab.label}
              <span className="ml-1.5 tabular-nums text-muted">({tab.count})</span>
            </button>
          );
        })}
      </div>

      {completeId ? (
        <AdminCard className={adminFormPanelClass}>
          <h3 className="text-sm font-semibold text-foreground">{t('admin.woCompleteTitle')}</h3>
          <p className="mt-1 text-xs text-muted">{t('admin.engineerInternetCompleteHint')}</p>
          <form onSubmit={handleComplete} className="mt-3 space-y-3">
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.woLaborCost')}
              <input
                className={adminFieldClass}
                inputMode="decimal"
                value={laborCost}
                onChange={(e) => setLaborCost(e.target.value)}
                placeholder="0"
                required
              />
              <span className="text-xs text-muted">{t('admin.woLaborCostHint')}</span>
            </label>
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.woCompletionNote')}
              <textarea
                className={adminFieldClass}
                rows={3}
                value={completionNote}
                onChange={(e) => setCompletionNote(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <AdminPrimaryButton type="submit" disabled={busyId === completeId}>
                {busyId === completeId ? t('common.saving') : t('admin.woComplete')}
              </AdminPrimaryButton>
              <AdminSecondaryButton
                type="button"
                onClick={() => {
                  setCompleteId(null);
                  setCompletionNote('');
                  setLaborCost('');
                }}
              >
                {t('common.cancel')}
              </AdminSecondaryButton>
            </div>
          </form>
        </AdminCard>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : visible.length === 0 ? (
        <AdminEmptyState
          title={
            panel === 'queue'
              ? t('admin.engineerInternetQueueEmpty')
              : t('admin.engineerInternetMineEmpty')
          }
        />
      ) : (
        <div className="space-y-2">
          {visible.map((row) => {
            const open = expandedId === row.work_order_id;
            const subStatus = row.subscription_status
              ? t(internetStatusMessageKey(row.subscription_status))
              : '—';
            return (
              <div
                key={row.work_order_id}
                className="rounded-[12px] border border-border bg-surface px-3 py-3"
              >
                <div className="flex flex-wrap items-start gap-3">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() =>
                      setExpandedId(open ? null : row.work_order_id)
                    }
                    aria-expanded={open}
                  >
                    <p className="text-sm font-semibold text-foreground break-words">
                      {row.title}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {actionLabel(row.internet_action, t)}
                      {' · '}
                      {placeLine(row)}
                    </p>
                    <p className="mt-0.5 text-xs text-secondary">
                      {t('admin.engineerInternetConnStatus')}: {subStatus}
                      {row.disable_reason
                        ? ` · ${t('admin.engineerInternetDisableReason')}: ${disableReasonLabel(row.disable_reason, t)}`
                        : ''}
                    </p>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <StatusBadge
                      tone={woTone(row.wo_status)}
                      label={
                        row.wo_status === 'in_progress'
                          ? t('admin.woStatusInProgress')
                          : row.wo_status === 'completed'
                            ? t('admin.woStatusCompleted')
                            : t('admin.woStatusOpen')
                      }
                    />
                    {row.claimable ? (
                      <AdminPrimaryButton
                        type="button"
                        disabled={busyId === row.work_order_id}
                        onClick={() => void handleClaim(row.work_order_id)}
                      >
                        {busyId === row.work_order_id
                          ? t('common.saving')
                          : t('admin.woClaimSystem')}
                      </AdminPrimaryButton>
                    ) : null}
                  </div>
                </div>

                {open ? (
                  <div className="mt-3 space-y-3 border-t border-border pt-3">
                    {row.instructions ? (
                      <p className="text-sm text-secondary whitespace-pre-wrap break-words">
                        {row.instructions}
                      </p>
                    ) : null}
                    <dl className="grid gap-2 text-xs sm:grid-cols-2">
                      <div>
                        <dt className="text-muted">{t('admin.engineerInternetConnStatus')}</dt>
                        <dd className="font-medium text-foreground">{subStatus}</dd>
                      </div>
                      <div>
                        <dt className="text-muted">{t('admin.engineerInternetAction')}</dt>
                        <dd className="font-medium text-foreground">
                          {actionLabel(row.internet_action, t)}
                        </dd>
                      </div>
                      {row.period_end ? (
                        <div>
                          <dt className="text-muted">{t('admin.engineerInternetPeriodEnd')}</dt>
                          <dd className="font-medium text-foreground">{row.period_end}</dd>
                        </div>
                      ) : null}
                      <div>
                        <dt className="text-muted">{t('admin.createdAt')}</dt>
                        <dd className="font-medium text-foreground">
                          {formatOwnerDateTime(row.created_at, locale)}
                        </dd>
                      </div>
                    </dl>

                    <div className="flex flex-wrap gap-2">
                      {row.assigned_to_me && row.wo_status === 'open' ? (
                        <AdminPrimaryButton
                          type="button"
                          disabled={busyId === row.work_order_id}
                          onClick={() => void handleStart(row.work_order_id)}
                        >
                          {t('admin.woStart')}
                        </AdminPrimaryButton>
                      ) : null}
                      {row.assigned_to_me && row.wo_status === 'in_progress' ? (
                        <AdminPrimaryButton
                          type="button"
                          disabled={busyId === row.work_order_id}
                          onClick={() => {
                            setCompleteId(row.work_order_id);
                            setCompletionNote('');
                            setLaborCost('');
                          }}
                        >
                          {t('admin.woComplete')}
                        </AdminPrimaryButton>
                      ) : null}
                      {row.assigned_to_me &&
                      (row.wo_status === 'open' || row.wo_status === 'in_progress') &&
                      onAddExpense ? (
                        <AdminSecondaryButton
                          type="button"
                          onClick={() => onAddExpense(row.work_order_id)}
                        >
                          {t('admin.woExpenseOpenForm')}
                        </AdminSecondaryButton>
                      ) : null}
                    </div>

                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

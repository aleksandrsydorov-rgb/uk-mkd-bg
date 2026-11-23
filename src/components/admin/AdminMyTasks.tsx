'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CheckCircle2, ChevronDown, ChevronUp, CircleDot, Clock } from 'lucide-react';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { labelCategory, labelPriority } from '@/i18n/labels';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { ownerVisibleError } from '@/lib/ownerError';
import {
  workOrderClaimErrorKey,
  type ClaimableRequestRow,
  type MyWorkOrderRow,
} from '@/lib/workOrders';
import type { ClaimableSystemWorkOrder } from '@/lib/internet';
import {
  AdminCard,
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminCardClass,
  adminFieldClass,
  adminFormPanelClass,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import {
  formatPropertyIdentityFromList,
  type PropertyIdentityFields,
} from '@/lib/propertyIdentity';

function statusTone(status: string): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (status === 'open') return 'warning';
  if (status === 'in_progress') return 'info';
  if (status === 'completed') return 'success';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

type PanelTab = 'tasks' | 'requests';
type StatusTab = 'active' | 'completed' | 'all';

function TaskStatusIcon({ status }: { status: string }) {
  if (status === 'completed') {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success-bg text-success">
        <CheckCircle2 className="h-4 w-4" aria-hidden strokeWidth={1.75} />
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-bg text-accent">
        <Clock className="h-4 w-4" aria-hidden strokeWidth={1.75} />
      </span>
    );
  }
  return (
    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-secondary">
      <CircleDot className="h-4 w-4" aria-hidden strokeWidth={1.75} />
    </span>
  );
}

export function AdminMyTasks({
  supabase,
  locale,
  properties = [],
}: {
  supabase: SupabaseClient<Database>;
  locale: string;
  /** Optional Book properties for unambiguous apt labels (claimable requests). */
  properties?: PropertyIdentityFields[];
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<MyWorkOrderRow[]>([]);
  const [claimable, setClaimable] = useState<ClaimableRequestRow[]>([]);
  const [systemPool, setSystemPool] = useState<ClaimableSystemWorkOrder[]>([]);
  const [canSelfClaim, setCanSelfClaim] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [completeId, setCompleteId] = useState<string | null>(null);
  const [completionNote, setCompletionNote] = useState('');
  const [panelTab, setPanelTab] = useState<PanelTab>('tasks');
  const [statusTab, setStatusTab] = useState<StatusTab>('active');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const profileRes = await supabase.rpc('get_my_work_claim_profile');
      let selfClaim = false;
      if (!profileRes.error && profileRes.data?.[0]) {
        selfClaim = profileRes.data[0].can_self_claim_requests === true;
        setCanSelfClaim(selfClaim);
      } else if (
        profileRes.error &&
        !isMissingRelation(profileRes.error, 'get_my_work_claim_profile')
      ) {
        setCanSelfClaim(false);
      }

      const tasksRes = await supabase.rpc('list_my_work_orders');
      if (tasksRes.error) {
        if (
          isMissingRelation(tasksRes.error, 'list_my_work_orders') ||
          isMissingRelation(tasksRes.error, 'work_orders')
        ) {
          setRows([]);
        } else {
          throw tasksRes.error;
        }
      } else {
        setRows((tasksRes.data as MyWorkOrderRow[] | null) ?? []);
      }

      if (selfClaim) {
        const claimRes = await supabase.rpc('list_claimable_requests');
        if (claimRes.error) {
          if (!isMissingRelation(claimRes.error, 'list_claimable_requests')) {
            throw claimRes.error;
          }
          setClaimable([]);
        } else {
          setClaimable((claimRes.data as ClaimableRequestRow[] | null) ?? []);
        }
      } else {
        setClaimable([]);
      }

      const systemRes = await supabase.rpc('list_claimable_system_work_orders');
      if (systemRes.error) {
        if (
          !isMissingRelation(systemRes.error, 'list_claimable_system_work_orders') &&
          !/not allowed/i.test(systemRes.error.message ?? '')
        ) {
          throw systemRes.error;
        }
        setSystemPool([]);
      } else {
        setSystemPool((systemRes.data as ClaimableSystemWorkOrder[] | null) ?? []);
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
      setRows([]);
      setClaimable([]);
      setSystemPool([]);
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  function statusLabel(status: string) {
    if (status === 'open') return t('admin.woStatusOpen');
    if (status === 'in_progress') return t('admin.woStatusInProgress');
    if (status === 'completed') return t('admin.woStatusCompleted');
    if (status === 'cancelled') return t('admin.woStatusCancelled');
    return status;
  }

  function priorityLabel(priority: string) {
    if (priority === 'low') return t('admin.woPriorityLow');
    if (priority === 'high') return t('admin.woPriorityHigh');
    return t('admin.woPriorityNormal');
  }

  function instructionsLine(text: string | null | undefined) {
    const value = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!value) return null;
    return t('admin.woInstructionsLine', { text: value });
  }

  const visibleTasks = useMemo(() => {
    if (statusTab === 'all') return rows;
    if (statusTab === 'completed') return rows.filter((r) => r.status === 'completed');
    return rows.filter((r) => r.status === 'open' || r.status === 'in_progress');
  }, [rows, statusTab]);

  const statusTabs = useMemo(
    () =>
      [
        { id: 'active' as const, label: t('admin.woTabActive') },
        { id: 'completed' as const, label: t('admin.woTabCompleted') },
        { id: 'all' as const, label: t('admin.woTabAll') },
      ] as const,
    [t],
  );

  const panelTabs = useMemo(
    () => [
      { id: 'tasks', label: t('admin.myTasks') },
      {
        id: 'requests',
        label: t('admin.availableRequests'),
        count: canSelfClaim && claimable.length > 0 ? claimable.length : undefined,
      },
    ],
    [t, canSelfClaim, claimable.length],
  );

  async function handleClaim(requestId: number) {
    setError(null);
    setBusyId(`claim-${requestId}`);
    try {
      const { error: rpcErr } = await supabase.rpc('claim_request_as_work_order', {
        p_request_id: requestId,
      });
      if (rpcErr) {
        const key = workOrderClaimErrorKey(rpcErr.message ?? '');
        throw key ? new Error(t(key)) : rpcErr;
      }
      await load();
      setPanelTab('tasks');
      setStatusTab('active');
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function handleClaimSystem(workOrderId: string) {
    setError(null);
    setBusyId(`sys-${workOrderId}`);
    try {
      const { error: rpcErr } = await supabase.rpc('claim_system_work_order', {
        p_work_order_id: workOrderId,
      });
      if (rpcErr) throw rpcErr;
      await load();
      setStatusTab('active');
      setExpandedId(workOrderId);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function handleStart(id: string) {
    setError(null);
    setBusyId(id);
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
    setError(null);
    setBusyId(completeId);
    const woId = completeId;
    try {
      const { data: woMeta } = await supabase
        .from('work_orders')
        .select('target_property_id, internet_action')
        .eq('id', woId)
        .maybeSingle();
      const { error: rpcErr } = await supabase.rpc('complete_work_order', {
        p_work_order_id: woId,
        p_completion_note: completionNote.trim() || null,
      });
      if (rpcErr) throw rpcErr;
      const propertyId = Number(
        (woMeta as { target_property_id?: number | null } | null)?.target_property_id ?? 0,
      );
      const internetAction = String(
        (woMeta as { internet_action?: string | null } | null)?.internet_action ?? '',
      ).trim();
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
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  function placeLine(row: Pick<MyWorkOrderRow, 'apartment_number' | 'location_description'>) {
    const parts: string[] = [];
    // list_my_work_orders does not return property_id/section — number-only until API extends.
    if (row.apartment_number) {
      parts.push(
        formatPropertyIdentityFromList(properties, null, t, row.apartment_number),
      );
    }
    if (row.location_description) parts.push(row.location_description);
    return parts.length > 0 ? parts.join(' · ') : null;
  }

  function claimableAptLabel(row: ClaimableRequestRow) {
    return formatPropertyIdentityFromList(
      properties,
      row.property_id,
      t,
      row.apartment_number,
    );
  }

  function rowTimestamp(row: MyWorkOrderRow) {
    if (row.status === 'completed' && row.completed_at) {
      return formatOwnerDateTime(row.completed_at, locale);
    }
    if (row.scheduled_for) return formatOwnerDateTime(row.scheduled_for, locale);
    return formatOwnerDateTime(row.created_at, locale);
  }

  return (
    <div className="min-w-0 space-y-4">
      <p className="text-sm text-secondary">{t('admin.myTasksLead')}</p>
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      {completeId ? (
        <AdminCard className={adminFormPanelClass}>
          <h3 className="text-sm font-semibold text-foreground">{t('admin.woCompleteTitle')}</h3>
          <form onSubmit={handleComplete} className="mt-3 space-y-3">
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
                }}
              >
                {t('common.cancel')}
              </AdminSecondaryButton>
            </div>
          </form>
        </AdminCard>
      ) : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
        <SectionPanelTabs
          aria-label={t('admin.myTasks')}
          value={panelTab}
          onChange={(id) => setPanelTab(id as PanelTab)}
          items={panelTabs}
        />

        {panelTab === 'tasks' ? (
          <div className="space-y-4">
            {systemPool.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {t('admin.woAvailableTasks')}
                </h3>
                <div className="space-y-2">
                  {systemPool.map((row) => (
                    <div
                      key={row.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-border bg-surface-secondary/50 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{row.title}</p>
                        <p className="mt-0.5 text-xs text-muted">
                          {priorityLabel(row.priority)}
                          {row.apartment_number
                            ? ` · ${formatPropertyIdentityFromList(properties, null, t, row.apartment_number)}`
                            : ''}
                        </p>
                        {instructionsLine(row.instructions) ? (
                          <p className="mt-0.5 truncate text-xs text-secondary">
                            {instructionsLine(row.instructions)}
                          </p>
                        ) : null}
                      </div>
                      <AdminPrimaryButton
                        type="button"
                        disabled={busyId === `sys-${row.id}`}
                        onClick={() => void handleClaimSystem(row.id)}
                      >
                        {busyId === `sys-${row.id}`
                          ? t('common.saving')
                          : t('admin.woClaimSystem')}
                      </AdminPrimaryButton>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div
              role="tablist"
              aria-label={t('admin.status')}
              className="flex flex-wrap gap-2"
            >
              {statusTabs.map((tab) => {
                const active = statusTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusTab(tab.id)}
                    className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-accent text-white'
                        : 'border border-border bg-surface text-secondary hover:bg-hover'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {loading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : visibleTasks.length === 0 ? (
              <AdminEmptyState
                title={statusTab === 'all' ? t('admin.woMyEmpty') : t('admin.woEmptyFilter')}
              />
            ) : (
              <div className="space-y-2">
                {visibleTasks.map((row) => {
                  const open = expandedId === row.id;
                  const place = placeLine(row);
                  return (
                    <div
                      key={row.id}
                      className="overflow-hidden rounded-[12px] border border-border bg-surface"
                    >
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setExpandedId(open ? null : row.id)}
                        className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-hover/40"
                      >
                        <TaskStatusIcon status={row.status} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {row.title}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted">
                            {priorityLabel(row.priority)}
                            {place ? ` · ${place}` : ''}
                          </p>
                        </div>
                        <StatusBadge
                          label={statusLabel(row.status)}
                          tone={statusTone(row.status)}
                        />
                        <span className="hidden shrink-0 text-xs text-muted sm:inline">
                          {rowTimestamp(row)}
                        </span>
                        {open ? (
                          <ChevronUp
                            className="h-4 w-4 shrink-0 text-muted"
                            aria-hidden
                            strokeWidth={1.75}
                          />
                        ) : (
                          <ChevronDown
                            className="h-4 w-4 shrink-0 text-muted"
                            aria-hidden
                            strokeWidth={1.75}
                          />
                        )}
                      </button>

                      {open ? (
                        <div className="space-y-3 border-t border-border px-3 py-3">
                          <dl className="grid gap-2 text-sm sm:grid-cols-2">
                            <div className="sm:col-span-2">
                              <dt className="text-xs text-muted">{t('admin.woInstructions')}</dt>
                              <dd className="mt-0.5 whitespace-pre-wrap text-secondary">
                                {row.instructions?.trim() || '—'}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs text-muted">{t('admin.aptGroupObject')}</dt>
                              <dd className="mt-0.5 text-secondary">{place || '—'}</dd>
                            </div>
                            <div>
                              <dt className="text-xs text-muted">
                                {t('admin.woSourceRequestLabel')}
                              </dt>
                              <dd className="mt-0.5 text-secondary">
                                {row.request_id != null ? (
                                  <span className="text-accent">
                                    №{row.request_id}
                                    {row.request_subject ? ` · ${row.request_subject}` : ''}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </dd>
                            </div>
                            {row.requester_name || row.requester_phone ? (
                              <>
                                <div>
                                  <dt className="text-xs text-muted">{t('admin.woRequester')}</dt>
                                  <dd className="mt-0.5 text-secondary">
                                    {row.requester_name || '—'}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="text-xs text-muted">{t('admin.woPhone')}</dt>
                                  <dd className="mt-0.5 text-secondary">
                                    {row.requester_phone || '—'}
                                  </dd>
                                </div>
                              </>
                            ) : null}
                            {row.scheduled_for ? (
                              <div>
                                <dt className="text-xs text-muted">{t('admin.woSchedule')}</dt>
                                <dd className="mt-0.5 text-secondary">
                                  {formatOwnerDateTime(row.scheduled_for, locale)}
                                </dd>
                              </div>
                            ) : null}
                            {row.completed_at ? (
                              <div>
                                <dt className="text-xs text-muted">
                                  {t('admin.woCompletedAt')}
                                </dt>
                                <dd className="mt-0.5 text-secondary">
                                  {formatOwnerDateTime(row.completed_at, locale)}
                                </dd>
                              </div>
                            ) : null}
                            {row.completion_note ? (
                              <div className="sm:col-span-2">
                                <dt className="text-xs text-muted">
                                  {t('admin.woCompletionNote')}
                                </dt>
                                <dd className="mt-0.5 whitespace-pre-wrap text-secondary">
                                  {row.completion_note}
                                </dd>
                              </div>
                            ) : null}
                          </dl>

                          {row.status === 'open' || row.status === 'in_progress' ? (
                            <div className="flex flex-wrap gap-2">
                              {row.status === 'open' ? (
                                <AdminPrimaryButton
                                  type="button"
                                  disabled={busyId === row.id}
                                  onClick={() => void handleStart(row.id)}
                                >
                                  {t('admin.woStart')}
                                </AdminPrimaryButton>
                              ) : null}
                              {row.status === 'in_progress' ? (
                                <AdminPrimaryButton
                                  type="button"
                                  disabled={busyId === row.id}
                                  onClick={() => {
                                    setCompleteId(row.id);
                                    setCompletionNote('');
                                  }}
                                >
                                  {t('admin.woComplete')}
                                </AdminPrimaryButton>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted">{t('admin.availableRequestsLead')}</p>
            {loading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : !canSelfClaim || claimable.length === 0 ? (
              <AdminEmptyState title={t('admin.availableRequestsEmpty')} />
            ) : (
              <div className="space-y-2">
                {claimable.map((row) => (
                  <div
                    key={row.request_id}
                    className="space-y-3 rounded-[12px] border border-border bg-surface px-3 py-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">
                          #{row.request_id}
                          {row.subject ? ` · ${row.subject}` : ''}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          {row.category ? labelCategory(row.category, t) : '—'}
                          {row.priority ? ` · ${labelPriority(row.priority, t)}` : ''}
                          {row.property_id || row.apartment_number
                            ? ` · ${claimableAptLabel(row)}`
                            : ''}
                        </p>
                      </div>
                      <p className="text-xs text-muted">
                        {formatOwnerDateTime(row.created_at, locale)}
                      </p>
                    </div>
                    {row.description ? (
                      <p className="whitespace-pre-wrap text-sm text-secondary">
                        {row.description}
                      </p>
                    ) : null}
                    <dl className="grid gap-1 text-sm text-secondary sm:grid-cols-2">
                      <div>
                        <dt className="text-xs text-muted">{t('admin.woRequester')}</dt>
                        <dd>{row.owner_name || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">{t('admin.woPhone')}</dt>
                        <dd>{row.owner_phone || '—'}</dd>
                      </div>
                    </dl>
                    <AdminPrimaryButton
                      type="button"
                      disabled={busyId === `claim-${row.request_id}`}
                      onClick={() => void handleClaim(row.request_id)}
                    >
                      {busyId === `claim-${row.request_id}`
                        ? t('common.saving')
                        : t('admin.woTakeIntoWork')}
                    </AdminPrimaryButton>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

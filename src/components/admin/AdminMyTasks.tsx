'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CheckCircle2, CircleDot, Clock } from 'lucide-react';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { labelCategory, labelPriority } from '@/i18n/labels';
import { formatOwnerDate, formatOwnerDateTime } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { ownerVisibleError } from '@/lib/ownerError';
import {
  workOrderClaimErrorKey,
  type ClaimableRequestRow,
  type MyWorkOrderRow,
} from '@/lib/workOrders';
import type { ClaimableSystemWorkOrder } from '@/lib/internet';
import type { ClaimableCleaningOrder } from '@/lib/cleaning';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminCardClass,
  adminFieldClass,
  adminFormPanelClass,
} from '@/components/admin/AdminUi';
import { AdminModal } from '@/components/admin/AdminModal';
import { StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { AppFilePicker } from '@/components/ui/AppFilePicker';
import { SignedStorageImage, SignedStorageLink } from '@/components/SignedStorageMedia';
import {
  formatPropertyIdentityFromList,
  type PropertyIdentityFields,
} from '@/lib/propertyIdentity';
import {
  EXPENSE_RECEIPTS_BUCKET,
  expensePendingReceiptPath,
  uploadPrivateFile,
} from '@/lib/privateMedia';
import { formatEur } from '@/lib/utilities';

function statusTone(status: string): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (status === 'open') return 'warning';
  if (status === 'in_progress') return 'info';
  if (status === 'completed') return 'success';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

type PanelTab = 'tasks' | 'requests';
type StatusTab = 'active' | 'completed' | 'all';

function TaskStatusIcon({ status, compact = false }: { status: string; compact?: boolean }) {
  const box = compact
    ? 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full'
    : 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full';
  const icon = compact ? 'h-3.5 w-3.5' : 'h-4 w-4';
  if (status === 'completed') {
    return (
      <span className={`${box} bg-success-bg text-success`}>
        <CheckCircle2 className={icon} aria-hidden strokeWidth={1.75} />
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className={`${box} bg-accent-bg text-accent`}>
        <Clock className={icon} aria-hidden strokeWidth={1.75} />
      </span>
    );
  }
  return (
    <span className={`${box} bg-surface-secondary text-secondary`}>
      <CircleDot className={icon} aria-hidden strokeWidth={1.75} />
    </span>
  );
}

export function AdminMyTasks({
  supabase,
  locale,
  properties = [],
  initialExpandedId = null,
  initialPanel = null,
  initialFilter = null,
  onAddExpense: _onAddExpense,
  /** Field cabinets only. Complex admin sees new resident requests in «Заявки». */
  showAvailablePool = true,
  /** Standalone «Доступные заявки» menu: pool only, no assigned-tasks tabs. */
  poolOnly = false,
  /** After a successful claim from the pool section — open «Мои задачи». */
  onClaimedNavigateToTasks,
  /** Display name of the signed-in staff (shown as исполнитель on task cards). */
  selfAssigneeName = null,
}: {
  supabase: SupabaseClient<Database>;
  locale: string;
  /** Optional Book properties for unambiguous apt labels (claimable requests). */
  properties?: PropertyIdentityFields[];
  /** Deep-link from overview: expand this assigned task when the section opens. */
  initialExpandedId?: string | null;
  /** Deep-link: open «available requests» panel. */
  initialPanel?: 'tasks' | 'requests' | null;
  /** Deep-link filter from overview cards. */
  initialFilter?: 'in_progress' | 'attention' | string | null;
  /** Open shared «Мои расходы» form with this work order preselected. */
  onAddExpense?: (workOrderId: string) => void;
  showAvailablePool?: boolean;
  poolOnly?: boolean;
  onClaimedNavigateToTasks?: () => void;
  selfAssigneeName?: string | null;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<MyWorkOrderRow[]>([]);
  const [claimable, setClaimable] = useState<ClaimableRequestRow[]>([]);
  const [systemPool, setSystemPool] = useState<ClaimableSystemWorkOrder[]>([]);
  const [cleaningPool, setCleaningPool] = useState<ClaimableCleaningOrder[]>([]);
  const [canSelfClaim, setCanSelfClaim] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [completeId, setCompleteId] = useState<string | null>(null);
  const [completionNote, setCompletionNote] = useState('');
  const [laborCost, setLaborCost] = useState('0');
  const [panelTab, setPanelTab] = useState<PanelTab>(
    poolOnly || (showAvailablePool && initialPanel === 'requests') ? 'requests' : 'tasks',
  );
  const [statusTab, setStatusTab] = useState<StatusTab>('active');
  const [listFilter, setListFilter] = useState<string | null>(initialFilter ?? null);
  const [expandedId, setExpandedId] = useState<string | null>(initialExpandedId);
  /** Work order id for «Добавить расход» popup. */
  const [expenseModalWoId, setExpenseModalWoId] = useState<string | null>(null);
  const autoPanelDone = useRef(false);
  const completeFormRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (!completeId) return;
    completeFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [completeId]);

  useEffect(() => {
    if (poolOnly) {
      setPanelTab('requests');
      return;
    }
    if (!showAvailablePool) {
      setPanelTab('tasks');
      return;
    }
    if (initialPanel === 'requests') setPanelTab('requests');
    else if (initialPanel === 'tasks') setPanelTab('tasks');
    else if (initialPanel == null) {
      // Nav into section without panel= — show assigned tasks, not a leftover pool tab.
      setPanelTab('tasks');
    }
  }, [initialPanel, showAvailablePool, poolOnly]);

  useEffect(() => {
    setListFilter(initialFilter ?? null);
    if (poolOnly) return;
    if (initialFilter === 'in_progress' || initialFilter === 'attention') {
      setPanelTab('tasks');
      setStatusTab('active');
    }
  }, [initialFilter, poolOnly]);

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

      if (showAvailablePool && selfClaim) {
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

      if (showAvailablePool) {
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

        const cleaningRes = await supabase.rpc('list_claimable_cleaning_orders');
        if (cleaningRes.error) {
          if (
            !isMissingRelation(cleaningRes.error, 'list_claimable_cleaning_orders') &&
            !/not allowed/i.test(cleaningRes.error.message ?? '')
          ) {
            throw cleaningRes.error;
          }
          setCleaningPool([]);
        } else {
          setCleaningPool(
            ((cleaningRes.data as ClaimableCleaningOrder[] | null) ?? []).map((r) => ({
              ...r,
              id: String(r.id),
            })),
          );
        }
      } else {
        setSystemPool([]);
        setCleaningPool([]);
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
      // Keep already-loaded assigned tasks — a claimable-pool failure must not blank the list.
      setClaimable([]);
      setSystemPool([]);
      setCleaningPool([]);
    } finally {
      setLoading(false);
    }
  }, [showAvailablePool, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!initialExpandedId) return;
    setPanelTab('tasks');
    setStatusTab('active');
    setExpandedId(initialExpandedId);
  }, [initialExpandedId]);

  // Prefer assigned tasks when the engineer already has active work.
  // Only auto-open the in-section pool tab when the assigned list is empty
  // (legacy combined view). Standalone pool menu always stays on requests.
  useEffect(() => {
    if (loading || autoPanelDone.current) return;
    if (poolOnly) {
      setPanelTab('requests');
      autoPanelDone.current = true;
      return;
    }
    if (!showAvailablePool) {
      setPanelTab('tasks');
      autoPanelDone.current = true;
      return;
    }
    if (initialPanel === 'tasks' || initialPanel === 'requests') {
      autoPanelDone.current = true;
      return;
    }
    if (initialFilter === 'in_progress' || initialFilter === 'attention' || initialExpandedId) {
      setPanelTab('tasks');
      autoPanelDone.current = true;
      return;
    }
    const activeAssigned = rows.filter(
      (r) => r.status === 'open' || r.status === 'in_progress',
    ).length;
    const poolCount =
      (canSelfClaim ? claimable.length : 0) + systemPool.length + cleaningPool.length;
    if (activeAssigned > 0) {
      setPanelTab('tasks');
    } else if (poolCount > 0) {
      setPanelTab('requests');
    } else {
      setPanelTab('tasks');
    }
    autoPanelDone.current = true;
  }, [
    loading,
    poolOnly,
    showAvailablePool,
    canSelfClaim,
    rows,
    claimable.length,
    systemPool.length,
    cleaningPool.length,
    initialPanel,
    initialFilter,
    initialExpandedId,
  ]);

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
    let list = rows;
    if (statusTab === 'completed') list = rows.filter((r) => r.status === 'completed');
    else if (statusTab !== 'all') list = rows.filter((r) => r.status === 'open' || r.status === 'in_progress');

    if (listFilter === 'in_progress') {
      list = list.filter((r) => r.status === 'in_progress');
    } else if (listFilter === 'attention') {
      const startToday = new Date();
      startToday.setHours(0, 0, 0, 0);
      const soon = startToday.getTime() + 2 * 24 * 60 * 60 * 1000;
      list = list.filter((r) => {
        if (r.status !== 'open' && r.status !== 'in_progress') return false;
        if (r.priority === 'high') return true;
        // Unscheduled active work still needs attention (do not hide in_progress).
        if (!r.scheduled_for) return true;
        const due = new Date(r.scheduled_for).getTime();
        if (Number.isNaN(due)) return true;
        return due < soon;
      });
    }
    return list;
  }, [rows, statusTab, listFilter]);

  // Stale overview deep-link filter must not leave an empty list while actives exist.
  useEffect(() => {
    if (loading || !listFilter) return;
    if (visibleTasks.length > 0) return;
    const hasActive = rows.some((r) => r.status === 'open' || r.status === 'in_progress');
    if (hasActive) setListFilter(null);
  }, [loading, listFilter, visibleTasks.length, rows]);

  const myActiveCount = useMemo(
    () => rows.filter((r) => r.status === 'open' || r.status === 'in_progress').length,
    [rows],
  );
  const myCompletedCount = useMemo(
    () => rows.filter((r) => r.status === 'completed').length,
    [rows],
  );
  const statusPanelTabs = useMemo(
    () => [
      {
        id: 'active' as const,
        label: t('admin.woTabActive'),
        count: myActiveCount > 0 ? myActiveCount : undefined,
      },
      {
        id: 'completed' as const,
        label: t('admin.woTabCompleted'),
        count: myCompletedCount > 0 ? myCompletedCount : undefined,
      },
      {
        id: 'all' as const,
        label: t('admin.woTabAll'),
        count: rows.length > 0 ? rows.length : undefined,
      },
    ],
    [t, myActiveCount, myCompletedCount, rows.length],
  );
  const availablePoolCount =
    (canSelfClaim ? claimable.length : 0) + systemPool.length + cleaningPool.length;

  const panelTabs = useMemo(() => {
    if (poolOnly) return [];
    const tabs: Array<{ id: PanelTab; label: string; count?: number }> = [
      {
        id: 'tasks',
        label: t('admin.myTasks'),
        count: myActiveCount > 0 ? myActiveCount : undefined,
      },
    ];
    if (showAvailablePool) {
      tabs.push({
        id: 'requests',
        label: t('admin.availableRequests'),
        count: availablePoolCount > 0 ? availablePoolCount : undefined,
      });
    }
    return tabs;
  }, [t, myActiveCount, availablePoolCount, showAvailablePool, poolOnly]);

  function afterClaimSuccess(workOrderId?: string | null) {
    if (onClaimedNavigateToTasks) {
      onClaimedNavigateToTasks();
      return;
    }
    setPanelTab('tasks');
    setStatusTab('active');
    if (workOrderId) setExpandedId(workOrderId);
  }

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
      afterClaimSuccess();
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
      afterClaimSuccess(workOrderId);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function handleClaimCleaning(orderId: string) {
    setError(null);
    setBusyId(`clean-${orderId}`);
    try {
      const { data, error: rpcErr } = await supabase.rpc('claim_cleaning_order', {
        p_order_id: orderId,
      });
      if (rpcErr) throw rpcErr;
      const woId = data && typeof data === 'object' ? (data as { work_order_id?: string | null }).work_order_id : null;
      await load();
      afterClaimSuccess(woId ? String(woId) : null);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  function resetCompleteForm() {
    setCompleteId(null);
    setCompletionNote('');
    setLaborCost('0');
  }

  function openTaskDetail(row: MyWorkOrderRow) {
    setExpandedId(row.id);
    resetCompleteForm();
  }

  function closeTaskDetail() {
    setExpandedId(null);
    resetCompleteForm();
  }

  /** Open complete form in task popup; auto-start if the WO is still `open`. */
  async function beginComplete(row: MyWorkOrderRow) {
    setError(null);
    setExpandedId(row.id);
    if (row.status === 'open') {
      setBusyId(row.id);
      try {
        const { error: rpcErr } = await supabase.rpc('start_work_order', {
          p_work_order_id: row.id,
        });
        if (rpcErr) throw rpcErr;
        await load();
      } catch (e: unknown) {
        setError(ownerVisibleError(e, t('admin.errGeneric')));
        setBusyId(null);
        return;
      } finally {
        setBusyId(null);
      }
    }
    setCompleteId(row.id);
    setCompletionNote('');
    setLaborCost('0');
  }

  function openExpenseModal(workOrderId: string) {
    setExpenseModalWoId(workOrderId);
  }

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    if (!completeId) return;
    const labor = Number(String(laborCost).replace(',', '.'));
    if (!Number.isFinite(labor) || labor < 0) {
      setError(t('admin.woLaborCostRequired'));
      return;
    }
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
        p_labor_cost_eur: labor,
      });
      if (rpcErr) {
        const raw = rpcErr.message || '';
        if (/labor cost required/i.test(raw)) setError(t('admin.woLaborCostRequired'));
        else throw rpcErr;
        return;
      }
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
      resetCompleteForm();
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

  const showPoolPanel = poolOnly || (showAvailablePool && panelTab === 'requests');
  const showTasksPanel = !poolOnly && (!showAvailablePool || panelTab === 'tasks');
  const detailRow = useMemo(
    () => (expandedId ? rows.find((r) => r.id === expandedId) ?? null : null),
    [expandedId, rows],
  );
  const expenseModalTask = useMemo(
    () => (expenseModalWoId ? rows.find((r) => r.id === expenseModalWoId) ?? null : null),
    [expenseModalWoId, rows],
  );

  return (
    <div className="min-w-0 space-y-4">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      {showTasksPanel ? (
        <SectionPanelTabs
          aria-label={t('admin.status')}
          value={statusTab}
          onChange={(id) => {
            setListFilter(null);
            setStatusTab(id as StatusTab);
          }}
          items={statusPanelTabs}
        />
      ) : null}

      {!poolOnly && showAvailablePool ? (
        <SectionPanelTabs
          aria-label={t('admin.myTasks')}
          value={panelTab}
          onChange={(id) => setPanelTab(id as PanelTab)}
          items={panelTabs}
        />
      ) : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
        {showTasksPanel ? (
          <div className="space-y-4">
            {showAvailablePool && availablePoolCount > 0 ? (
              <button
                type="button"
                onClick={() => setPanelTab('requests')}
                className="flex w-full items-center justify-between gap-2 rounded-[12px] border border-warning/40 bg-warning/10 px-3 py-2.5 text-left text-sm text-foreground hover:bg-warning/15"
              >
                <span>
                  {t('admin.overviewAvailableClaim')}: {availablePoolCount}
                </span>
                <span className="text-xs font-semibold text-accent">
                  {t('admin.availableRequests')} →
                </span>
              </button>
            ) : null}

            {loading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : visibleTasks.length === 0 ? (
              <AdminEmptyState
                title={statusTab === 'all' ? t('admin.woMyEmpty') : t('admin.woEmptyFilter')}
              />
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {visibleTasks.map((row) => {
                  const place = placeLine(row);
                  const instrPreview = String(row.instructions ?? '')
                    .replace(/\s+/g, ' ')
                    .trim();
                  const canAct = row.status === 'open' || row.status === 'in_progress';
                  return (
                    <div
                      key={row.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openTaskDetail(row)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openTaskDetail(row);
                        }
                      }}
                      className="cursor-pointer overflow-hidden rounded-[12px] border border-border bg-surface transition-colors hover:border-accent/40 hover:bg-hover/40"
                    >
                      <div className="flex gap-2 p-2.5">
                        {row.request_photo_url ? (
                          <SignedStorageImage
                            stored={row.request_photo_url}
                            alt=""
                            className="h-14 w-14 shrink-0 rounded-lg border border-border object-cover"
                          />
                        ) : (
                          <div className="shrink-0">
                            <TaskStatusIcon status={row.status} compact />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start gap-1.5">
                            <p className="min-w-0 flex-1 line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                              {row.title}
                            </p>
                            <StatusBadge
                              label={statusLabel(row.status)}
                              tone={statusTone(row.status)}
                            />
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-muted">
                            {priorityLabel(row.priority)}
                            {place ? ` · ${place}` : ''}
                            {row.requester_phone ? ` · ${row.requester_phone}` : ''}
                          </p>
                          {instrPreview ? (
                            <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-secondary">
                              {instrPreview}
                            </p>
                          ) : null}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] tabular-nums text-muted">
                              {rowTimestamp(row)}
                            </span>
                            {row.request_id != null ? (
                              <span className="text-[11px] text-accent">№{row.request_id}</span>
                            ) : null}
                            <div
                              className="ml-auto flex flex-wrap items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => e.stopPropagation()}
                            >
                              {canAct ? (
                                <AdminSecondaryButton
                                  type="button"
                                  className="!min-h-8 !px-2.5 !py-1 !text-xs"
                                  onClick={() => openExpenseModal(row.id)}
                                >
                                  {t('admin.woExpenseOpenForm')}
                                </AdminSecondaryButton>
                              ) : null}
                              {canAct ? (
                                <AdminPrimaryButton
                                  type="button"
                                  className="!min-h-8 !px-2.5 !py-1 !text-xs"
                                  disabled={busyId === row.id}
                                  onClick={() => void beginComplete(row)}
                                >
                                  {t('admin.woComplete')}
                                </AdminPrimaryButton>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {loading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : availablePoolCount === 0 ? (
              !canSelfClaim && systemPool.length === 0 && cleaningPool.length === 0 ? (
                <AdminEmptyState
                  title={t('admin.woClaimNoPermission')}
                  text={t('admin.availableRequestsLead')}
                />
              ) : (
                <AdminEmptyState title={t('admin.availableRequestsEmpty')} />
              )
            ) : (
              <div className="space-y-4">
                {systemPool.length > 0 ? (
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-foreground">
                      {t('admin.woAvailableTasks')}
                    </h3>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {systemPool.map((row) => (
                        <div
                          key={row.id}
                          className="overflow-hidden rounded-[12px] border border-border bg-surface"
                        >
                          <div className="flex gap-2 p-2.5">
                            <div className="shrink-0">
                              <TaskStatusIcon status="open" compact />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                                {row.title}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-muted">
                                {priorityLabel(row.priority)}
                                {row.apartment_number
                                  ? ` · ${formatPropertyIdentityFromList(properties, null, t, row.apartment_number)}`
                                  : ''}
                              </p>
                              {instructionsLine(row.instructions) ? (
                                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-secondary">
                                  {instructionsLine(row.instructions)}
                                </p>
                              ) : null}
                              <div className="mt-1.5 flex justify-end">
                                <AdminPrimaryButton
                                  type="button"
                                  className="!min-h-8 !px-2.5 !py-1 !text-xs"
                                  disabled={busyId === `sys-${row.id}`}
                                  onClick={() => void handleClaimSystem(row.id)}
                                >
                                  {busyId === `sys-${row.id}`
                                    ? t('common.saving')
                                    : t('admin.woClaimSystem')}
                                </AdminPrimaryButton>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {cleaningPool.length > 0 ? (
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-foreground">
                      {t('admin.cleaning')}
                    </h3>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {cleaningPool.map((row) => (
                        <div
                          key={row.id}
                          className="overflow-hidden rounded-[12px] border border-border bg-surface"
                        >
                          <div className="flex gap-2 p-2.5">
                            <div className="shrink-0">
                              <TaskStatusIcon status="open" compact />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                                {t(`admin.cleanKind_${row.service_kind}` as 'admin.cleanKind_standard')}
                                {row.apartment_number
                                  ? ` · ${formatPropertyIdentityFromList(properties, row.property_id, t, row.apartment_number)}`
                                  : ''}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-muted">
                                {row.preferred_date
                                  ? formatOwnerDate(row.preferred_date, locale)
                                  : t('admin.cleanPreferredDate')}
                                {' · '}
                                {t(`admin.cleanSlot_${row.time_slot}` as 'admin.cleanSlot_any')}
                              </p>
                              {row.note ? (
                                <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-secondary">
                                  {row.note}
                                </p>
                              ) : null}
                              <div className="mt-1.5 flex justify-end">
                                <AdminPrimaryButton
                                  type="button"
                                  className="!min-h-8 !px-2.5 !py-1 !text-xs"
                                  disabled={busyId === `clean-${row.id}`}
                                  onClick={() => void handleClaimCleaning(row.id)}
                                >
                                  {busyId === `clean-${row.id}`
                                    ? t('common.saving')
                                    : t('admin.cleanClaim')}
                                </AdminPrimaryButton>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {canSelfClaim && claimable.length > 0 ? (
                  <div className="space-y-2">
                    {systemPool.length > 0 || cleaningPool.length > 0 ? (
                      <h3 className="text-sm font-semibold text-foreground">
                        {t('admin.availableRequests')}
                      </h3>
                    ) : null}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {claimable.map((row) => {
                        const descPreview = String(row.description ?? '')
                          .replace(/\s+/g, ' ')
                          .trim();
                        return (
                          <div
                            key={row.request_id}
                            className="overflow-hidden rounded-[12px] border border-border bg-surface"
                          >
                            <div className="flex gap-2 p-2.5">
                              {row.photo_url ? (
                                <SignedStorageImage
                                  stored={row.photo_url}
                                  alt=""
                                  className="h-14 w-14 shrink-0 rounded-lg border border-border object-cover"
                                />
                              ) : (
                                <div className="shrink-0">
                                  <TaskStatusIcon status="open" compact />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-start gap-1.5">
                                  <p className="min-w-0 flex-1 line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                                    {row.subject?.trim() || `#${row.request_id}`}
                                  </p>
                                  <span className="shrink-0 text-[11px] text-accent">
                                    №{row.request_id}
                                  </span>
                                </div>
                                <p className="mt-0.5 truncate text-[11px] text-muted">
                                  {row.category ? labelCategory(row.category, t) : '—'}
                                  {row.priority ? ` · ${labelPriority(row.priority, t)}` : ''}
                                  {row.property_id || row.apartment_number
                                    ? ` · ${claimableAptLabel(row)}`
                                    : ''}
                                  {row.owner_phone ? ` · ${row.owner_phone}` : ''}
                                </p>
                                {descPreview ? (
                                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-secondary">
                                    {descPreview}
                                  </p>
                                ) : null}
                                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                  <span className="text-[11px] tabular-nums text-muted">
                                    {formatOwnerDateTime(row.created_at, locale)}
                                  </span>
                                  <div className="ml-auto">
                                    <AdminPrimaryButton
                                      type="button"
                                      className="!min-h-8 !px-2.5 !py-1 !text-xs"
                                      disabled={busyId === `claim-${row.request_id}`}
                                      onClick={() => void handleClaim(row.request_id)}
                                    >
                                      {busyId === `claim-${row.request_id}`
                                        ? t('common.saving')
                                        : t('admin.woTakeIntoWork')}
                                    </AdminPrimaryButton>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        )}
      </section>

      <AdminModal
        open={detailRow != null}
        size="lg"
        title={detailRow?.title || t('admin.myTasks')}
        titleMeta={
          detailRow
            ? [
                statusLabel(detailRow.status),
                priorityLabel(detailRow.priority),
                placeLine(detailRow) || null,
              ]
                .filter(Boolean)
                .join(' · ')
            : null
        }
        closeLabel={t('common.close')}
        onClose={closeTaskDetail}
        onRequestClose={closeTaskDetail}
        entityKey={detailRow ? `wo-detail-${detailRow.id}` : 'wo-detail'}
        footer={
          detailRow &&
          (detailRow.status === 'open' || detailRow.status === 'in_progress') ? (
            <div className="flex flex-wrap justify-end gap-2">
              <AdminSecondaryButton
                type="button"
                onClick={() => openExpenseModal(detailRow.id)}
              >
                {t('admin.woExpenseOpenForm')}
              </AdminSecondaryButton>
              {completeId !== detailRow.id ? (
                <AdminPrimaryButton
                  type="button"
                  disabled={busyId === detailRow.id}
                  onClick={() => void beginComplete(detailRow)}
                >
                  {t('admin.woComplete')}
                </AdminPrimaryButton>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {detailRow ? (
          <div className="space-y-3">
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className="text-xs text-muted">{t('admin.woInstructions')}</dt>
                <dd className="mt-0.5 whitespace-pre-wrap text-secondary">
                  {detailRow.instructions?.trim() || '—'}
                </dd>
              </div>
              {detailRow.request_photo_url ? (
                <div className="sm:col-span-2 space-y-1.5">
                  <dt className="text-xs text-muted">{t('admin.reqPhoto')}</dt>
                  <dd>
                    <SignedStorageImage
                      stored={detailRow.request_photo_url}
                      alt={t('admin.reqPhoto')}
                      className="max-h-56 w-auto max-w-full rounded-lg border border-border object-contain"
                    />
                    <SignedStorageLink
                      stored={detailRow.request_photo_url}
                      className="mt-1 inline-block text-sm text-accent hover:underline"
                    >
                      {t('account.viewPhoto')}
                    </SignedStorageLink>
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-xs text-muted">{t('admin.aptGroupObject')}</dt>
                <dd className="mt-0.5 text-secondary">{placeLine(detailRow) || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('admin.woSourceRequestLabel')}</dt>
                <dd className="mt-0.5 text-secondary">
                  {detailRow.request_id != null ? (
                    <span className="text-accent">
                      №{detailRow.request_id}
                      {detailRow.request_subject ? ` · ${detailRow.request_subject}` : ''}
                    </span>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              {detailRow.requester_name || detailRow.requester_phone ? (
                <>
                  <div>
                    <dt className="text-xs text-muted">{t('admin.woRequester')}</dt>
                    <dd className="mt-0.5 text-secondary">{detailRow.requester_name || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('admin.woPhone')}</dt>
                    <dd className="mt-0.5 text-secondary">{detailRow.requester_phone || '—'}</dd>
                  </div>
                </>
              ) : null}
              {detailRow.scheduled_for ? (
                <div>
                  <dt className="text-xs text-muted">{t('admin.woSchedule')}</dt>
                  <dd className="mt-0.5 text-secondary">
                    {formatOwnerDateTime(detailRow.scheduled_for, locale)}
                  </dd>
                </div>
              ) : null}
              {detailRow.completed_at ? (
                <div>
                  <dt className="text-xs text-muted">{t('admin.woCompletedAt')}</dt>
                  <dd className="mt-0.5 text-secondary">
                    {formatOwnerDateTime(detailRow.completed_at, locale)}
                  </dd>
                </div>
              ) : null}
              {detailRow.labor_cost_eur != null ? (
                <div>
                  <dt className="text-xs text-muted">{t('admin.woLaborCost')}</dt>
                  <dd className="mt-0.5 text-secondary tabular-nums">
                    {formatEur(Number(detailRow.labor_cost_eur))}
                  </dd>
                </div>
              ) : null}
              {detailRow.completion_note ? (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted">{t('admin.woCompletionNote')}</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-secondary">
                    {detailRow.completion_note}
                  </dd>
                </div>
              ) : null}
            </dl>

            {completeId === detailRow.id ? (
              <form
                ref={completeFormRef}
                onSubmit={handleComplete}
                className={`${adminFormPanelClass} space-y-3`}
              >
                <h3 className="text-sm font-semibold text-foreground">
                  {t('admin.woCompleteTitle')}
                </h3>
                <label className="grid gap-1 text-sm text-secondary">
                  {t('admin.woLaborCost')}
                  <input
                    className={adminFieldClass}
                    inputMode="decimal"
                    value={laborCost}
                    onChange={(e) => setLaborCost(e.target.value)}
                    placeholder="0"
                    required
                    autoFocus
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
                  <AdminSecondaryButton type="button" onClick={resetCompleteForm}>
                    {t('common.cancel')}
                  </AdminSecondaryButton>
                </div>
              </form>
            ) : null}
          </div>
        ) : null}
      </AdminModal>

      <AdminModal
        open={expenseModalWoId != null}
        size="lg"
        title={t('admin.woExpenseTitle')}
        titleMeta={expenseModalTask?.title || null}
        closeLabel={t('common.close')}
        onClose={() => setExpenseModalWoId(null)}
        onRequestClose={() => setExpenseModalWoId(null)}
        entityKey={expenseModalWoId ? `wo-exp-${expenseModalWoId}` : 'wo-exp'}
      >
        {expenseModalWoId ? (
          <WorkOrderExpenseForm
            key={expenseModalWoId}
            supabase={supabase}
            workOrderId={expenseModalWoId}
            embedded
            onDone={() => {
              setExpenseModalWoId(null);
              void load();
            }}
          />
        ) : null}
      </AdminModal>
    </div>
  );
}

function WorkOrderExpenseForm({
  supabase,
  workOrderId,
  onDone,
  embedded = false,
}: {
  supabase: SupabaseClient<Database>;
  workOrderId: string;
  onDone: () => void;
  embedded?: boolean;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expenseKind, setExpenseKind] = useState<'client' | 'complex' | ''>('');
  const [files, setFiles] = useState<File[]>([]);
  const [receiptAbsent, setReceiptAbsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receiptFieldError, setReceiptFieldError] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const errorAlertRef = useRef<HTMLDivElement | null>(null);
  const receiptSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!error) return;
    const target = receiptFieldError
      ? receiptSectionRef.current ?? errorAlertRef.current
      : errorAlertRef.current;
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error, receiptFieldError]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setReceiptFieldError(false);
    setOk(null);
    const amt = Number(String(amount).replace(',', '.'));
    if (!title.trim() || !Number.isFinite(amt) || amt <= 0) {
      setError(t('admin.errGeneric'));
      return;
    }
    if (expenseKind !== 'client' && expenseKind !== 'complex') {
      setError(t('admin.engExpNeedKind'));
      return;
    }
    if (!receiptAbsent && files.length < 1) {
      setReceiptFieldError(true);
      setError(t('admin.woExpenseNeedReceipt'));
      return;
    }
    setBusy(true);
    const uploaded: string[] = [];
    try {
      if (!receiptAbsent) {
        for (const file of files.slice(0, 3)) {
          const path = expensePendingReceiptPath(file.name);
          uploaded.push(await uploadPrivateFile(supabase, EXPENSE_RECEIPTS_BUCKET, path, file));
        }
      }
      const { error: rpcErr } = await supabase.rpc('engineer_submit_work_order_expense', {
        p_work_order_id: workOrderId,
        p_expense_date: expenseDate,
        p_amount: amt,
        p_title: title.trim(),
        p_photo_urls: receiptAbsent ? [] : uploaded,
        p_receipt_absent: receiptAbsent,
        p_expense_kind: expenseKind,
      } as never);
      if (rpcErr) throw rpcErr;
      setTitle('');
      setAmount('');
      setExpenseKind('');
      setFiles([]);
      setReceiptAbsent(false);
      setOk(t('admin.woExpenseOk'));
      onDone();
    } catch (err: unknown) {
      if (uploaded.length > 0) {
        await supabase.storage.from(EXPENSE_RECEIPTS_BUCKET).remove(uploaded).catch(() => undefined);
      }
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className={embedded ? 'space-y-3' : `${adminFormPanelClass} space-y-3`}
    >
      {!embedded ? (
        <div>
          <p className="text-sm font-semibold text-foreground">{t('admin.woExpenseTitle')}</p>
          <p className="mt-1 text-xs text-muted">{t('admin.woExpenseLead')}</p>
        </div>
      ) : (
        <p className="text-xs text-muted">{t('admin.woExpenseLead')}</p>
      )}
      {ok ? <AdminInlineAlert tone="success">{ok}</AdminInlineAlert> : null}
      <label className="block space-y-1 text-sm">
        <span className="text-muted">{t('admin.expTitlePh')}</span>
        <input
          className={adminFieldClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          required
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="text-muted">{t('admin.engExpKind')}</span>
        <select
          className={adminFieldClass}
          value={expenseKind}
          onChange={(e) => setExpenseKind(e.target.value as 'client' | 'complex' | '')}
          required
        >
          <option value="">{t('admin.engExpKindPick')}</option>
          <option value="client">{t('admin.engExpKindClient')}</option>
          <option value="complex">{t('admin.engExpKindComplex')}</option>
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm">
          <span className="text-muted">{t('admin.woExpenseAmount')}</span>
          <input
            className={adminFieldClass}
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="text-muted">{t('admin.expOpeningTransition')}</span>
          <input
            type="date"
            className={adminFieldClass}
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            required
          />
        </label>
      </div>
      <div
        ref={receiptSectionRef}
        className={`space-y-3 rounded-md ${receiptFieldError ? 'ring-2 ring-danger/40 p-2' : ''}`}
      >
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={receiptAbsent}
            onChange={(e) => {
              setReceiptAbsent(e.target.checked);
              setReceiptFieldError(false);
              if (e.target.checked) setFiles([]);
            }}
          />
          <span>
            <span className="font-medium text-foreground">{t('admin.engExpReceiptAbsent')}</span>
            <span className="mt-0.5 block text-xs text-muted">{t('admin.engExpReceiptAbsentHint')}</span>
          </span>
        </label>
        {!receiptAbsent ? (
          <div className="space-y-1 text-sm">
            <AppFilePicker
              label={t('admin.woExpenseReceipt')}
              files={files}
              onChange={(next) => {
                setFiles(next);
                setReceiptFieldError(false);
              }}
              accept="image/*,.pdf"
              multiple
            />
          </div>
        ) : null}
      </div>
      {error ? (
        <div ref={errorAlertRef}>
          <AdminInlineAlert tone="danger">{error}</AdminInlineAlert>
        </div>
      ) : null}
      <div className="sticky bottom-0 flex justify-end bg-surface/95 py-1">
        <AdminPrimaryButton type="submit" disabled={busy}>
          {busy ? t('common.saving') : t('admin.woExpenseSubmit')}
        </AdminPrimaryButton>
      </div>
    </form>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Plus } from 'lucide-react';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { labelCategory, labelStaffRole } from '@/i18n/labels';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { ownerVisibleError } from '@/lib/ownerError';
import {
  isAssignableWorkRole,
  isWorkOrderPriority,
  workOrderClaimErrorKey,
  type RequestWorkOrderContext,
  type WorkOrderAdminRow,
  type WorkOrderPriority,
} from '@/lib/workOrders';
import {
  AdminCard,
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminBtnTertiaryClass,
  adminCardClass,
  adminFieldClass,
  adminFormPanelClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { ApartmentCombobox, type ApartmentOption } from '@/components/admin/ApartmentCombobox';
import { StatusBadge } from '@/components/account/ownerUi';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { formatPropertyIdentityFromList } from '@/lib/propertyIdentity';
import { localizeWorkOrderCleaningInstructions } from '@/lib/cleaningInstructions';

type PropertyOption = ApartmentOption;

type StaffOption = {
  id: number;
  name: string;
  role: string;
  active: boolean | null;
};

function statusTone(status: string): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (status === 'open') return 'warning';
  if (status === 'in_progress') return 'info';
  if (status === 'completed') return 'success';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

function SourceContextBlock({
  ctx,
  locale,
  apartmentLabel,
}: {
  ctx: {
    request_id: number;
    request_subject?: string | null;
    requester_name?: string | null;
    requester_phone?: string | null;
    apartment_number?: string | null;
    category?: string | null;
  };
  locale: string;
  apartmentLabel: string;
}) {
  const { t } = useI18n();
  void locale;
  return (
    <div className="rounded-[12px] border border-border bg-surface-secondary/80 p-3 text-sm text-secondary sm:col-span-2">
      <p className="font-semibold text-foreground">{t('admin.woSourceContext')}</p>
      <dl className="mt-2 grid gap-1 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">{t('admin.woSourceRequestLabel')}</dt>
          <dd>
            #{ctx.request_id}
            {ctx.request_subject ? ` · ${ctx.request_subject}` : ''}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('admin.woRequester')}</dt>
          <dd>{ctx.requester_name || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('admin.woPhone')}</dt>
          <dd>{ctx.requester_phone || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('admin.woLocation')}</dt>
          <dd className="whitespace-normal break-words">{apartmentLabel || '—'}</dd>
        </div>
        {ctx.category ? (
          <div>
            <dt className="text-xs text-muted">{t('admin.woRequestCategories')}</dt>
            <dd>{labelCategory(ctx.category, t)}</dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

export function AdminWorkOrders({
  supabase,
  properties,
  staff,
  locale,
  fromRequestId = null,
  onClearFromRequest,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staff: StaffOption[];
  locale: string;
  fromRequestId?: number | null;
  onClearFromRequest?: () => void;
}) {
  const { t } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const [rows, setRows] = useState<WorkOrderAdminRow[]>([]);
  const [assignees, setAssignees] = useState<StaffOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(Boolean(fromRequestId));
  /** all | active (open+in_progress) | completed | cancelled */
  const [statusTab, setStatusTab] = useState<'all' | 'active' | 'completed' | 'cancelled'>('all');
  const [sourceCtx, setSourceCtx] = useState<RequestWorkOrderContext | null>(null);
  const [form, setForm] = useState({
    title: '',
    instructions: '',
    priority: 'normal' as WorkOrderPriority,
    assigned_staff_id: '' as number | '',
    scheduled_for: '',
    target_property_id: '' as number | '',
    location_description: '',
    request_id: fromRequestId,
  });

  const assignableStaff = useMemo(() => {
    if (assignees.length > 0) return assignees;
    return staff.filter((s) => s.active === true && isAssignableWorkRole(s.role));
  }, [assignees, staff]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [woRes, asRes] = await Promise.all([
        supabase.rpc('list_work_orders_admin'),
        supabase.rpc('list_work_order_assignees'),
      ]);
      if (woRes.error) {
        if (
          isMissingRelation(woRes.error, 'list_work_orders_admin') ||
          isMissingRelation(woRes.error, 'work_orders')
        ) {
          setRows([]);
          return;
        }
        throw woRes.error;
      }
      // Internet enable/disable WOs belong only in Интернет → Заявки.
      setRows(
        ((woRes.data as WorkOrderAdminRow[] | null) ?? []).filter(
          (r) => !String(r.internet_action ?? '').trim(),
        ),
      );
      if (!asRes.error && asRes.data) {
        setAssignees(
          (asRes.data as { id: number; name: string; role: string }[]).map((s) => ({
            ...s,
            active: true,
          })),
        );
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (fromRequestId == null) {
      setSourceCtx(null);
      return;
    }
    setShowForm(true);
    let cancelled = false;
    (async () => {
      try {
        const { data, error: rpcErr } = await supabase.rpc('get_request_work_order_context', {
          p_request_id: fromRequestId,
        });
        if (rpcErr) throw rpcErr;
        const row = ((data as RequestWorkOrderContext[] | null) ?? [])[0] ?? null;
        if (cancelled) return;
        setSourceCtx(row);
        const priority = isWorkOrderPriority(row?.work_priority) ? row!.work_priority : 'normal';
        setForm({
          title: row?.subject?.trim() || '',
          instructions: row?.description?.trim() || '',
          priority,
          assigned_staff_id: '',
          scheduled_for: '',
          target_property_id: row?.property_id ?? '',
          location_description: row?.property_id
            ? formatPropertyIdentityFromList(
                properties,
                row.property_id,
                t,
                row.apartment_number,
              )
            : row?.apartment_number
              ? formatPropertyIdentityFromList(properties, null, t, row.apartment_number)
              : '',
          request_id: fromRequestId,
        });
      } catch (e: unknown) {
        if (cancelled) return;
        setForm((prev) => ({ ...prev, request_id: fromRequestId }));
        setError(ownerVisibleError(e, t('admin.errGeneric')));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fromRequestId, properties, supabase, t]);

  const visible = useMemo(() => {
    if (statusTab === 'all') return rows;
    if (statusTab === 'active') {
      return rows.filter((r) => r.status === 'open' || r.status === 'in_progress');
    }
    return rows.filter((r) => r.status === statusTab);
  }, [rows, statusTab]);

  const statusTabs = useMemo(
    () =>
      [
        { id: 'all' as const, label: t('admin.woTabAll') },
        { id: 'active' as const, label: t('admin.woTabActive') },
        { id: 'completed' as const, label: t('admin.woTabCompleted') },
        { id: 'cancelled' as const, label: t('admin.woTabCancelled') },
      ] as const,
    [t],
  );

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

  function sourceLabel(source: string) {
    if (source === 'request') return t('admin.woSourceRequest');
    if (source === 'system') return t('admin.woSourceSystem');
    return t('admin.woSourceAdmin');
  }

  function resetForm() {
    setForm({
      title: '',
      instructions: '',
      priority: 'normal',
      assigned_staff_id: '',
      scheduled_for: '',
      target_property_id: '',
      location_description: '',
      request_id: null,
    });
    setSourceCtx(null);
    setShowForm(false);
    onClearFromRequest?.();
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusyId('create');
    try {
      const priority = isWorkOrderPriority(form.priority) ? form.priority : 'normal';
      const scheduled = form.scheduled_for ? new Date(form.scheduled_for).toISOString() : null;
      const assigned = form.assigned_staff_id === '' ? null : Number(form.assigned_staff_id);
      if (form.request_id != null) {
        const { error: rpcErr } = await supabase.rpc('create_work_order_from_request', {
          p_request_id: form.request_id,
          p_title: form.title.trim() || null,
          p_instructions: form.instructions.trim() || null,
          p_priority: priority,
          p_assigned_staff_id: assigned,
          p_scheduled_for: scheduled,
          p_location_description: form.location_description.trim() || null,
          p_idempotency_key: crypto.randomUUID(),
        });
        if (rpcErr) {
          const key = workOrderClaimErrorKey(rpcErr.message ?? '');
          throw key ? new Error(t(key)) : rpcErr;
        }
      } else {
        if (!form.title.trim()) {
          setError(t('admin.woTitleRequired'));
          return;
        }
        const { error: rpcErr } = await supabase.rpc('create_work_order', {
          p_title: form.title.trim(),
          p_instructions: form.instructions.trim() || null,
          p_priority: priority,
          p_assigned_staff_id: assigned,
          p_scheduled_for: scheduled,
          p_target_property_id: form.target_property_id === '' ? null : Number(form.target_property_id),
          p_location_description: form.location_description.trim() || null,
          p_idempotency_key: crypto.randomUUID(),
        });
        if (rpcErr) throw rpcErr;
      }
      resetForm();
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function handleAssign(id: string, staffId: number | '') {
    setError(null);
    setBusyId(id);
    try {
      const prior = rows.find((r) => r.id === id);
      const prevStaffId = prior?.assigned_staff_id ?? null;
      const nextStaffId = staffId === '' ? null : Number(staffId);
      const { error: rpcErr } = await supabase.rpc('assign_work_order', {
        p_work_order_id: id,
        p_assigned_staff_id: nextStaffId,
      });
      if (rpcErr) throw rpcErr;

      // Cleaning tasks only: notify old/new assignees on real reassignment.
      const isCleaning =
        Boolean(prior?.title?.toLowerCase().includes('уборк')) ||
        Boolean(prior?.title?.toLowerCase().includes('клининг')) ||
        Boolean(prior?.request_subject?.toLowerCase().includes('уборк')) ||
        Boolean(prior?.request_subject?.toLowerCase().includes('клининг')) ||
        (await supabase
          .from('cleaning_orders')
          .select('id')
          .eq('work_order_id', id)
          .limit(1)
          .maybeSingle()
          .then((r) => Boolean(r.data)));

      if (isCleaning && prevStaffId !== nextStaffId) {
        const staffIds = [prevStaffId, nextStaffId].filter(
          (x): x is number => x != null && Number.isFinite(x)
        );
        const emailById = new Map<number, string>();
        if (staffIds.length > 0) {
          const { data: staffRows } = await supabase
            .from('staff')
            .select('id, email')
            .in('id', staffIds);
          for (const s of staffRows ?? []) {
            const email = String((s as { email?: string | null }).email ?? '').trim();
            if (email) emailById.set(Number((s as { id: number }).id), email);
          }
        }
        void import('@/lib/email/eventProducers')
          .then(({ notifyCleaningAssignmentTransition }) =>
            notifyCleaningAssignmentTransition(supabase, {
              workOrderId: id,
              newStaffEmail: nextStaffId != null ? emailById.get(nextStaffId) : null,
              previousStaffEmail: prevStaffId != null ? emailById.get(prevStaffId) : null,
              scheduledFor: prior?.scheduled_for ?? null,
            })
          )
          .catch(() => undefined);
      }

      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(id: string) {
    const ok = await confirm({
      title: t('admin.woConfirmCancel'),
      confirmLabel: t('common.yes'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setError(null);
    setBusyId(id);
    try {
      const { error: rpcErr } = await supabase.rpc('cancel_work_order', { p_work_order_id: id });
      if (rpcErr) throw rpcErr;
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusyId(null);
    }
  }

  function instructionsLine(text: string | null | undefined) {
    const value = localizeWorkOrderCleaningInstructions(text, t)
      .replace(/\s+/g, ' ')
      .trim();
    if (!value) return null;
    return t('admin.woInstructionsLine', { text: value });
  }

  return (
    <div className="min-w-0 space-y-4">
      {dialog}
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            title={t('admin.woNewHint')}
            aria-label={t('admin.woNew')}
            onClick={() => {
              setSourceCtx(null);
              setShowForm(true);
              setForm((prev) => ({
                ...prev,
                request_id: null,
                title: '',
                instructions: '',
                target_property_id: '',
                location_description: '',
              }));
            }}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-white shadow-sm hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-1"
          >
            <Plus className="h-4 w-4" aria-hidden strokeWidth={2.25} />
          </button>
        </div>

        {showForm ? (
          <AdminCard className={adminFormPanelClass}>
            <h3 className="text-sm font-semibold text-foreground">
              {form.request_id != null
                ? t('admin.woFromRequest', { n: String(form.request_id) })
                : t('admin.woNew')}
            </h3>
            <form onSubmit={handleCreate} className="mt-3 grid gap-3 sm:grid-cols-2">
              {sourceCtx ? (
                <SourceContextBlock
                  locale={locale}
                  apartmentLabel={formatPropertyIdentityFromList(
                    properties,
                    sourceCtx.property_id,
                    t,
                    sourceCtx.apartment_number,
                  )}
                  ctx={{
                    request_id: sourceCtx.request_id,
                    request_subject: sourceCtx.subject,
                    requester_name: sourceCtx.owner_name,
                    requester_phone: sourceCtx.owner_phone,
                    apartment_number: sourceCtx.apartment_number,
                    category: sourceCtx.category,
                  }}
                />
              ) : null}
              <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
                {t('admin.woTitle')}
                <input
                  className={adminFieldClass}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder={form.request_id != null ? t('admin.woTitleFromRequestHint') : undefined}
                  required={form.request_id == null}
                />
              </label>
              <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
                {t('admin.woInstructions')}
                <textarea
                  className={adminFieldClass}
                  rows={3}
                  value={form.instructions}
                  onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                />
              </label>
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.woPriority')}
                <select
                  className={adminFieldClass}
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value as WorkOrderPriority })}
                >
                  <option value="low">{t('admin.woPriorityLow')}</option>
                  <option value="normal">{t('admin.woPriorityNormal')}</option>
                  <option value="high">{t('admin.woPriorityHigh')}</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.woAssignee')}
                <select
                  className={adminFieldClass}
                  value={form.assigned_staff_id === '' ? '' : String(form.assigned_staff_id)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      assigned_staff_id: e.target.value ? Number(e.target.value) : '',
                    })
                  }
                >
                  <option value="">{t('admin.woUnassigned')}</option>
                  {assignableStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {labelStaffRole(s.role, t)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.woSchedule')}
                <input
                  type="datetime-local"
                  className={adminFieldClass}
                  value={form.scheduled_for}
                  onChange={(e) => setForm({ ...form, scheduled_for: e.target.value })}
                />
              </label>
              {form.request_id == null ? (
                <div className="grid gap-1 text-sm text-secondary">
                  <span>{t('admin.aptLabel')}</span>
                  <ApartmentCombobox
                    properties={properties}
                    value={form.target_property_id}
                    onChange={(id) =>
                      setForm({ ...form, target_property_id: id === '' ? '' : Number(id) })
                    }
                  />
                </div>
              ) : (
                <p className="self-end text-sm text-muted">{t('admin.woRequestKeepsOpen')}</p>
              )}
              <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
                {t('admin.woLocation')}
                <input
                  className={adminFieldClass}
                  value={form.location_description}
                  onChange={(e) => setForm({ ...form, location_description: e.target.value })}
                />
              </label>
              <div className="flex flex-wrap gap-2 sm:col-span-2">
                <AdminPrimaryButton type="submit" disabled={busyId === 'create'}>
                  {busyId === 'create' ? t('common.saving') : t('admin.woCreate')}
                </AdminPrimaryButton>
                <AdminSecondaryButton type="button" onClick={resetForm}>
                  {t('common.cancel')}
                </AdminSecondaryButton>
              </div>
            </form>
          </AdminCard>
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
        ) : visible.length === 0 ? (
          <AdminEmptyState
            title={statusTab === 'all' ? t('admin.woEmpty') : t('admin.woEmptyFilter')}
          />
        ) : (
          <>
            <div className="space-y-2 md:hidden">
              {visible.map((row) => (
                <div
                  key={row.id}
                  className="rounded-[14px] border border-border bg-surface p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">{row.title}</p>
                      {instructionsLine(row.instructions) ? (
                        <p className="mt-0.5 truncate text-xs text-secondary">
                          {instructionsLine(row.instructions)}
                        </p>
                      ) : null}
                    </div>
                    <StatusBadge label={statusLabel(row.status)} tone={statusTone(row.status)} />
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {priorityLabel(row.priority)} · {sourceLabel(row.source_type)}
                    {row.request_id != null ? ` #${row.request_id}` : ''}
                  </p>
                  {row.request_id != null ? (
                    <p className="mt-1 text-xs text-secondary">
                      {t('admin.woRequester')}: {row.requester_name || '—'}
                      {row.requester_phone ? ` · ${row.requester_phone}` : ''}
                      {row.request_subject ? ` · ${row.request_subject}` : ''}
                    </p>
                  ) : null}
                  <p className="mt-1 text-xs text-secondary">
                    {row.assignee_name ?? t('admin.woUnassigned')}
                    {row.target_property_id || row.apartment_number
                      ? ` · ${formatPropertyIdentityFromList(
                          properties,
                          row.target_property_id,
                          t,
                          row.apartment_number,
                        )}`
                      : ''}
                    {row.location_description ? ` · ${row.location_description}` : ''}
                  </p>
                  {row.scheduled_for ? (
                    <p className="mt-1 text-xs text-muted">
                      {formatOwnerDateTime(row.scheduled_for, locale)}
                    </p>
                  ) : null}
                  {row.status === 'open' || row.status === 'in_progress' ? (
                    <div className="mt-3 grid gap-2">
                      <select
                        className={adminFieldClass}
                        value={row.assigned_staff_id ?? ''}
                        disabled={busyId === row.id}
                        onChange={(e) =>
                          void handleAssign(row.id, e.target.value ? Number(e.target.value) : '')
                        }
                      >
                        <option value="">{t('admin.woUnassigned')}</option>
                        {assignableStaff.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="text-sm text-danger hover:underline"
                        disabled={busyId === row.id}
                        onClick={() => void handleCancel(row.id)}
                      >
                        {t('admin.woCancel')}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[880px] text-sm">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={adminTableCellClass}>{t('admin.woTitle')}</th>
                    <th className={adminTableCellClass}>{t('admin.status')}</th>
                    <th className={adminTableCellClass}>{t('admin.woAssignee')}</th>
                    <th className={adminTableCellClass}>{t('admin.woPriority')}</th>
                    <th className={adminTableCellClass}>{t('admin.woSchedule')}</th>
                    <th className={adminTableCellClass}>{t('admin.woLocation')}</th>
                    <th className={adminTableCellClass}>{t('admin.woSource')}</th>
                    <th className={adminTableCellClass} />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.id} className={adminTableRowClass}>
                      <td className={adminTableCellClass}>
                        <div className="max-w-xs truncate font-medium text-foreground">
                          {row.title}
                        </div>
                        {instructionsLine(row.instructions) ? (
                          <div className="max-w-xs truncate text-xs text-secondary">
                            {instructionsLine(row.instructions)}
                          </div>
                        ) : null}
                        {row.request_id != null ? (
                          <div className="max-w-xs truncate text-xs text-muted">
                            {t('admin.woRequester')}: {row.requester_name || '—'}
                            {row.requester_phone ? ` · ${row.requester_phone}` : ''}
                          </div>
                        ) : null}
                      </td>
                      <td className={adminTableCellClass}>
                        <StatusBadge label={statusLabel(row.status)} tone={statusTone(row.status)} />
                      </td>
                      <td className={adminTableCellClass}>
                        {row.status === 'open' || row.status === 'in_progress' ? (
                          <select
                            className={adminFieldClass}
                            value={row.assigned_staff_id ?? ''}
                            disabled={busyId === row.id}
                            onChange={(e) =>
                              void handleAssign(
                                row.id,
                                e.target.value ? Number(e.target.value) : '',
                              )
                            }
                          >
                            <option value="">{t('admin.woUnassigned')}</option>
                            {assignableStaff.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          row.assignee_name ?? t('admin.woUnassigned')
                        )}
                      </td>
                      <td className={adminTableCellClass}>{priorityLabel(row.priority)}</td>
                      <td className={`${adminTableCellClass} whitespace-nowrap text-xs text-muted`}>
                        {row.scheduled_for
                          ? formatOwnerDateTime(row.scheduled_for, locale)
                          : '—'}
                      </td>
                      <td className={`${adminTableCellClass} min-w-0 max-w-[16rem] whitespace-normal break-words`}>
                        {row.target_property_id || row.apartment_number
                          ? formatPropertyIdentityFromList(
                              properties,
                              row.target_property_id,
                              t,
                              row.apartment_number,
                            )
                          : '—'}
                        {row.location_description ? (
                          <div className="text-xs text-secondary">{row.location_description}</div>
                        ) : null}
                      </td>
                      <td className={adminTableCellClass}>
                        {sourceLabel(row.source_type)}
                        {row.request_id != null ? ` #${row.request_id}` : ''}
                        {row.request_subject ? (
                          <div className="text-xs text-secondary">{row.request_subject}</div>
                        ) : null}
                      </td>
                      <td className={adminTableCellClass}>
                        {row.status === 'open' || row.status === 'in_progress' ? (
                          <button
                            type="button"
                            className={adminBtnTertiaryClass}
                            disabled={busyId === row.id}
                            onClick={() => void handleCancel(row.id)}
                          >
                            {t('admin.woCancel')}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

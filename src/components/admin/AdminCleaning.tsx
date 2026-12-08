'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import { formatOwnerDate, formatOwnerDateTime } from '@/lib/ownerFormat';
import {
  CLEANING_SERVICE_KINDS,
  CLEANING_TIME_SLOTS,
  canAccessCleaningOrders,
  canSeeCleaningAdmin,
  cleaningMinPreferredDate,
  cleaningStatusTone,
  isCleaningPreferredDateInPast,
  type CleaningOrderAdminRow,
  type CleaningServiceKind,
  type CleaningTimeSlot,
} from '@/lib/cleaning';
import { STAFF_ROLE_CLEANER } from '@/lib/staffRoles';
import { labelStaffRole } from '@/i18n/labels';
import {
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  AdminTableShell,
  adminCardClass,
  adminFieldClass,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { ApartmentCombobox, type ApartmentOption } from '@/components/admin/ApartmentCombobox';
import {
  comparePropertyIdentityOrder,
  formatPropertyIdentityFromList,
} from '@/lib/propertyIdentity';
import { BrushCleaning } from 'lucide-react';

type PropertyOption = ApartmentOption;

type PanelTab = 'available' | 'mine' | 'orders' | 'new';

type CleaningAssignee = { id: number; name: string; role: string };

export function AdminCleaning({
  supabase,
  properties,
  staffRole,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staffRole: string;
}) {
  const { t, locale } = useI18n();
  const canSee = canAccessCleaningOrders(staffRole);
  const canCreateOrders = canSeeCleaningAdmin(staffRole);
  const isCleanerOnly = staffRole === 'уборщик';

  const sorted = useMemo(
    () => [...properties].sort(comparePropertyIdentityOrder),
    [properties],
  );

  const [panelTab, setPanelTab] = useState<PanelTab>(isCleanerOnly ? 'available' : 'orders');
  const [rows, setRows] = useState<CleaningOrderAdminRow[]>([]);
  const [assignees, setAssignees] = useState<CleaningAssignee[]>([]);
  const [assignDrafts, setAssignDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [propertyId, setPropertyId] = useState<number | ''>('');
  const [serviceKind, setServiceKind] = useState<CleaningServiceKind>('standard');
  const [preferredDate, setPreferredDate] = useState('');
  const [timeSlot, setTimeSlot] = useState<CleaningTimeSlot>('any');
  const [note, setNote] = useState('');
  /** Inline schedule edits: orderId → { date, slot } */
  const [scheduleDrafts, setScheduleDrafts] = useState<
    Record<string, { date: string; slot: CleaningTimeSlot }>
  >({});

  const kindLabel = useCallback(
    (k: string) => {
      const key = `admin.cleanKind_${k}` as const;
      const v = t(key);
      return v === key ? k : v;
    },
    [t],
  );

  const slotLabel = useCallback(
    (s: string) => {
      const key = `admin.cleanSlot_${s}` as const;
      const v = t(key);
      return v === key ? s : v;
    },
    [t],
  );

  const statusLabel = useCallback(
    (s: string) => {
      const key = `admin.cleanStatus_${s}` as const;
      const v = t(key);
      return v === key ? s : v;
    },
    [t],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const listPromise = supabase.rpc('admin_list_cleaning_orders', {
        p_limit: 100,
      });
      const assigneesPromise = canCreateOrders
        ? supabase.rpc('list_work_order_assignees')
        : Promise.resolve({ data: null, error: null });
      const [{ data, error: rpcErr }, asRes] = await Promise.all([listPromise, assigneesPromise]);
      if (rpcErr) {
        if (isMissingRelation(rpcErr, 'admin_list_cleaning_orders')) {
          setRows([]);
          setError(t('admin.cleanMigrationNeeded'));
          return;
        }
        throw rpcErr;
      }
      setRows(
        ((data as CleaningOrderAdminRow[] | null) ?? []).map((r) => ({
          ...r,
          id: String(r.id),
          work_order_id: r.work_order_id != null ? String(r.work_order_id) : null,
        })),
      );
      if (!asRes.error && asRes.data) {
        const all = (asRes.data as CleaningAssignee[] | null) ?? [];
        // Cleaning assign UI is cleaner-only — gardeners/engineers/admin do not belong here.
        setAssignees(
          all
            .filter((s) => s.role === STAFF_ROLE_CLEANER)
            .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru')),
        );
      } else {
        setAssignees([]);
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setLoading(false);
    }
  }, [canCreateOrders, supabase, t]);

  useEffect(() => {
    if (!canSee) return;
    void load();
    const id = window.setInterval(() => {
      void load();
    }, 10000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [canSee, load]);

  const minPreferredDate = cleaningMinPreferredDate();

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!propertyId) {
      setError(t('admin.pickProperty'));
      return;
    }
    if (isCleaningPreferredDateInPast(preferredDate)) {
      setError(t('admin.errCleaningDatePast'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_create_cleaning_order', {
        p_property_id: propertyId,
        p_service_kind: serviceKind,
        p_preferred_date: preferredDate || null,
        p_time_slot: timeSlot,
        p_note: note.trim() || null,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.cleanCreated'));
      setNote('');
      setPreferredDate('');
      await load();
      setPanelTab(isCleanerOnly ? 'available' : 'orders');
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function handleClaim(id: string) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('claim_cleaning_order', {
        p_order_id: id,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.cleanStatusUpdated'));
      await load();
      setPanelTab(isCleanerOnly ? 'mine' : 'orders');
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function handleAssign(id: string) {
    const raw = assignDrafts[id] ?? '';
    const staffId = Number(raw);
    if (!Number.isFinite(staffId) || staffId <= 0) {
      setError(t('admin.cleanAssignNeedStaff'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_assign_cleaning_order' as never, {
        p_order_id: id,
        p_staff_id: staffId,
        p_create_work_order: true,
      } as never);
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.cleanAssignedOk'));
      setAssignDrafts((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  function draftFor(row: CleaningOrderAdminRow) {
    return (
      scheduleDrafts[row.id] ?? {
        date: row.preferred_date ? String(row.preferred_date).slice(0, 10) : '',
        slot: (CLEANING_TIME_SLOTS.includes(row.time_slot as CleaningTimeSlot)
          ? row.time_slot
          : 'any') as CleaningTimeSlot,
      }
    );
  }

  async function saveSchedule(row: CleaningOrderAdminRow) {
    const draft = draftFor(row);
    const prevDate = row.preferred_date ? String(row.preferred_date).slice(0, 10) : '';
    const prevSlot = String(row.time_slot ?? '');
    if (draft.date === prevDate && draft.slot === prevSlot) {
      setSuccess(t('admin.cleanScheduleUnchanged'));
      return;
    }
    if (isCleaningPreferredDateInPast(draft.date)) {
      setError(t('admin.errCleaningDatePast'));
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc(
        'admin_update_cleaning_order_schedule' as never,
        {
          p_order_id: row.id,
          p_preferred_date: draft.date || null,
          p_time_slot: draft.slot,
        } as never,
      );
      if (rpcErr) throw rpcErr;
      const result = (Array.isArray(data) ? data[0] : data) as {
        changed?: boolean;
        preferred_date?: string | null;
        time_slot?: string | null;
        work_order_id?: string | null;
        assignee_email?: string | null;
        order_id?: string;
      } | null;
      if (result?.changed) {
        const fingerprint = `${result.preferred_date ?? ''}:${result.time_slot ?? ''}`;
        void import('@/lib/email/eventProducers')
          .then(({ notifyCleaningScheduleChanged }) =>
            notifyCleaningScheduleChanged(supabase, {
              orderId: String(result.order_id ?? row.id),
              assigneeEmail: result.assignee_email,
              preferredDate: result.preferred_date ?? null,
              timeSlot: result.time_slot ?? null,
              workOrderId: result.work_order_id ?? null,
              scheduleFingerprint: fingerprint,
            }),
          )
          .catch(() => undefined);
        setSuccess(t('admin.cleanScheduleUpdated'));
      } else {
        setSuccess(t('admin.cleanScheduleUnchanged'));
      }
      setScheduleDrafts((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(
    id: string,
    status: 'confirmed' | 'done' | 'cancelled',
    createWo = false,
  ) {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_set_cleaning_order_status', {
        p_order_id: id,
        p_status: status,
        p_admin_note: null,
        p_create_work_order: createWo,
      });
      if (rpcErr) throw rpcErr;
      setSuccess(t('admin.cleanStatusUpdated'));
      await load();
    } catch (err: unknown) {
      setError(ownerVisibleError(err, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  // Hooks must run unconditionally (before any canSee early-return).
  const availableRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          !r.assigned_staff_id &&
          (r.status === 'pending' || r.status === 'confirmed'),
      ),
    [rows],
  );
  const mineRows = useMemo(
    () => rows.filter((r) => r.assigned_to_me && r.status !== 'cancelled'),
    [rows],
  );
  const visibleRows =
    panelTab === 'available'
      ? availableRows
      : panelTab === 'mine'
        ? mineRows
        : rows;

  const tabItems = isCleanerOnly
    ? [
        {
          id: 'available' as const,
          label: t('admin.cleanTabAvailable'),
          count: availableRows.length || undefined,
        },
        {
          id: 'mine' as const,
          label: t('admin.cleanTabMine'),
          count: mineRows.length || undefined,
        },
      ]
    : [
        { id: 'orders' as const, label: t('admin.cleanTabOrders') },
        ...(canCreateOrders ? [{ id: 'new' as const, label: t('admin.cleanTabNew') }] : []),
      ];

  if (!canSee) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-secondary">{t('admin.cleaningLead')}</p>
        <AdminInlineAlert tone="warning">{t('admin.errNoAccess')}</AdminInlineAlert>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-secondary">{t('admin.cleaningLead')}</p>
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-4`}>
        {tabItems.length > 1 ? (
          <SectionPanelTabs
            aria-label={t('admin.cleaning')}
            value={panelTab}
            onChange={(id) => setPanelTab(id as PanelTab)}
            items={tabItems}
          />
        ) : null}

        {panelTab !== 'new' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-foreground">{t('admin.cleanOrders')}</h3>
              <AdminSecondaryButton
                type="button"
                disabled={busy || loading}
                onClick={() => void load()}
              >
                {t('admin.secRefresh')}
              </AdminSecondaryButton>
            </div>
            {loading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : visibleRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent">
                  <BrushCleaning className="h-6 w-6" aria-hidden strokeWidth={1.75} />
                </span>
                <p className="text-sm font-semibold text-foreground">
                  {panelTab === 'available'
                    ? t('admin.cleanAvailableEmpty')
                    : panelTab === 'mine'
                      ? t('admin.cleanMineEmpty')
                      : t('admin.cleanEmpty')}
                </p>
                {panelTab === 'orders' ? (
                  <p className="max-w-md text-xs text-muted">{t('admin.cleanEmptyHint')}</p>
                ) : null}
              </div>
            ) : (
              <AdminTableShell>
                <table className="w-full min-w-[48rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.apartments')}</th>
                      <th className={adminTableCellClass}>{t('admin.cleanServiceKind')}</th>
                      <th className={adminTableCellClass}>{t('admin.cleanPreferredDate')}</th>
                      <th className={adminTableCellClass}>{t('admin.status')}</th>
                      <th className={adminTableCellClass} />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => {
                      const canOperate =
                        canCreateOrders || Boolean(row.assigned_to_me);
                      const inPool = !row.assigned_staff_id;
                      return (
                      <tr key={row.id} className={adminTableRowClass}>
                        <td className={`${adminTableCellClass} min-w-0 max-w-[18rem]`}>
                          <span className="block whitespace-normal break-words">
                            {formatPropertyIdentityFromList(
                              properties,
                              row.property_id,
                              t,
                              row.apartment_number,
                            )}
                          </span>
                          <div className="text-xs text-muted">
                            {formatOwnerDateTime(row.created_at, locale)}
                          </div>
                        </td>
                        <td className={adminTableCellClass}>
                          {kindLabel(row.service_kind)}
                          <div className="text-xs text-muted">{slotLabel(row.time_slot)}</div>
                        </td>
                        <td className={adminTableCellClass}>
                          {canOperate &&
                          (row.status === 'pending' || row.status === 'confirmed') ? (
                            <div className="flex flex-col gap-1">
                              <input
                                type="date"
                                className={adminFieldClass}
                                min={minPreferredDate}
                                value={draftFor(row).date}
                                disabled={busy}
                                onChange={(e) =>
                                  setScheduleDrafts((prev) => ({
                                    ...prev,
                                    [row.id]: { ...draftFor(row), date: e.target.value },
                                  }))
                                }
                              />
                              <select
                                className={adminFieldClass}
                                value={draftFor(row).slot}
                                disabled={busy}
                                onChange={(e) =>
                                  setScheduleDrafts((prev) => ({
                                    ...prev,
                                    [row.id]: {
                                      ...draftFor(row),
                                      slot: e.target.value as CleaningTimeSlot,
                                    },
                                  }))
                                }
                              >
                                {CLEANING_TIME_SLOTS.map((s) => (
                                  <option key={s} value={s}>
                                    {slotLabel(s)}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="text-left text-xs text-accent hover:underline"
                                disabled={busy}
                                onClick={() => void saveSchedule(row)}
                              >
                                {t('admin.cleanSaveSchedule')}
                              </button>
                            </div>
                          ) : row.preferred_date ? (
                            formatOwnerDate(row.preferred_date, locale)
                          ) : (
                            '—'
                          )}
                          {row.note ? (
                            <div className="text-xs text-muted">{row.note}</div>
                          ) : null}
                        </td>
                        <td className={adminTableCellClass}>
                          <StatusBadge
                            label={statusLabel(row.status)}
                            tone={cleaningStatusTone(row.status)}
                          />
                        </td>
                        <td className={adminTableCellClass}>
                          <div className="flex flex-wrap items-center gap-2">
                            {inPool &&
                            (row.status === 'pending' || row.status === 'confirmed') ? (
                              <>
                                <AdminPrimaryButton
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleClaim(row.id)}
                                >
                                  {t('admin.cleanClaim')}
                                </AdminPrimaryButton>
                                {canCreateOrders && assignees.length > 0 ? (
                                  <div className="flex min-w-[12rem] flex-wrap items-center gap-2">
                                    <label className="sr-only" htmlFor={`clean-assign-${row.id}`}>
                                      {t('admin.cleanAssignPick')}
                                    </label>
                                    <select
                                      id={`clean-assign-${row.id}`}
                                      className={`${adminFieldClass} min-w-[10rem]`}
                                      value={assignDrafts[row.id] ?? ''}
                                      disabled={busy}
                                      onChange={(e) =>
                                        setAssignDrafts((prev) => ({
                                          ...prev,
                                          [row.id]: e.target.value,
                                        }))
                                      }
                                    >
                                      <option value="">{t('admin.cleanAssignPick')}</option>
                                      {assignees.map((s) => (
                                        <option key={s.id} value={String(s.id)}>
                                          {s.name?.trim() || labelStaffRole(s.role, t)}
                                        </option>
                                      ))}
                                    </select>
                                    <AdminSecondaryButton
                                      type="button"
                                      disabled={busy || !(assignDrafts[row.id] ?? '')}
                                      onClick={() => void handleAssign(row.id)}
                                    >
                                      {t('admin.cleanAssign')}
                                    </AdminSecondaryButton>
                                  </div>
                                ) : null}
                              </>
                            ) : null}
                            {canOperate && row.status === 'pending' ? (
                              <>
                                {canCreateOrders ? (
                                  <button
                                    type="button"
                                    className="text-xs text-accent hover:underline"
                                    disabled={busy}
                                    onClick={() => void setStatus(row.id, 'confirmed', true)}
                                  >
                                    {t('admin.cleanConfirmWo')}
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="text-xs text-accent hover:underline"
                                  disabled={busy}
                                  onClick={() => void setStatus(row.id, 'confirmed', false)}
                                >
                                  {t('admin.cleanConfirm')}
                                </button>
                                <button
                                  type="button"
                                  className="text-xs text-danger hover:underline"
                                  disabled={busy}
                                  onClick={() => void setStatus(row.id, 'cancelled')}
                                >
                                  {t('admin.cleanCancel')}
                                </button>
                              </>
                            ) : null}
                            {canOperate && row.status === 'confirmed' ? (
                              <>
                                <button
                                  type="button"
                                  className="text-xs text-accent hover:underline"
                                  disabled={busy}
                                  onClick={() => void setStatus(row.id, 'done')}
                                >
                                  {t('admin.cleanDone')}
                                </button>
                                <button
                                  type="button"
                                  className="text-xs text-danger hover:underline"
                                  disabled={busy}
                                  onClick={() => void setStatus(row.id, 'cancelled')}
                                >
                                  {t('admin.cleanCancel')}
                                </button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </AdminTableShell>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="grid min-w-0 gap-1 text-sm text-secondary">
                <span id="cleaning-pick-property">{t('admin.pickProperty')}</span>
                <ApartmentCombobox
                  properties={sorted}
                  value={propertyId}
                  onChange={(id) => setPropertyId(id)}
                  required
                  disabled={busy}
                  aria-labelledby="cleaning-pick-property"
                />
              </div>
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.cleanServiceKind')}
                <select
                  className={adminFieldClass}
                  value={serviceKind}
                  onChange={(e) => setServiceKind(e.target.value as CleaningServiceKind)}
                  disabled={busy}
                >
                  {CLEANING_SERVICE_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {kindLabel(k)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.cleanPreferredDate')}
                <input
                  className={adminFieldClass}
                  type="date"
                  min={minPreferredDate}
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  disabled={busy}
                />
              </label>
              <label className="grid gap-1 text-sm text-secondary">
                {t('admin.cleanTimeSlot')}
                <select
                  className={adminFieldClass}
                  value={timeSlot}
                  onChange={(e) => setTimeSlot(e.target.value as CleaningTimeSlot)}
                  disabled={busy}
                >
                  {CLEANING_TIME_SLOTS.map((s) => (
                    <option key={s} value={s}>
                      {slotLabel(s)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm text-secondary sm:col-span-2">
                {t('admin.cleanNote')}
                <input
                  className={adminFieldClass}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={busy}
                />
              </label>
            </div>
            <AdminPrimaryButton type="submit" disabled={busy}>
              {busy ? t('common.saving') : t('admin.cleanCreate')}
            </AdminPrimaryButton>
          </form>
        )}
      </section>
    </div>
  );
}

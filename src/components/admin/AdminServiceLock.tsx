'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import {
  SERVICE_LOCK_FUTURE_SCOPES,
  SERVICE_LOCK_LIVE_SCOPES,
  canSeeServiceLockAdmin,
  firstServiceLock,
  formatServiceLockScopes,
  isScopeLocked,
  type PropertyServiceLockEventRow,
  type PropertyServiceLockListRow,
  type PropertyServiceLockView,
  type ServiceLockScope,
} from '@/lib/serviceLock';
import { mapAdminRpcError } from '@/lib/utilities';
import {
  AdminEmptyState,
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
import { ApartmentCombobox, type ApartmentOption } from '@/components/admin/ApartmentCombobox';
import {
  formatPropertyIdentity,
  formatPropertyIdentityFromList,
} from '@/lib/propertyIdentity';
import { StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { Building2 } from 'lucide-react';

type PanelTab = 'by_apt' | 'active' | 'history';

function aptNumber(value: string | number | null | undefined) {
  return String(value ?? '');
}

function ScopeTile({
  label,
  selected,
  includedInAll,
  disabled,
  soon,
  statusLabel,
  statusTone,
  onClick,
}: {
  label: string;
  selected?: boolean;
  includedInAll?: boolean | string;
  disabled?: boolean;
  soon?: boolean | string;
  statusLabel?: string;
  statusTone?: 'success' | 'danger' | 'warning' | 'info' | 'neutral';
  onClick?: () => void;
}) {
  const interactive = Boolean(onClick) && !disabled;
  const className = [
    'flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition',
    selected
      ? 'border-warning/45 bg-warning-bg/70 ring-1 ring-warning/25'
      : 'border-border bg-surface',
    interactive ? 'cursor-pointer hover:border-accent/30' : '',
    disabled && !includedInAll ? 'opacity-55' : '',
    includedInAll ? 'bg-surface-secondary/40' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const body = (
    <>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        {soon ? <p className="mt-0.5 text-[11px] text-muted">{soon}</p> : null}
      </div>
      {statusLabel ? <StatusBadge label={statusLabel} tone={statusTone ?? 'neutral'} /> : null}
      {includedInAll ? (
        <span className="shrink-0 text-xs text-muted">{includedInAll}</span>
      ) : null}
    </>
  );

  if (interactive) {
    return (
      <button type="button" disabled={disabled} onClick={onClick} className={className}>
        {body}
      </button>
    );
  }
  return <div className={className}>{body}</div>;
}

export function AdminServiceLock({
  supabase,
  properties,
  staffRole,
}: {
  supabase: SupabaseClient<Database>;
  properties: ApartmentOption[];
  staffRole: string;
}) {
  const { t, locale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const canSee = canSeeServiceLockAdmin(staffRole);

  const sorted = useMemo(
    () =>
      [...properties].sort((a, b) =>
        aptNumber(a.apartment_number).localeCompare(aptNumber(b.apartment_number), undefined, {
          numeric: true,
        }),
      ),
    [properties],
  );

  const [panelTab, setPanelTab] = useState<PanelTab>('by_apt');
  const [propertyId, setPropertyId] = useState<number | ''>('');
  const [lock, setLock] = useState<PropertyServiceLockView>({
    active: false,
    reason_code: null,
    locked_at: null,
    admin_note: null,
    scopes: [],
  });
  const [activeLocks, setActiveLocks] = useState<PropertyServiceLockListRow[]>([]);
  const [history, setHistory] = useState<PropertyServiceLockEventRow[]>([]);
  const [note, setNote] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<ServiceLockScope[]>(['all']);
  const [loading, setLoading] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const scopeLabel = useCallback(
    (key: string) => {
      const i18nKey = `admin.serviceLockScope_${key}` as const;
      const translated = t(i18nKey);
      return translated === i18nKey ? key : translated;
    },
    [t],
  );

  function toggleScope(key: ServiceLockScope) {
    setSelectedScopes((prev) => {
      if (key === 'all') {
        return prev.includes('all') ? [] : ['all'];
      }
      const withoutAll = prev.filter((s) => s !== 'all');
      if (withoutAll.includes(key)) {
        return withoutAll.filter((s) => s !== key);
      }
      return [...withoutAll, key];
    });
  }

  const loadList = useCallback(async () => {
    setListLoading(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('list_property_service_locks');
      if (rpcErr) {
        if (isMissingRelation(rpcErr, 'list_property_service_locks')) {
          setActiveLocks([]);
          return;
        }
        throw rpcErr;
      }
      setActiveLocks((data as PropertyServiceLockListRow[] | null) ?? []);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
      setActiveLocks([]);
    } finally {
      setListLoading(false);
    }
  }, [supabase, t]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const { data, error: rpcErr } = await supabase.rpc('list_property_service_lock_events', {
        p_property_id: typeof propertyId === 'number' ? propertyId : null,
        p_limit: 100,
      });
      if (rpcErr) {
        if (isMissingRelation(rpcErr, 'list_property_service_lock_events')) {
          setHistory([]);
          return;
        }
        throw rpcErr;
      }
      setHistory((data as PropertyServiceLockEventRow[] | null) ?? []);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [propertyId, supabase, t]);

  const loadProperty = useCallback(async () => {
    if (!propertyId) {
      setLock({ active: false, reason_code: null, locked_at: null, admin_note: null, scopes: [] });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('get_property_service_lock', {
        p_property_id: propertyId,
      });
      if (rpcErr) throw rpcErr;
      setLock(firstServiceLock(data as PropertyServiceLockView[] | null));
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
      setLock({ active: false, reason_code: null, locked_at: null, admin_note: null, scopes: [] });
    } finally {
      setLoading(false);
    }
  }, [propertyId, supabase, t]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    void loadProperty();
  }, [loadProperty]);

  async function refreshAfterMutation() {
    await Promise.all([loadProperty(), loadList(), loadHistory()]);
  }

  async function handleLock() {
    if (busy) return;
    if (!propertyId) return;
    if (selectedScopes.length === 0) {
      setError(t('admin.serviceLockScopesRequired'));
      return;
    }
    const ok = await confirm({
      title: t('common.confirmAction'),
      description: t('admin.serviceLockConfirm'),
      confirmLabel: t('common.yes'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_lock_property_services', {
        p_property_id: propertyId,
        p_note: note.trim() || null,
        p_scopes: selectedScopes,
      });
      if (rpcErr) throw new Error(t(mapAdminRpcError(rpcErr.message)));
      setSuccess(t('admin.serviceLockDone'));
      setNote('');
      setSelectedScopes(['all']);
      await refreshAfterMutation();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlock(pid?: number) {
    if (busy) return;
    const target = pid ?? (typeof propertyId === 'number' ? propertyId : null);
    if (!target) return;
    const ok = await confirm({
      title: t('common.confirmAction'),
      description: t('admin.serviceUnlockConfirm'),
      confirmLabel: t('common.yes'),
      cancelLabel: t('common.cancel'),
      tone: 'default',
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_unlock_property_services', {
        p_property_id: target,
      });
      if (rpcErr) throw new Error(t(mapAdminRpcError(rpcErr.message)));
      setSuccess(t('admin.serviceUnlockDone'));
      await refreshAfterMutation();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusy(false);
    }
  }

  function renderSelectScopes() {
    const allOn = selectedScopes.includes('all');
    const liveWithoutAll = SERVICE_LOCK_LIVE_SCOPES.filter((k) => k !== 'all');

    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <ScopeTile
            label={scopeLabel('all')}
            selected={allOn}
            statusLabel={allOn ? t('admin.serviceStatusChosen') : undefined}
            statusTone="warning"
            disabled={busy}
            onClick={() => toggleScope('all')}
          />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {liveWithoutAll.map((key) => {
              const selected = !allOn && selectedScopes.includes(key);
              return (
                <ScopeTile
                  key={key}
                  label={scopeLabel(key)}
                  selected={selected}
                  includedInAll={allOn ? t('admin.serviceLockIncludedInAll') : undefined}
                  statusLabel={
                    !allOn && selected ? t('admin.serviceStatusChosen') : undefined
                  }
                  statusTone="warning"
                  disabled={allOn || busy}
                  onClick={allOn ? undefined : () => toggleScope(key)}
                />
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-muted">{t('admin.serviceLockScopesFuture')}</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SERVICE_LOCK_FUTURE_SCOPES.map((key) => {
              const selected = !allOn && selectedScopes.includes(key);
              return (
                <ScopeTile
                  key={key}
                  label={scopeLabel(key)}
                  selected={selected}
                  includedInAll={allOn ? t('admin.serviceLockIncludedInAll') : undefined}
                  statusLabel={
                    !allOn && selected ? t('admin.serviceStatusChosen') : undefined
                  }
                  statusTone="warning"
                  soon={t('admin.serviceLockScopeSoon')}
                  disabled={allOn || busy}
                  onClick={allOn ? undefined : () => toggleScope(key)}
                />
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  function renderStatusScopes() {
    return (
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SERVICE_LOCK_LIVE_SCOPES.map((key) => {
            const blocked = lock.active && isScopeLocked(lock.scopes, key);
            return (
              <ScopeTile
                key={key}
                label={scopeLabel(key)}
                statusLabel={
                  blocked ? t('admin.serviceStatusBlocked') : t('admin.serviceStatusActive')
                }
                statusTone={blocked ? 'danger' : 'success'}
              />
            );
          })}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted">{t('admin.serviceLockScopesFuture')}</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SERVICE_LOCK_FUTURE_SCOPES.map((key) => {
              const blocked = lock.active && isScopeLocked(lock.scopes, key);
              return (
                <ScopeTile
                  key={key}
                  label={scopeLabel(key)}
                  soon={t('admin.serviceLockScopeSoon')}
                  statusLabel={
                    blocked ? t('admin.serviceStatusBlocked') : t('admin.serviceStatusActive')
                  }
                  statusTone={blocked ? 'danger' : 'success'}
                />
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (!canSee) {
    return (
      <div className="space-y-4">
        <AdminInlineAlert tone="warning">{t('admin.errNoAccess')}</AdminInlineAlert>
      </div>
    );
  }

  const selectedApt = sorted.find((p) => p.id === propertyId);
  const activeCount = activeLocks.length;

  const tabItems = [
    { id: 'by_apt', label: t('admin.serviceLockTabByApt') },
    {
      id: 'active',
      label: t('admin.serviceLockActiveList'),
      count: activeCount,
    },
    { id: 'history', label: t('admin.serviceLockTabHistory') },
  ];

  return (
    <div className="space-y-4">
      {dialog}
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? <AdminInlineAlert tone="success">{success}</AdminInlineAlert> : null}

      <section className={`${adminCardClass} space-y-4 p-3 md:p-4`}>
        <SectionPanelTabs
          aria-label={t('admin.serviceLock')}
          value={panelTab}
          onChange={(id) => setPanelTab(id as PanelTab)}
          items={tabItems}
        />

        {panelTab === 'by_apt' ? (
          <div className="space-y-4">
            <label className="grid gap-1 text-sm text-secondary">
              {t('admin.serviceLockPick')}
              <ApartmentCombobox
                properties={sorted}
                value={propertyId}
                onChange={(id) => {
                  setPropertyId(id);
                  setSelectedScopes(['all']);
                  setNote('');
                  setSuccess(null);
                  setError(null);
                }}
              />
            </label>

            {!propertyId ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent">
                  <Building2 className="h-6 w-6" aria-hidden strokeWidth={1.75} />
                </span>
                <p className="text-sm font-semibold text-foreground">
                  {t('admin.serviceLockNoAptTitle')}
                </p>
                <p className="max-w-md text-xs text-muted">{t('admin.serviceLockNoAptText')}</p>
              </div>
            ) : loading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : (
              <div className="space-y-4">
                {lock.active ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
                    <StatusBadge label={t('admin.serviceLockActive')} tone="danger" />
                    {lock.locked_at ? (
                      <span>
                        {formatOwnerDate(lock.locked_at, locale)}
                        {lock.admin_note ? ` · ${lock.admin_note}` : ''}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-2">
                  <p className="text-sm font-medium text-foreground">
                    {t('admin.serviceLockScopes')}
                  </p>
                  {!lock.active ? (
                    <p className="text-xs text-muted">{t('admin.serviceLockScopesHint')}</p>
                  ) : null}
                  {lock.active ? renderStatusScopes() : renderSelectScopes()}
                </div>

                {!lock.active ? (
                  <>
                    <label className="grid gap-1 text-sm text-secondary">
                      {t('admin.serviceLockNote')}
                      <input
                        className={adminFieldClass}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={t('admin.noteOptional')}
                      />
                    </label>
                    <AdminPrimaryButton
                      type="button"
                      disabled={busy || selectedScopes.length === 0}
                      onClick={() => void handleLock()}
                    >
                      {busy ? t('common.saving') : t('admin.serviceLockAction')}
                    </AdminPrimaryButton>
                  </>
                ) : (
                  <AdminSecondaryButton
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUnlock()}
                  >
                    {busy ? t('common.saving') : t('admin.serviceUnlockAction')}
                  </AdminSecondaryButton>
                )}
              </div>
            )}
          </div>
        ) : null}

        {panelTab === 'active' ? (
          <div className="space-y-3">
            {listLoading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : activeLocks.length === 0 ? (
              <AdminEmptyState title={t('admin.serviceLockEmpty')} />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {activeLocks.map((row) => {
                  const propOwner =
                    properties.find((p) => Number(p.id) === Number(row.property_id))
                      ?.owner_name ?? null;
                  const ownerLabel = propOwner || row.owner_name || '—';
                  return (
                  <div
                    key={row.lock_id}
                    className="rounded-xl border border-border bg-background px-3 py-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="whitespace-normal break-words text-sm font-semibold text-foreground">
                          {formatPropertyIdentityFromList(
                            properties,
                            row.property_id,
                            t,
                            row.apartment_number,
                          )}
                        </p>
                        <p className="whitespace-pre-line break-words text-xs text-muted">
                          {ownerLabel}
                        </p>
                      </div>
                      <StatusBadge label={t('admin.serviceLockActive')} tone="danger" />
                    </div>
                    <p className="mt-2 text-xs text-secondary">
                      {formatServiceLockScopes(row.scopes, scopeLabel) || '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      {formatOwnerDate(row.locked_at, locale)}
                      {row.admin_note ? ` · ${row.admin_note}` : ''}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="text-xs font-medium text-accent hover:underline"
                        disabled={busy}
                        onClick={() => {
                          setPropertyId(row.property_id);
                          setPanelTab('by_apt');
                          setSuccess(null);
                          setError(null);
                        }}
                      >
                        {t('admin.serviceLockManage')}
                      </button>
                      <button
                        type="button"
                        className="text-xs font-medium text-danger hover:underline disabled:opacity-50"
                        disabled={busy}
                        onClick={() => void handleUnlock(row.property_id)}
                      >
                        {t('admin.serviceUnlockAction')}
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {panelTab === 'history' ? (
          <div className="space-y-3">
            {typeof propertyId === 'number' && selectedApt ? (
              <p className="whitespace-normal break-words text-xs text-muted">
                {formatPropertyIdentity(selectedApt, t)}
              </p>
            ) : null}
            {historyLoading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : history.length === 0 ? (
              <AdminEmptyState title={t('admin.serviceLockHistoryEmpty')} />
            ) : (
              <AdminTableShell>
                <table className="w-full min-w-[32rem] text-sm">
                  <thead>
                    <tr className={adminTableHeadRowClass}>
                      <th className={adminTableCellClass}>{t('admin.date')}</th>
                      <th className={adminTableCellClass}>{t('admin.apartments')}</th>
                      <th className={adminTableCellClass}>{t('admin.serviceLockEvent')}</th>
                      <th className={adminTableCellClass}>{t('admin.serviceLockScopes')}</th>
                      <th className={adminTableCellClass}>{t('admin.note')}</th>
                      <th className={adminTableCellClass}>{t('admin.serviceLockActor')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row) => (
                      <tr key={row.event_id} className={adminTableRowClass}>
                        <td className={adminTableCellClass}>
                          {formatOwnerDate(row.created_at, locale)}
                        </td>
                        <td className={`${adminTableCellClass} min-w-0 max-w-[16rem] whitespace-normal break-words`}>
                          {formatPropertyIdentityFromList(
                            properties,
                            row.property_id,
                            t,
                            row.apartment_number,
                          )}
                        </td>
                        <td className={adminTableCellClass}>
                          <StatusBadge
                            label={
                              row.event_type === 'unlock'
                                ? t('admin.serviceLockEventUnlock')
                                : t('admin.serviceLockEventLock')
                            }
                            tone={row.event_type === 'unlock' ? 'success' : 'danger'}
                          />
                        </td>
                        <td className={adminTableCellClass}>
                          {formatServiceLockScopes(row.scopes, scopeLabel) || '—'}
                        </td>
                        <td className={adminTableCellClass}>{row.admin_note || '—'}</td>
                        <td className={adminTableCellClass}>{row.actor_email || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </AdminTableShell>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}

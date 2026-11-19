'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isMissingRelation } from '@/lib/polls';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  AdminInternetHistoryRegister,
  readInternetHistoryFiltersFromSearch,
} from '@/components/admin/AdminInternetHistoryRegister';
import type { InternetHistoryRegisterRow } from '@/lib/internetHistoryRegister';
import { AdminInternetApartmentFinanceHistory } from '@/components/admin/AdminInternetApartmentFinanceHistory';
import {
  HistoryJournalFilterBar,
  HistoryJournalKindFilter,
  type WaterFinanceKindFilter,
} from '@/components/admin/HistoryJournalFilterBar';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminTableShell,
  adminTableCellClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { StatusBadge } from '@/components/account/ownerUi';
import type { InternetWorkOrderRow } from '@/lib/internet';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

type ConnEvent = {
  id: string;
  date: string;
  kindLabel: string;
  statusLabel: string;
  statusTone: 'warning' | 'info' | 'success' | 'danger' | 'neutral';
  actor: string;
  note: string;
};

function woStatusTone(status: string): ConnEvent['statusTone'] {
  if (status === 'open') return 'warning';
  if (status === 'in_progress') return 'info';
  if (status === 'completed') return 'success';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

/**
 * Internet → History: apartment register + WorkplaceCardShell (connections / finance).
 */
export function AdminInternetHistoryWorkplace({
  supabase,
  properties,
  canOperate,
  onFillUk,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  onFillUk?: () => void;
}) {
  const { t, locale } = useI18n();
  const pathname = usePathname() || '/admin';
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const savedScrollTop = useRef(0);

  const [shellPropertyId, setShellPropertyId] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if ((params.get('tab') ?? '') !== 'history') return null;
    const pidRaw = Number(params.get('property') ?? '');
    return Number.isFinite(pidRaw) && pidRaw > 0 ? pidRaw : null;
  });
  const [innerTab, setInnerTab] = useState<'connections' | 'finance'>('connections');
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [kindFilter, setKindFilter] = useState<WaterFinanceKindFilter>('all');
  const [events, setEvents] = useState<ConnEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = useMemo(
    () => properties.find((p) => p.id === shellPropertyId) ?? null,
    [properties, shellPropertyId],
  );

  const syncPropertyUrl = useCallback(
    (pid: number | null) => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      params.set('section', 'интернет');
      params.set('tab', 'history');
      if (pid) params.set('property', String(pid));
      else params.delete('property');
      const preserved = readInternetHistoryFiltersFromSearch(window.location.search);
      if (preserved.query) params.set('ihQ', preserved.query);
      if (preserved.section) params.set('ihSection', preserved.section);
      if (preserved.block) params.set('ihBlock', preserved.block);
      if (preserved.periodFrom) params.set('ihFrom', preserved.periodFrom);
      if (preserved.periodTo) params.set('ihTo', preserved.periodTo);
      const qs = params.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      window.history.pushState(window.history.state, '', url);
    },
    [pathname],
  );

  const openShell = useCallback(
    (row: InternetHistoryRegisterRow, rowEl: HTMLElement | null) => {
      savedScrollTop.current = listScrollRef.current?.scrollTop ?? window.scrollY;
      setInnerTab('connections');
      setShellPropertyId(row.propertyId);
      syncPropertyUrl(row.propertyId);
      rowEl?.blur();
    },
    [syncPropertyUrl],
  );

  const closeShell = useCallback(() => {
    setShellPropertyId(null);
    syncPropertyUrl(null);
    requestAnimationFrame(() => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = savedScrollTop.current;
    });
  }, [syncPropertyUrl]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => {
      const params = new URLSearchParams(window.location.search);
      if ((params.get('tab') ?? '') !== 'history') {
        setShellPropertyId(null);
        return;
      }
      const pidRaw = Number(params.get('property') ?? '');
      setShellPropertyId(Number.isFinite(pidRaw) && pidRaw > 0 ? pidRaw : null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const loadEvents = useCallback(async () => {
    if (!shellPropertyId) {
      setEvents([]);
      return;
    }
    setEventsLoading(true);
    setError(null);
    const [subRes, movesRes] = await Promise.all([
      supabase
        .from('internet_subscriptions')
        .select('status, period_start, period_end, updated_at, created_at, disable_reason')
        .eq('property_id', shellPropertyId)
        .maybeSingle(),
      supabase.rpc('list_internet_work_orders'),
    ]);
    setEventsLoading(false);
    if (subRes.error && !isMissingRelation(subRes.error, 'internet_subscriptions')) {
      setError(toUserFacingMessage(subRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
    }
    const next: ConnEvent[] = [];
    const sub = subRes.data as {
      status?: string;
      period_start?: string | null;
      period_end?: string | null;
      updated_at?: string | null;
      created_at?: string | null;
      disable_reason?: string | null;
    } | null;
    if (sub?.created_at) {
      next.push({
        id: 'sub-created',
        date: sub.created_at,
        kindLabel: t('admin.internetHistoryEventSubscription'),
        statusLabel: t(
          sub.status === 'active'
            ? 'admin.internetStatusActive'
            : sub.status === 'pending_enable'
              ? 'admin.internetStatusPendingEnable'
              : sub.status === 'pending_disable'
                ? 'admin.internetStatusPendingDisable'
                : 'admin.internetStatusInactive',
        ),
        statusTone: 'info',
        actor: '—',
        note: sub.disable_reason?.trim() || '—',
      });
    }
    if (sub?.period_start) {
      next.push({
        id: 'sub-period',
        date: sub.period_start,
        kindLabel: t('admin.internetHistoryEventPeriod'),
        statusLabel: sub.period_end
          ? `${formatOwnerDate(sub.period_start, locale)} — ${formatOwnerDate(sub.period_end, locale)}`
          : formatOwnerDate(sub.period_start, locale),
        statusTone: 'neutral',
        actor: '—',
        note: '—',
      });
    }
    const moves = (Array.isArray(movesRes.data) ? movesRes.data : []) as InternetWorkOrderRow[];
    for (const row of moves) {
      if (Number(row.property_id) !== shellPropertyId) continue;
      next.push({
        id: row.id,
        date: row.created_at,
        kindLabel:
          row.internet_action === 'enable'
            ? t('admin.internetActionEnable')
            : row.internet_action === 'disable'
              ? t('admin.internetActionDisable')
              : row.title,
        statusLabel:
          row.status === 'open'
            ? t('admin.woStatusOpen')
            : row.status === 'in_progress'
              ? t('admin.woStatusInProgress')
              : row.status === 'completed'
                ? t('admin.woStatusCompleted')
                : row.status === 'cancelled'
                  ? t('admin.woStatusCancelled')
                  : row.status,
        statusTone: woStatusTone(row.status),
        actor: row.assignee_name ?? t('admin.woUnassigned'),
        note: row.completion_note ?? row.instructions ?? '—',
      });
    }
    next.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const filtered = next.filter((ev) => {
      const day = String(ev.date).slice(0, 10);
      if (periodFrom && day < periodFrom) return false;
      if (periodTo && day > periodTo) return false;
      return true;
    });
    setEvents(filtered);
  }, [locale, periodFrom, periodTo, shellPropertyId, supabase, t]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const shellTitle = selected
    ? formatPropertyIdentity(
        {
          apartment_number: selected.apartment_number,
          section_code: selected.section_code,
          block_code: selected.block_code,
        },
        t,
      )
    : t('admin.internet');

  return (
    <div className="space-y-3">
      <AdminInternetHistoryRegister
        supabase={supabase}
        properties={properties}
        canOperate={canOperate}
        focusPropertyId={shellPropertyId ?? ''}
        onOpenHistory={openShell}
        listScrollRef={listScrollRef}
      />

      <WorkplaceCardShell
        open={shellPropertyId != null}
        title={shellTitle}
        onClose={closeShell}
        closeLabel={t('common.close')}
      >
        <div className="space-y-3">
          <SectionPanelTabs
            aria-label={t('admin.waterTabHistory')}
            value={innerTab}
            onChange={(id) => setInnerTab(id as 'connections' | 'finance')}
            items={[
              { id: 'connections', label: t('admin.internetHistoryTabConnections') },
              { id: 'finance', label: t('admin.waterHistoryTabFinance') },
            ]}
          />
          <HistoryJournalFilterBar
            periodFrom={periodFrom}
            periodTo={periodTo}
            onPeriodFromChange={setPeriodFrom}
            onPeriodToChange={setPeriodTo}
            onClear={() => {
              setPeriodFrom('');
              setPeriodTo('');
              setKindFilter('all');
            }}
            clearActive={Boolean(
              periodFrom || periodTo || (innerTab === 'finance' && kindFilter !== 'all'),
            )}
            extra={
              innerTab === 'finance' ? (
                <HistoryJournalKindFilter value={kindFilter} onChange={setKindFilter} />
              ) : null
            }
            hint={
              <p>
                {innerTab === 'finance'
                  ? t('admin.internetHistoryFinanceLead')
                  : t('admin.internetHistoryConnectionsLead')}
              </p>
            }
          />
          {innerTab === 'connections' ? (
            <>
              {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
              {eventsLoading ? (
                <p className="text-sm text-muted">{t('common.loading')}</p>
              ) : events.length === 0 ? (
                <AdminEmptyState title={t('admin.waterHistoryNoEntries')} />
              ) : (
                <AdminTableShell>
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead>
                      <tr className={adminTableHeadRowClass}>
                        <th className={adminTableCellClass}>{t('admin.date')}</th>
                        <th className={adminTableCellClass}>{t('admin.kind')}</th>
                        <th className={adminTableCellClass}>{t('admin.status')}</th>
                        <th className={adminTableCellClass}>{t('admin.woAssignee')}</th>
                        <th className={adminTableCellClass}>{t('admin.note')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {events.map((ev) => (
                        <tr key={ev.id} className={adminTableRowClass}>
                          <td className={`${adminTableCellClass} tabular-nums`}>
                            {formatOwnerDate(ev.date, locale)}
                          </td>
                          <td className={adminTableCellClass}>{ev.kindLabel}</td>
                          <td className={adminTableCellClass}>
                            <StatusBadge label={ev.statusLabel} tone={ev.statusTone} />
                          </td>
                          <td className={adminTableCellClass}>{ev.actor}</td>
                          <td className={`${adminTableCellClass} text-secondary`}>{ev.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </AdminTableShell>
              )}
            </>
          ) : shellPropertyId ? (
            <AdminInternetApartmentFinanceHistory
              supabase={supabase}
              propertyId={shellPropertyId}
              onFillUk={onFillUk}
              periodFrom={periodFrom}
              periodTo={periodTo}
              kindFilter={kindFilter}
            />
          ) : null}
        </div>
      </WorkplaceCardShell>
    </div>
  );
}

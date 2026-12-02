'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CalendarDays,
  Info,
  Link2,
  Mail,
  Search,
  Send,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminSecondaryButton,
  AdminTableShell,
  StatusBadge,
  adminCardClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { buildInviteAbsoluteUrl } from '@/lib/publicAppUrl';
import {
  canSeeUserActivationAdmin,
  fetchUserActivationLinks,
  fetchUserActivationOverview,
  formatActivationPercent,
  inviteUserActivationLink,
  resolveUserActivationLinkInviteAction,
  effectiveUserActivationLinkState,
  presentUserActivationLinkStatus,
  userActivationPersonDisplayName,
  revokePropertyOwnerCabinetAccess,
  type UserActivationActivationApartmentRow,
  type UserActivationInviteBlockReason,
  type UserActivationLinkRow,
  type UserActivationLinkStatusFilter,
  type UserActivationOverview,
  type UserActivationOverviewMetric,
  type UserActivationRow,
  type UserActivationStatusPresentation,
} from '@/lib/userActivation';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { AdminOwnerFirstEntryReviews } from '@/components/admin/AdminOwnerFirstEntryReviews';

type PanelTab = 'overview' | 'activation' | 'deactivation';

const CELL = 'overflow-hidden px-3 py-2.5 text-left align-top';

function SummaryMetric({
  icon: Icon,
  label,
  value,
  secondary,
  onOpen,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  secondary?: string;
  onOpen?: () => void;
}) {
  const body = (
    <>
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
        <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[11px] leading-tight text-muted">{label}</p>
        <p className="mt-0.5 text-xl font-semibold tabular-nums leading-none text-foreground underline-offset-2 group-hover:underline">
          {value}
        </p>
        {secondary ? (
          <p className="mt-1 truncate text-[11px] leading-tight text-secondary">{secondary}</p>
        ) : null}
      </div>
    </>
  );
  if (!onOpen) {
    return (
      <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border/80 bg-surface px-3 py-3 shadow-card sm:px-4">
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex min-w-0 w-full items-start gap-3 rounded-xl border border-border/80 bg-surface px-3 py-3 text-left shadow-card transition hover:border-accent/40 hover:bg-hover/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 sm:px-4"
      aria-label={label}
    >
      {body}
    </button>
  );
}

function aptLabel(
  row: UserActivationLinkRow,
  t: (k: string, v?: Record<string, string | number>) => string,
) {
  return formatPropertyIdentity(
    {
      apartment_number: row.apartment_number,
      section_code: row.section_code,
      block_code: row.block_code,
    },
    t,
  );
}

function ownerName(row: UserActivationLinkRow, t: (k: string) => string) {
  if (row.name_missing) return t('admin.uaNameMissing');
  return userActivationPersonDisplayName(row.display_name, row.email, t('admin.uaNameMissing'));
}

function readUaParams() {
  if (typeof window === 'undefined') {
    return {
      tab: 'overview' as PanelTab,
      q: '',
      status: 'all' as UserActivationLinkStatusFilter,
      section: '',
      block: '',
      floor: '',
    };
  }
  const p = new URLSearchParams(window.location.search);
  const tabRaw = p.get('uaTab');
  const tab: PanelTab =
    tabRaw === 'activation' || tabRaw === 'deactivation' || tabRaw === 'overview'
      ? tabRaw
      : 'overview';
  const statusRaw = p.get('uaStatus') || 'all';
  const status = (
    ['all', 'not_invited', 'invite_sent', 'access_active', 'access_revoked'] as const
  ).includes(statusRaw as UserActivationLinkStatusFilter)
    ? (statusRaw as UserActivationLinkStatusFilter)
    : 'all';
  return {
    tab,
    q: p.get('uaQ') || '',
    status,
    section: p.get('uaSection') || '',
    block: p.get('uaBlock') || '',
    floor: p.get('uaFloor') || '',
  };
}

function writeUaParams(next: {
  tab: PanelTab;
  q: string;
  status: string;
  section: string;
  block: string;
  floor: string;
}) {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search.replace(/^\?/, ''));
  params.set('uaTab', next.tab);
  if (next.q.trim()) params.set('uaQ', next.q.trim());
  else params.delete('uaQ');
  if (next.status && next.status !== 'all') params.set('uaStatus', next.status);
  else params.delete('uaStatus');
  if (next.section) params.set('uaSection', next.section);
  else params.delete('uaSection');
  if (next.block) params.set('uaBlock', next.block);
  else params.delete('uaBlock');
  if (next.floor) params.set('uaFloor', next.floor);
  else params.delete('uaFloor');
  const qs = params.toString();
  const href = `${window.location.pathname}?${qs}`;
  window.history.replaceState(window.history.state, '', href);
}

export function AdminUserActivation({
  supabase,
  staffRole,
  onOpenBook,
  bookOverlayClosedToken = 0,
}: {
  supabase: SupabaseClient<Database>;
  staffRole: string;
  /** Open Property Book card by stable property id (preserves UA filters via URL). */
  onOpenBook?: (propertyId: number) => void;
  /** Bumps when Book overlay over UA closes — refresh invite gates without full page reload. */
  bookOverlayClosedToken?: number;
}) {
  const { t, locale } = useI18n();
  // Hook API: boolean helper is named `confirm` (not `ask`). Same as AdminPropertyBook.
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const canSee = canSeeUserActivationAdmin(staffRole);
  const initial = readUaParams();

  const [panelTab, setPanelTab] = useState<PanelTab>(initial.tab);
  const [overview, setOverview] = useState<UserActivationOverview | null>(null);
  const [overviewMetric, setOverviewMetric] = useState<UserActivationOverviewMetric | null>(null);
  const [links, setLinks] = useState<UserActivationLinkRow[]>([]);
  const [filterOptions, setFilterOptions] = useState<UserActivationLinkRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<UserActivationLinkStatusFilter>(initial.status);
  const [search, setSearch] = useState(initial.q);
  const [sectionFilter, setSectionFilter] = useState(initial.section);
  const [blockFilter, setBlockFilter] = useState(initial.block);
  const [floorFilter, setFloorFilter] = useState(initial.floor);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [migrationNeeded, setMigrationNeeded] = useState(false);
  /** Local optimistic «sent» only after successful invite create/resend. */
  const [inviteSentLocal, setInviteSentLocal] = useState<Record<number, true>>({});
  /** Per-row invite failure message (does not flip status to «sent»). */
  const [inviteRowError, setInviteRowError] = useState<Record<number, string>>({});
  const dashboard = overview?.metrics ?? null;

  const blockReasonText = useCallback(
    (reason: UserActivationInviteBlockReason, row?: UserActivationLinkRow) => {
      if (reason === 'no_email') return t('admin.uaInviteReasonNoEmailAction');
      if (reason === 'no_property') return t('admin.uaInviteReasonNoProperty');
      if (reason === 'already_active') return t('admin.uaInviteAlreadyActive');
      if (reason === 'already_sent') return t('admin.uaInviteAlreadySent');
      // card_not_approved — only when neither formal approve nor transfer exception.
      if (row?.invite_transfer_ok) return t('admin.uaInviteReasonUnexpected');
      return t('admin.uaInviteReasonApproveCardAction');
    },
    [t],
  );

  const statusLabel = useCallback(
    (pres: UserActivationStatusPresentation) => t(`admin.uaLinkState_${pres.key}`),
    [t],
  );

  const presentLink = useCallback(
    (row: UserActivationLinkRow, sendError?: string | null) => {
      const effectiveState = effectiveUserActivationLinkState({
        ...row,
        inviteSentLocal: Boolean(inviteSentLocal[row.registry_people_id]),
      });
      const effectiveRow: UserActivationLinkRow = {
        ...row,
        link_state: effectiveState,
        has_pending_invite:
          row.has_pending_invite ||
          effectiveState === 'INVITE_SENT' ||
          Boolean(inviteSentLocal[row.registry_people_id]),
      };
      const action = resolveUserActivationLinkInviteAction(effectiveRow);
      const gateReason =
        action.kind === 'invite' && !action.enabled && action.blockReason
          ? blockReasonText(action.blockReason, row)
          : null;
      const presentation = presentUserActivationLinkStatus(effectiveRow, action, {
        sendError: sendError ?? inviteRowError[row.registry_people_id] ?? null,
        reasonText: gateReason,
      });
      return { effectiveRow, action, gateReason, presentation };
    },
    [blockReasonText, inviteRowError, inviteSentLocal],
  );

  const persistFilters = useCallback(
    (patch: Partial<{ tab: PanelTab; q: string; status: string; section: string; block: string; floor: string }>) => {
      const next = {
        tab: patch.tab ?? panelTab,
        q: patch.q ?? search,
        status: patch.status ?? statusFilter,
        section: patch.section ?? sectionFilter,
        block: patch.block ?? blockFilter,
        floor: patch.floor ?? floorFilter,
      };
      writeUaParams(next);
    },
    [panelTab, search, statusFilter, sectionFilter, blockFilter, floorFilter],
  );

  const loadDashboard = useCallback(async () => {
    const bundle = await fetchUserActivationOverview(supabase);
    setOverview(bundle);
  }, [supabase]);

  const loadLinks = useCallback(async () => {
    if (panelTab === 'overview') {
      setLinks([]);
      return;
    }
    const mode = panelTab === 'deactivation' ? 'deactivation' : 'activation';
    const list = await fetchUserActivationLinks(supabase, {
      mode,
      status: panelTab === 'deactivation' ? 'access_active' : statusFilter,
      search,
      section: sectionFilter || null,
      block: blockFilter || null,
      floor: floorFilter ? Number(floorFilter) : null,
    });
    setLinks(list);
  }, [supabase, panelTab, statusFilter, search, sectionFilter, blockFilter, floorFilter]);

  const loadFilterUniverse = useCallback(async () => {
    const all = await fetchUserActivationLinks(supabase, { mode: 'activation', status: 'all' });
    setFilterOptions(all);
  }, [supabase]);

  const load = useCallback(async () => {
    if (!canSee) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await Promise.all([loadDashboard(), loadFilterUniverse(), loadLinks()]);
      setMigrationNeeded(false);
    } catch (e) {
      const err = e as { message?: string };
      if (
        isMissingRelation(err, 'user_activation') ||
        isMissingRelation(err, 'admin_user_activation_dashboard') ||
        isMissingRelation(err, 'admin_user_activation_overview') ||
        /admin_user_activation_links|admin_user_activation_overview|cabinet_access_revoked/i.test(
          String(err?.message || ''),
        )
      ) {
        setMigrationNeeded(true);
        setError(t('admin.uaMigrationNeeded'));
      } else {
        setError(ownerVisibleError(e, t('admin.errGeneric')));
      }
    } finally {
      setLoading(false);
    }
  }, [canSee, loadDashboard, loadFilterUniverse, loadLinks, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // After Book card overlay closes (approve / edit / transfer context), refresh gates in place.
  useEffect(() => {
    if (!bookOverlayClosedToken) return;
    setInviteRowError({});
    void load();
  }, [bookOverlayClosedToken, load]);

  const sections = useMemo(() => {
    const s = new Set<string>();
    for (const r of filterOptions) {
      if (r.section_code) s.add(r.section_code);
    }
    return [...s].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [filterOptions]);

  const blocks = useMemo(() => {
    const s = new Set<string>();
    for (const r of filterOptions) {
      if (sectionFilter && (r.section_code || '') !== sectionFilter) continue;
      if (r.block_code) s.add(r.block_code);
    }
    return [...s].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [filterOptions, sectionFilter]);

  const floors = useMemo(() => {
    const s = new Set<number>();
    for (const r of filterOptions) {
      if (sectionFilter && (r.section_code || '') !== sectionFilter) continue;
      if (blockFilter && (r.block_code || '') !== blockFilter) continue;
      if (r.floor != null) s.add(r.floor);
    }
    return [...s].sort((a, b) => a - b);
  }, [filterOptions, sectionFilter, blockFilter]);

  useEffect(() => {
    if (blockFilter && !blocks.includes(blockFilter)) {
      setBlockFilter('');
      persistFilters({ block: '' });
    }
  }, [blocks, blockFilter, persistFilters]);

  function openBook(propertyId: number) {
    if (!onOpenBook || !Number.isFinite(propertyId) || propertyId <= 0) return;
    persistFilters({});
    onOpenBook(propertyId);
  }

  async function handleInvite(row: UserActivationLinkRow) {
    const action = resolveUserActivationLinkInviteAction(row);
    if (!action.enabled) {
      const reason = action.blockReason
        ? blockReasonText(action.blockReason, row)
        : t('admin.uaInviteConditionsHint');
      setInviteRowError((prev) => ({ ...prev, [row.registry_people_id]: reason }));
      return;
    }
    const key = `inv-${row.registry_people_id}`;
    if (busyKey) return;
    setBusyKey(key);
    // Invite failures stay in-row — do not use the panel-wide danger banner.
    setError(null);
    setSuccess(null);
    setInviteRowError((prev) => {
      const next = { ...prev };
      delete next[row.registry_people_id];
      return next;
    });
    try {
      const result = await inviteUserActivationLink(supabase, row, locale);
      if (!result.invite_id || !result.invite_token) {
        const msg = t('admin.uaInviteSendFailedDetail', {
          detail: result.delivery_status || 'no_invite_id',
        });
        setInviteRowError((prev) => ({ ...prev, [row.registry_people_id]: msg }));
        return;
      }
      if (result.delivery_status === 'FAILED') {
        // Email not sent — do not mark local «Отправлено».
        setInviteRowError((prev) => ({
          ...prev,
          [row.registry_people_id]: t('admin.uaInviteCreatedEmailFailed'),
        }));
        await load();
        return;
      }
      setInviteSentLocal((prev) => ({ ...prev, [row.registry_people_id]: true }));
      try {
        const origin =
          typeof window !== 'undefined' ? String(window.location?.origin ?? '') : null;
        await navigator.clipboard.writeText(
          buildInviteAbsoluteUrl(result.invite_token, undefined, origin),
        );
        setSuccess(`${t('admin.bookInviteLinkCopied')} ${t('admin.uaInviteQueued')}`);
      } catch {
        setSuccess(t('admin.uaInviteQueued'));
      }
      await load();
    } catch (e) {
      const errObj = e && typeof e === 'object' ? (e as Record<string, unknown>) : null;
      const raw = [
        e instanceof Error ? e.message : '',
        errObj && typeof errObj.message === 'string' ? errObj.message : '',
        errObj && typeof errObj.details === 'string' ? errObj.details : '',
        errObj && typeof errObj.hint === 'string' ? errObj.hint : '',
        String(e ?? ''),
      ].join(' ');
      let msg: string;
      if (/card_not_approved/i.test(raw)) {
        msg = t('admin.uaInviteReasonApproveCardAction');
      } else if (/email required/i.test(raw)) {
        msg = t('admin.uaInviteReasonNoEmailAction');
      } else if (/not a current Book owner/i.test(raw)) {
        msg = t('admin.uaInviteReasonNotOwner');
      } else if (/invite_link_not_public|invite_link_missing|localhost/i.test(raw)) {
        msg = t('admin.uaInviteLinkNotPublic');
      } else {
        const visible = ownerVisibleError(e, '');
        msg = visible.trim()
          ? t('admin.uaInviteSendFailedDetail', { detail: visible })
          : t('admin.uaInviteSendFailed');
      }
      setInviteRowError((prev) => ({ ...prev, [row.registry_people_id]: msg }));
      // Do not flip status to «Приглашение отправлено» on failure.
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRevoke(row: UserActivationLinkRow) {
    if (busyKey != null) return;
    const apt = aptLabel(row, t);
    const ok = await confirm({
      title: t('admin.uaRevokeTitle'),
      description: t('admin.uaRevokeConfirm', { email: row.email, apt }),
      confirmLabel: t('admin.uaRevokeAction'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    const key = `rev-${row.registry_people_id}`;
    if (busyKey != null) return;
    setBusyKey(key);
    setError(null);
    setSuccess(null);
    try {
      await revokePropertyOwnerCabinetAccess(supabase, row.registry_people_id);
      setSuccess(t('admin.uaRevokeOk'));
      await load();
    } catch (e) {
      setError(ownerVisibleError(e, t('admin.uaRevokeFailed')));
    } finally {
      setBusyKey(null);
    }
  }

  if (!canSee) {
    return <AdminEmptyState title={t('admin.uaTitle')} text={t('admin.uaAccessDenied')} />;
  }

  const panelItems = [
    { id: 'overview', label: t('admin.uaTabOverview') },
    { id: 'activation', label: t('admin.uaTabActivation') },
    { id: 'deactivation', label: t('admin.uaTabDeactivation') },
  ];

  function renderFilters(mode: 'activation' | 'deactivation') {
    // Compact toolbar: do not use adminFieldClass `w-full` on selects — it stacks them
    // as full-width rows. Search keeps w-full inside flex-1; selects are fixed/shrink-0.
    const selectClass =
      'h-10 min-h-10 w-full shrink-0 rounded-lg border border-border bg-surface px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/30 disabled:opacity-50 sm:w-auto sm:min-w-[8.5rem] sm:max-w-[12rem]';
    const searchClass =
      'h-10 min-h-10 w-full min-w-0 rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-accent/30';

    return (
      <div className="border-b border-border px-3 pt-3 pb-2 lg:px-4">
        {/*
          ≥lg: one row via lg:contents on the select group.
          md: search row + compact filter row.
          <sm: 2×2 grid of selects under search.
        */}
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-2">
          <label className="relative min-w-0 w-full lg:min-w-[12rem] lg:flex-1">
            <span className="sr-only">{t('admin.uaSearch')}</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              strokeWidth={1.75}
              aria-hidden
            />
            <input
              className={searchClass}
              value={search}
              placeholder={t('admin.uaSearchPh')}
              onChange={(e) => {
                setSearch(e.target.value);
                persistFilters({ q: e.target.value });
              }}
              aria-label={t('admin.uaSearch')}
            />
          </label>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center lg:contents">
            {mode === 'activation' ? (
              <select
                className={selectClass}
                value={statusFilter}
                onChange={(e) => {
                  const v = e.target.value as UserActivationLinkStatusFilter;
                  setStatusFilter(v);
                  persistFilters({ status: v });
                }}
                aria-label={t('admin.uaColState')}
              >
                <option value="all">{t('admin.uaFilterStatusAll')}</option>
                <option value="not_invited">{t('admin.uaLinkState_NOT_INVITED')}</option>
                <option value="invite_sent">{t('admin.uaLinkState_INVITE_SENT')}</option>
                <option value="access_active">{t('admin.uaLinkState_ACCESS_ACTIVE')}</option>
              </select>
            ) : (
              <select
                className={selectClass}
                value="access_active"
                disabled
                aria-label={t('admin.uaColAccess')}
              >
                <option value="access_active">{t('admin.uaAccessHas')}</option>
              </select>
            )}
            <select
              className={selectClass}
              value={sectionFilter}
              onChange={(e) => {
                setSectionFilter(e.target.value);
                setBlockFilter('');
                persistFilters({ section: e.target.value, block: '' });
              }}
              aria-label={t('admin.uaColSection')}
            >
              <option value="">{t('admin.uaFilterSectionAll')}</option>
              {sections.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              className={selectClass}
              value={blockFilter}
              onChange={(e) => {
                setBlockFilter(e.target.value);
                persistFilters({ block: e.target.value });
              }}
              aria-label={t('admin.uaColBlock')}
            >
              <option value="">{t('admin.uaFilterBlockAll')}</option>
              {blocks.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <select
              className={selectClass}
              value={floorFilter}
              onChange={(e) => {
                setFloorFilter(e.target.value);
                persistFilters({ floor: e.target.value });
              }}
              aria-label={t('admin.uaColFloor')}
            >
              <option value="">{t('admin.uaFilterFloorAll')}</option>
              {floors.map((f) => (
                <option key={f} value={String(f)}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="mt-1.5 text-xs tabular-nums text-muted">
          {t('admin.uaFoundCount', { n: String(links.length) })}
        </p>
      </div>
    );
  }

  function renderActivationTable() {
    if (loading) return <p className="px-4 py-6 text-sm text-muted">{t('admin.loading')}</p>;
    if (links.length === 0) {
      return (
        <div className="px-3 py-4">
          <AdminEmptyState title={t('admin.uaEmpty')} text={t('admin.uaEmptyHint')} />
        </div>
      );
    }
    return (
      <AdminTableShell className="!rounded-none !border-0 !shadow-none">
        <table className="w-full table-fixed text-sm max-md:min-w-[720px]">
          <thead>
            <tr className={adminTableHeadRowClass}>
              <th className={CELL}>{t('admin.uaColApartment')}</th>
              <th className={CELL}>{t('admin.uaColBlock')}</th>
              <th className={CELL}>{t('admin.uaColSection')}</th>
              <th className={CELL}>{t('admin.uaColOwner')}</th>
              <th className={CELL}>{t('admin.uaColFloor')}</th>
              <th className={CELL}>{t('admin.uaColState')}</th>
              <th className={CELL}>{t('admin.uaColInvite')}</th>
            </tr>
          </thead>
          <tbody>
            {(() => {
              const byApt = new Map<number, UserActivationLinkRow[]>();
              for (const row of links) {
                const list = byApt.get(row.property_id) ?? [];
                list.push(row);
                byApt.set(row.property_id, list);
              }
              const groups = [...byApt.entries()];
              return groups.flatMap(([propertyId, group]) => {
                const activeN = group.filter((r) => {
                  const st = effectiveUserActivationLinkState({
                    ...r,
                    inviteSentLocal: Boolean(inviteSentLocal[r.registry_people_id]),
                  });
                  return st === 'ACCESS_ACTIVE';
                }).length;
                const showSummary = group.length > 1;
                const summaryRow = showSummary ? (
                  <tr key={`sum-${propertyId}`} className={`${adminTableRowClass} bg-surface-secondary/40`}>
                    <td className={`${CELL} font-medium text-foreground`} colSpan={7}>
                      <button
                        type="button"
                        className="text-left hover:underline"
                        onClick={() => openBook(propertyId)}
                      >
                        {aptLabel(group[0], t)}
                        {group[0].block_code || group[0].section_code
                          ? ` · ${[group[0].block_code, group[0].section_code].filter(Boolean).join(' / ')}`
                          : ''}
                        {group[0].floor != null ? ` · ${group[0].floor} ${t('common.floor')}` : ''}
                      </button>
                      <span className="mt-0.5 block text-[11px] font-normal text-secondary">
                        {t('admin.uaActiveOfOwners', {
                          active: String(activeN),
                          total: String(group.length),
                        })}
                      </span>
                    </td>
                  </tr>
                ) : null;

                const ownerRows = group.map((row) => {
                  const { action, gateReason, presentation } = presentLink(
                    row,
                    inviteRowError[row.registry_people_id] ?? null,
                  );
                  return (
                    <tr
                      key={`${row.property_id}-${row.registry_people_id}`}
                      className={`${adminTableRowClass} cursor-pointer`}
                      tabIndex={0}
                      onClick={() => openBook(row.property_id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openBook(row.property_id);
                        }
                      }}
                    >
                      <td className={`${CELL} font-medium text-foreground`}>
                        {showSummary ? (
                          <span className="text-secondary">{aptLabel(row, t)}</span>
                        ) : (
                          aptLabel(row, t)
                        )}
                      </td>
                      <td className={CELL}>{row.block_code || '—'}</td>
                      <td className={CELL}>{row.section_code || '—'}</td>
                      <td className={CELL}>
                        <div className="min-w-0">
                          <p className="break-words font-medium leading-5 text-foreground">
                            {ownerName(row, t)}
                          </p>
                          <p
                            className="mt-0.5 break-words text-[11px] leading-4 text-muted"
                            title={row.email}
                          >
                            {row.email}
                          </p>
                        </div>
                      </td>
                      <td className={CELL}>{row.floor != null ? row.floor : '—'}</td>
                      <td className={CELL}>
                        <div className="space-y-1">
                          <StatusBadge
                            tone={presentation.tone}
                            label={statusLabel(presentation)}
                          />
                          {presentation.key === 'NOT_READY' && presentation.reason ? (
                            <p className="text-[11px] leading-snug text-warning">
                              {presentation.reason}
                            </p>
                          ) : null}
                          {presentation.key === 'SEND_ERROR' && presentation.reason ? (
                            <p className="text-[11px] leading-snug text-danger">
                              {presentation.reason}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td
                        className={CELL}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        {action.kind === 'invite' ? (
                          <div className="min-w-0 space-y-1">
                            <AdminSecondaryButton
                              className="!min-h-0 !px-2.5 !py-1 !text-xs"
                              disabled={busyKey != null || migrationNeeded || !action.enabled}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleInvite(row);
                              }}
                            >
                              {busyKey === `inv-${row.registry_people_id}`
                                ? t('common.saving')
                                : t('admin.uaActionInvite')}
                            </AdminSecondaryButton>
                            {gateReason && presentation.key !== 'NOT_READY' ? (
                              <p className="text-[11px] leading-snug text-warning">{gateReason}</p>
                            ) : null}
                          </div>
                        ) : action.kind === 'sent' ? (
                          <span className="inline-flex rounded-lg bg-surface-secondary px-2.5 py-1 text-xs font-medium text-secondary">
                            {t('admin.uaInviteSentBtn')}
                          </span>
                        ) : (
                          <span className="inline-flex rounded-lg bg-surface-secondary px-2.5 py-1 text-xs font-medium text-secondary">
                            {t('admin.uaInviteAlreadyActive')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                });
                return summaryRow ? [summaryRow, ...ownerRows] : ownerRows;
              });
            })()}
          </tbody>
        </table>
      </AdminTableShell>
    );
  }

  function metricTitle(metric: UserActivationOverviewMetric) {
    switch (metric) {
      case 'owners':
        return t('admin.uaMetricTotal');
      case 'registered':
        return t('admin.uaMetricRegistered');
      case 'active_30':
        return t('admin.uaMetricActive30');
      case 'activation':
        return t('admin.uaMetricActivationPct');
      case 'links_total':
        return t('admin.uaMetricLinksTotal');
      case 'links_not_invited':
        return t('admin.uaMetricLinksNotInvited');
      case 'links_invite_sent':
        return t('admin.uaMetricLinksInviteSent');
      case 'links_access_active':
        return t('admin.uaMetricLinksActive');
    }
  }

  function metricDefinition(metric: UserActivationOverviewMetric) {
    if (metric === 'active_30') {
      return t('admin.uaDrillDef_active_30', {
        days: String(dashboard?.inactive_days ?? 30),
      });
    }
    return t(`admin.uaDrillDef_${metric}`);
  }

  function peopleAptLabel(p: UserActivationRow['properties'][number]) {
    const base = formatPropertyIdentity(
      {
        apartment_number: p.apartment_number,
        section_code: p.section,
        block_code: p.block,
      },
      t,
    );
    return p.floor != null ? `${base} · ${p.floor} ${t('common.floor')}` : base;
  }

  function linkAptFull(row: UserActivationLinkRow | UserActivationActivationApartmentRow) {
    const base = formatPropertyIdentity(
      {
        apartment_number: row.apartment_number,
        section_code: row.section_code,
        block_code: row.block_code,
      },
      t,
    );
    return row.floor != null ? `${base} · ${row.floor} ${t('common.floor')}` : base;
  }

  function renderOverviewDrilldown(metric: UserActivationOverviewMetric) {
    if (!overview || !dashboard) return null;
    const d = overview.drilldowns;
    const people =
      metric === 'owners'
        ? d.owners
        : metric === 'registered'
          ? d.registered
          : metric === 'active_30'
            ? d.active_30
            : null;
    const apts = metric === 'activation' ? d.activation_apartments : null;
    const linkRows =
      metric === 'links_total'
        ? d.links_total
        : metric === 'links_not_invited'
          ? d.links_not_invited
          : metric === 'links_invite_sent'
            ? d.links_invite_sent
            : metric === 'links_access_active'
              ? d.links_access_active
              : null;

    const count = people?.length ?? apts?.length ?? linkRows?.length ?? 0;
    const expected =
      metric === 'owners'
        ? dashboard.total_owners
        : metric === 'registered'
          ? dashboard.registered
          : metric === 'active_30'
            ? dashboard.active_last_30_days
            : metric === 'activation'
              ? dashboard.properties_with_active_owner
              : metric === 'links_total'
                ? dashboard.links_total
                : metric === 'links_not_invited'
                  ? dashboard.links_not_invited
                  : metric === 'links_invite_sent'
                    ? dashboard.links_invite_sent
                    : dashboard.links_access_active;

    return (
      <div className="space-y-3">
        <button
          type="button"
          className="text-sm font-medium text-accent hover:underline"
          onClick={() => setOverviewMetric(null)}
        >
          {t('admin.uaDrillBack')}
        </button>
        <div>
          <h2 className="text-base font-semibold text-foreground">{metricTitle(metric)}</h2>
          <p className="mt-1 text-xs text-secondary">{metricDefinition(metric)}</p>
          {metric === 'activation' ? (
            <p className="mt-1 text-xs text-secondary">
              {t('admin.uaMetricActiveApartments', {
                n: String(dashboard.properties_with_active_owner),
                total: String(dashboard.properties_total),
              })}{' '}
              · {t('admin.uaDrillDenomHint', { total: String(dashboard.properties_total) })}
            </p>
          ) : null}
          <p className="mt-1 text-xs text-muted">
            {t('admin.uaDrillRecords', { n: String(count) })}
            {count !== expected ? ` · KPI ${expected}` : ''}
          </p>
        </div>

        {count === 0 ? (
          <AdminEmptyState title={t('admin.uaDrillEmpty')} text={t('admin.uaDrillEmptyHint')} />
        ) : people ? (
          <AdminTableShell className="!rounded-xl">
            <table className="w-full table-fixed text-sm max-md:min-w-[640px]">
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={CELL}>{t('admin.uaColOwner')}</th>
                  <th className={CELL}>{t('admin.uaColProperties')}</th>
                  {metric === 'active_30' ? (
                    <th className={CELL}>{t('admin.uaColLastActivity')}</th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {people.map((row) => (
                  <tr key={row.email} className={adminTableRowClass}>
                    <td className={CELL}>
                      <div className="min-w-0">
                        <p className="break-words font-medium leading-5 text-foreground">
                          {userActivationPersonDisplayName(
                            row.display_name,
                            row.email,
                            t('admin.uaNameMissing'),
                          )}
                        </p>
                        <p className="mt-0.5 break-words text-[11px] leading-4 text-muted">
                          {row.email}
                        </p>
                      </div>
                    </td>
                    <td className={CELL}>
                      {row.properties.length === 0 ? (
                        '—'
                      ) : (
                        <ul className="space-y-1">
                          {row.properties.map((p) => (
                            <li key={`${row.email}-${p.property_id}`}>
                              <button
                                type="button"
                                className="block w-full break-words text-left text-sm text-accent hover:underline"
                                onClick={() => openBook(p.property_id)}
                              >
                                {peopleAptLabel(p)}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    {metric === 'active_30' ? (
                      <td className={`${CELL} text-muted`}>
                        {row.last_activity_at
                          ? new Date(row.last_activity_at).toLocaleString(locale)
                          : '—'}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminTableShell>
        ) : apts ? (
          <AdminTableShell className="!rounded-xl">
            <table className="w-full table-fixed text-sm max-md:min-w-[640px]">
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={CELL}>{t('admin.uaColApartment')}</th>
                  <th className={CELL}>{t('admin.uaColBlock')}</th>
                  <th className={CELL}>{t('admin.uaColSection')}</th>
                  <th className={CELL}>{t('admin.uaColFloor')}</th>
                  <th className={CELL}>{t('admin.uaColAccessHolders')}</th>
                  <th className={CELL}>{t('admin.uaColAllOwners')}</th>
                </tr>
              </thead>
              <tbody>
                {apts.map((row) => {
                  const all = row.all_owners?.length ? row.all_owners : row.access_holders;
                  const activeN = all.filter(
                    (h) => h.access_active || h.link_state === 'ACCESS_ACTIVE',
                  ).length;
                  const totalN = all.length;
                  return (
                  <tr
                    key={row.property_id}
                    className={`${adminTableRowClass} cursor-pointer`}
                    tabIndex={0}
                    onClick={() => openBook(row.property_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openBook(row.property_id);
                      }
                    }}
                  >
                    <td className={`${CELL} font-medium text-foreground`}>
                      {linkAptFull(row)}
                      {totalN > 0 ? (
                        <p className="mt-1 text-[11px] font-normal text-secondary">
                          {t('admin.uaActiveOfOwners', {
                            active: String(activeN),
                            total: String(totalN),
                          })}
                        </p>
                      ) : null}
                    </td>
                    <td className={CELL}>{row.block_code || '—'}</td>
                    <td className={CELL}>{row.section_code || '—'}</td>
                    <td className={CELL}>{row.floor != null ? row.floor : '—'}</td>
                    <td className={CELL}>
                      <div className="space-y-1">
                        {row.access_holders.map((h) => (
                          <div key={`${row.property_id}-ah-${h.registry_people_id}`} className="min-w-0">
                            <p className="break-words text-sm font-medium text-foreground">
                              {userActivationPersonDisplayName(
                                h.display_name,
                                h.email,
                                t('admin.uaNameMissing'),
                              )}
                            </p>
                            <p className="break-words text-[11px] text-muted">{h.email}</p>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className={CELL}>
                      <div className="space-y-1.5">
                        {all.map((h) => {
                          const state = h.link_state ?? (h.access_active ? 'ACCESS_ACTIVE' : 'NOT_INVITED');
                          const key =
                            state === 'ACCESS_ACTIVE'
                              ? 'ACCESS_ACTIVE'
                              : state === 'INVITE_SENT'
                                ? 'INVITE_SENT'
                                : state === 'ACCESS_REVOKED'
                                  ? 'ACCESS_REVOKED'
                                  : 'NOT_INVITED';
                          const tone =
                            key === 'ACCESS_ACTIVE'
                              ? 'success'
                              : key === 'INVITE_SENT'
                                ? 'info'
                                : key === 'ACCESS_REVOKED'
                                  ? 'warning'
                                  : 'neutral';
                          return (
                            <div key={`${row.property_id}-all-${h.registry_people_id}`} className="min-w-0">
                              <p className="break-words text-sm font-medium text-foreground">
                                {userActivationPersonDisplayName(
                                  h.display_name,
                                  h.email,
                                  t('admin.uaNameMissing'),
                                )}
                              </p>
                              <p className="break-words text-[11px] text-muted">{h.email}</p>
                              <div className="mt-0.5">
                                <StatusBadge tone={tone} label={t(`admin.uaLinkState_${key}`)} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </AdminTableShell>
        ) : linkRows ? (
          <AdminTableShell className="!rounded-xl">
            <table className="w-full table-fixed text-sm max-md:min-w-[720px]">
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th className={CELL}>{t('admin.uaColApartment')}</th>
                  <th className={CELL}>{t('admin.uaColBlock')}</th>
                  <th className={CELL}>{t('admin.uaColSection')}</th>
                  <th className={CELL}>{t('admin.uaColFloor')}</th>
                  <th className={CELL}>{t('admin.uaColOwner')}</th>
                  <th className={CELL}>{t('admin.uaColState')}</th>
                </tr>
              </thead>
              <tbody>
                {linkRows.map((row) => {
                  const { presentation } = presentLink(row);
                  return (
                  <tr
                    key={`${row.property_id}-${row.registry_people_id}`}
                    className={`${adminTableRowClass} cursor-pointer`}
                    tabIndex={0}
                    onClick={() => openBook(row.property_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openBook(row.property_id);
                      }
                    }}
                  >
                    <td className={`${CELL} font-medium text-foreground`}>{aptLabel(row, t)}</td>
                    <td className={CELL}>{row.block_code || '—'}</td>
                    <td className={CELL}>{row.section_code || '—'}</td>
                    <td className={CELL}>{row.floor != null ? row.floor : '—'}</td>
                    <td className={CELL}>
                      <div className="min-w-0">
                        <p className="break-words font-medium leading-5 text-foreground">
                          {ownerName(row, t)}
                        </p>
                        <p className="mt-0.5 break-words text-[11px] leading-4 text-muted">{row.email}</p>
                      </div>
                    </td>
                    <td className={CELL}>
                      <div className="space-y-1">
                        <StatusBadge
                          tone={presentation.tone}
                          label={statusLabel(presentation)}
                        />
                        {presentation.reason ? (
                          <p className="text-[11px] leading-snug text-warning">{presentation.reason}</p>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </AdminTableShell>
        ) : null}
      </div>
    );
  }

  function renderDeactivationTable() {
    if (loading) return <p className="px-4 py-6 text-sm text-muted">{t('admin.loading')}</p>;
    if (links.length === 0) {
      return (
        <div className="px-3 py-4">
          <AdminEmptyState title={t('admin.uaDeactEmpty')} text={t('admin.uaDeactEmptyHint')} />
        </div>
      );
    }
    return (
      <AdminTableShell className="!rounded-none !border-0 !shadow-none">
        <table className="w-full table-fixed text-sm max-md:min-w-[720px]">
          <thead>
            <tr className={adminTableHeadRowClass}>
              <th className={CELL}>{t('admin.uaColApartment')}</th>
              <th className={CELL}>{t('admin.uaColBlock')}</th>
              <th className={CELL}>{t('admin.uaColSection')}</th>
              <th className={CELL}>{t('admin.uaColOwner')}</th>
              <th className={CELL}>{t('admin.uaColFloor')}</th>
              <th className={CELL}>{t('admin.uaColAccess')}</th>
              <th className={CELL}>{t('admin.uaColRevoke')}</th>
            </tr>
          </thead>
          <tbody>
            {links.map((row) => (
              <tr
                key={`d-${row.property_id}-${row.registry_people_id}`}
                className={`${adminTableRowClass} cursor-pointer`}
                tabIndex={0}
                onClick={() => openBook(row.property_id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBook(row.property_id);
                  }
                }}
              >
                <td className={`${CELL} font-medium text-foreground`}>{aptLabel(row, t)}</td>
                <td className={CELL}>{row.block_code || '—'}</td>
                <td className={CELL}>{row.section_code || '—'}</td>
                <td className={CELL}>
                  <div className="min-w-0">
                    <p className="truncate font-medium leading-5 text-foreground">{ownerName(row, t)}</p>
                    <p className="mt-0.5 truncate text-[11px] leading-4 text-muted">{row.email}</p>
                  </div>
                </td>
                <td className={CELL}>{row.floor != null ? row.floor : '—'}</td>
                <td className={CELL}>
                  <StatusBadge tone="success" label={t('admin.uaAccessHas')} />
                </td>
                  <td
                    className={CELL}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                  <AdminSecondaryButton
                    className="!min-h-0 !px-2.5 !py-1 !text-xs"
                    disabled={busyKey != null || migrationNeeded}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleRevoke(row);
                    }}
                  >
                    {busyKey === `rev-${row.registry_people_id}`
                      ? t('common.saving')
                      : t('admin.uaRevokeAction')}
                  </AdminSecondaryButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </AdminTableShell>
    );
  }

  return (
    <div className="space-y-4">
      {dialog}
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? (
        <AdminInlineAlert tone="success" onDismiss={() => setSuccess(null)}>
          {success}
        </AdminInlineAlert>
      ) : null}
      {migrationNeeded ? (
        <AdminInlineAlert tone="warning">{t('admin.uaMigrationNeeded')}</AdminInlineAlert>
      ) : null}

      <div className={`${adminCardClass} overflow-hidden p-4 md:p-5`}>
        <SectionPanelTabs
          aria-label={t('admin.uaTitle')}
          value={panelTab}
          onChange={(id) => {
            const tab = id as PanelTab;
            setPanelTab(tab);
            setOverviewMetric(null);
            setError(null);
            setSuccess(null);
            persistFilters({ tab });
          }}
          items={panelItems}
        />

        {panelTab === 'overview' ? (
          <div className="mt-4 space-y-5">
            {dashboard && overview ? (
              overviewMetric ? (
                renderOverviewDrilldown(overviewMetric)
              ) : (
              <>
                <AdminOwnerFirstEntryReviews
                  supabase={supabase}
                  onOpenBook={onOpenBook}
                />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <SummaryMetric
                    icon={Users}
                    label={t('admin.uaMetricTotal')}
                    value={String(dashboard.total_owners)}
                    onOpen={() => setOverviewMetric('owners')}
                  />
                  <SummaryMetric
                    icon={UserPlus}
                    label={t('admin.uaMetricRegistered')}
                    value={String(dashboard.registered)}
                    onOpen={() => setOverviewMetric('registered')}
                  />
                  <SummaryMetric
                    icon={CalendarDays}
                    label={t('admin.uaMetricActive30')}
                    value={String(dashboard.active_last_30_days)}
                    onOpen={() => setOverviewMetric('active_30')}
                  />
                  <SummaryMetric
                    icon={Zap}
                    label={t('admin.uaMetricActivationPct')}
                    value={`${formatActivationPercent(
                      dashboard.properties_with_active_owner,
                      dashboard.properties_total,
                    )}%`}
                    secondary={t('admin.uaMetricActiveApartments', {
                      n: String(dashboard.properties_with_active_owner),
                      total: String(dashboard.properties_total),
                    })}
                    onOpen={() => setOverviewMetric('activation')}
                  />
                </div>
                <p className="flex items-start gap-1.5 text-xs text-muted">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                  <span>{t('admin.uaMetricActivationHint')}</span>
                </p>

                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {t('admin.uaLinksGroupTitle')}
                  </h2>
                  <p className="mt-0.5 text-xs text-secondary">{t('admin.uaLinksGroupLead')}</p>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    <SummaryMetric
                      icon={Link2}
                      label={t('admin.uaMetricLinksTotal')}
                      value={String(dashboard.links_total)}
                      onOpen={() => setOverviewMetric('links_total')}
                    />
                    <SummaryMetric
                      icon={Send}
                      label={t('admin.uaMetricLinksNotInvited')}
                      value={String(dashboard.links_not_invited)}
                      onOpen={() => setOverviewMetric('links_not_invited')}
                    />
                    <SummaryMetric
                      icon={Mail}
                      label={t('admin.uaMetricLinksInviteSent')}
                      value={String(dashboard.links_invite_sent)}
                      onOpen={() => setOverviewMetric('links_invite_sent')}
                    />
                    <SummaryMetric
                      icon={Users}
                      label={t('admin.uaMetricLinksActive')}
                      value={String(dashboard.links_access_active)}
                      onOpen={() => setOverviewMetric('links_access_active')}
                    />
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <button
                    type="button"
                    className="rounded-xl border border-border bg-surface px-4 py-4 text-left hover:bg-hover/40"
                    onClick={() => {
                      setPanelTab('activation');
                      persistFilters({ tab: 'activation' });
                    }}
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/10 text-accent">
                      <Send className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-foreground">{t('admin.uaNavInvitesTitle')}</p>
                    <p className="mt-1 text-xs text-secondary">{t('admin.uaNavInvitesText')}</p>
                    <p className="mt-3 text-sm font-medium text-accent">{t('admin.uaGoActivation')}</p>
                  </button>
                  <button
                    type="button"
                    className="rounded-xl border border-border bg-surface px-4 py-4 text-left hover:bg-hover/40"
                    onClick={() => {
                      setPanelTab('deactivation');
                      persistFilters({ tab: 'deactivation' });
                    }}
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/10 text-accent">
                      <Users className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                    </div>
                    <p className="mt-3 text-sm font-semibold text-foreground">{t('admin.uaNavAccessTitle')}</p>
                    <p className="mt-1 text-xs text-secondary">{t('admin.uaNavAccessText')}</p>
                    <p className="mt-3 text-sm font-medium text-accent">{t('admin.uaGoDeactivation')}</p>
                  </button>
                </div>

                <p className="flex items-start gap-1.5 text-xs text-muted">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                  <span>{t('admin.uaOneAccountManyApts')}</span>
                </p>
              </>
              )
            ) : loading ? (
              <p className="text-sm text-muted">{t('admin.loading')}</p>
            ) : null}
          </div>
        ) : null}

        {panelTab === 'activation' ? (
          <div className="mt-3">
            {renderFilters('activation')}
            {renderActivationTable()}
            <p className="flex items-start gap-1.5 px-3 py-2.5 text-xs text-muted lg:px-4">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span>{t('admin.uaRowOpensBook')}</span>
            </p>
          </div>
        ) : null}

        {panelTab === 'deactivation' ? (
          <div className="mt-3">
            <p className="mb-2 flex items-start gap-1.5 px-0.5 text-xs text-secondary">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span>{t('admin.uaDeactLead')}</span>
            </p>
            {renderFilters('deactivation')}
            {renderDeactivationTable()}
            <p className="flex items-start gap-1.5 px-3 py-2.5 text-xs text-muted lg:px-4">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span>{t('admin.uaRowOpensBook')}</span>
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CalendarDays, Info, Search, UserPlus, Users, Zap } from 'lucide-react';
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
  adminFieldClass,
  adminTableHeadRowClass,
  adminTableRowClass,
} from '@/components/admin/AdminUi';
import { Tooltip } from '@/components/ui/Tooltip';
import { buildInviteAbsoluteUrl } from '@/lib/publicAppUrl';
import {
  USER_ACTIVATION_ONLINE_MINUTES,
  activationStateTone,
  canSeeUserActivationAdmin,
  createUserActivationReminder,
  fetchUserActivationDashboard,
  fetchUserActivationList,
  resolveUserActivationRowAction,
  type UserActivationDashboard,
  type UserActivationFilter,
  type UserActivationInviteBlockReason,
  type UserActivationPropertyRef,
  type UserActivationRow,
} from '@/lib/userActivation';

const FILTERS: UserActivationFilter[] = [
  'all',
  'not_invited',
  'invited',
  'registered',
  'never_logged_in',
  'first_login',
  'active',
  'dormant',
  'needs_attention',
];

/** Shared header/body cell: same padding, left-aligned, top-aligned for multi-line rows. */
const CELL = 'overflow-hidden px-3 py-2.5 text-left align-top';

/** Compact date/time; omit year when it matches the current year. */
function formatCompactDateTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString(undefined, {
    ...(sameYear ? {} : { year: 'numeric' as const }),
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function apartmentLabel(p: UserActivationPropertyRef): string {
  return p.apartment_number?.trim() || String(p.property_id);
}

/** Natural ascending sort for apartment labels (2, 10, 11 — not 10, 11, 2). */
function sortApartmentLabels(labels: string[]): string[] {
  return [...labels].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }),
  );
}

function formatCompactApartments(
  properties: UserActivationPropertyRef[],
  maxVisible = 3,
): { label: string; title: string } {
  if (!properties.length) return { label: '—', title: '' };
  const labels = sortApartmentLabels(properties.map(apartmentLabel));
  const title = labels.join(', ');
  if (labels.length <= maxVisible) return { label: title, title };
  const shown = labels.slice(0, maxVisible).join(', ');
  return { label: `${shown} +${labels.length - maxVisible}`, title };
}

function SummaryMetric({
  icon: Icon,
  label,
  value,
  secondary,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  secondary?: string;
}) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border/80 bg-surface px-3 py-3 shadow-card sm:px-4">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent">
        <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[11px] leading-tight text-muted">{label}</p>
        <p className="mt-0.5 text-xl font-semibold tabular-nums leading-none text-foreground">{value}</p>
        {secondary ? (
          <p className="mt-1 truncate text-[11px] leading-tight text-secondary">{secondary}</p>
        ) : null}
      </div>
    </div>
  );
}

export function AdminUserActivation({
  supabase,
  staffRole,
}: {
  supabase: SupabaseClient<Database>;
  staffRole: string;
}) {
  const { t, locale } = useI18n();
  const canSee = canSeeUserActivationAdmin(staffRole);

  const [dashboard, setDashboard] = useState<UserActivationDashboard | null>(null);
  const [rows, setRows] = useState<UserActivationRow[]>([]);
  const [approvedPropertyIds, setApprovedPropertyIds] = useState<Set<number>>(() => new Set());
  const [filter, setFilter] = useState<UserActivationFilter>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [migrationNeeded, setMigrationNeeded] = useState(false);

  const stateLabel = useCallback(
    (state: string) => {
      const key = `admin.uaState_${state}` as const;
      const v = t(key);
      return v === key ? state : v;
    },
    [t],
  );

  const filterLabel = useCallback(
    (f: UserActivationFilter) => {
      const key = `admin.uaFilter_${f}` as const;
      const v = t(key);
      return v === key ? f : v;
    },
    [t],
  );

  const blockReasonText = useCallback(
    (reason: UserActivationInviteBlockReason) => {
      if (reason === 'no_email') return t('admin.bookInviteMissingEmail');
      if (reason === 'no_property') return t('admin.uaInviteReasonNoProperty');
      // Same gate as Book invites tab / admin_create_property_invite card_not_approved.
      return t('admin.bookInviteAfterApprove');
    },
    [t],
  );

  const load = useCallback(async () => {
    if (!canSee) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [dash, list] = await Promise.all([
        fetchUserActivationDashboard(supabase),
        fetchUserActivationList(supabase, filter, search),
      ]);
      setDashboard(dash);
      setRows(list);

      const propertyIds = [
        ...new Set(
          list.flatMap((r) => r.properties.map((p) => p.property_id)).filter((id) => Number.isFinite(id) && id > 0),
        ),
      ];
      if (propertyIds.length === 0) {
        setApprovedPropertyIds(new Set());
      } else {
        const { data: props, error: propsErr } = await supabase
          .from('properties')
          .select('id, book_card_approved_at')
          .in('id', propertyIds);
        if (propsErr) throw propsErr;
        const approved = new Set<number>();
        for (const p of props ?? []) {
          if (p.book_card_approved_at) approved.add(p.id);
        }
        setApprovedPropertyIds(approved);
      }
      setMigrationNeeded(false);
    } catch (e) {
      const err = e as { message?: string };
      if (
        isMissingRelation(err, 'user_activation') ||
        isMissingRelation(err, 'admin_user_activation_dashboard')
      ) {
        setMigrationNeeded(true);
        setError(t('admin.uaMigrationNeeded'));
      } else {
        setError(ownerVisibleError(e, t('admin.errGeneric')));
      }
    } finally {
      setLoading(false);
    }
  }, [canSee, filter, search, supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function runRowAction(row: UserActivationRow) {
    const action = resolveUserActivationRowAction(row, approvedPropertyIds);
    if (!action.enabled) {
      const reason = action.blockReason
        ? blockReasonText(action.blockReason)
        : t('admin.uaInviteConditionsHint');
      setError(t('admin.uaInviteUnavailable', { reason }));
      return;
    }
    setBusyEmail(row.email);
    setError(null);
    setSuccess(null);
    try {
      const result = await createUserActivationReminder(supabase, {
        ownerEmail: row.email,
        reminderType: action.resendInvite ? 'invite_resend' : 'activation_nudge',
        propertyId: action.propertyId,
        resendInvite: action.resendInvite,
        locale,
      });
      if (result.invite_token) {
        const link = buildInviteAbsoluteUrl(result.invite_token);
        try {
          await navigator.clipboard.writeText(link);
          setSuccess(
            `${t('admin.bookInviteLinkCopied')} ${t('admin.uaReminderCreated', { status: result.delivery_status })}`,
          );
        } catch {
          setSuccess(`${t('admin.uaReminderCreated', { status: result.delivery_status })} ${link}`);
        }
      } else {
        setSuccess(t('admin.uaReminderCreated', { status: result.delivery_status }));
      }
      await load();
    } catch (e) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setBusyEmail(null);
    }
  }

  if (!canSee) {
    return <AdminEmptyState title={t('admin.uaTitle')} text={t('admin.uaAccessDenied')} />;
  }

  return (
    <div className="space-y-4">
      {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
      {success ? (
        <AdminInlineAlert tone="success" onDismiss={() => setSuccess(null)}>
          {success}
        </AdminInlineAlert>
      ) : null}
      {migrationNeeded ? (
        <AdminInlineAlert tone="warning">{t('admin.uaMigrationNeeded')}</AdminInlineAlert>
      ) : null}

      {dashboard ? (
        <div className="space-y-2">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryMetric
              icon={Users}
              label={t('admin.uaMetricTotal')}
              value={String(dashboard.total_owners)}
            />
            <SummaryMetric
              icon={UserPlus}
              label={t('admin.uaMetricRegistered')}
              value={String(dashboard.registered)}
            />
            <SummaryMetric
              icon={CalendarDays}
              label={t('admin.uaMetricActive30')}
              value={String(dashboard.active_last_30_days)}
            />
            <SummaryMetric
              icon={Zap}
              label={t('admin.uaMetricActivationPct')}
              value={`${dashboard.activation_percent}%`}
              secondary={t('admin.uaMetricActiveApartments', {
                n: String(dashboard.properties_with_active_owner),
                total: String(dashboard.properties_total),
              })}
            />
          </div>
          <p className="px-0.5 text-xs leading-relaxed text-secondary">
            <span>
              {t('admin.uaMetricInvited')}{' '}
              <span className="font-semibold tabular-nums text-foreground">{dashboard.invited}</span>
            </span>
            <span className="mx-1.5 text-muted" aria-hidden>
              ·
            </span>
            <span>
              {t('admin.uaMetricFirstLogin')}{' '}
              <span className="font-semibold tabular-nums text-foreground">
                {dashboard.first_login_completed}
              </span>
            </span>
            <span className="mx-1.5 text-muted" aria-hidden>
              ·
            </span>
            <span className={dashboard.never_logged_in > 0 ? 'text-danger' : undefined}>
              {t('admin.uaMetricNeverLogin')}{' '}
              <span className="font-semibold tabular-nums">
                {dashboard.never_logged_in}
              </span>
            </span>
            <span className="mx-1.5 text-muted" aria-hidden>
              ·
            </span>
            <span className={dashboard.dormant > 0 ? 'text-danger' : undefined}>
              {t('admin.uaMetricDormant')}{' '}
              <span className="font-semibold tabular-nums">{dashboard.dormant}</span>
            </span>
          </p>
          <p className="sr-only">
            {t('admin.uaOnlineHint', { minutes: String(USER_ACTIVATION_ONLINE_MINUTES) })}
          </p>
        </div>
      ) : null}

      <section className={`${adminCardClass} overflow-hidden`}>
        <div className="flex flex-col gap-2 border-b border-border px-3 py-3 sm:flex-row sm:items-center lg:px-4">
          <label className="grid min-w-0 shrink-0 gap-1 text-[11px] text-muted sm:max-w-[13rem]">
            <span className="sr-only">{t('admin.uaColState')}</span>
            <select
              className={adminFieldClass}
              value={filter}
              onChange={(e) => setFilter(e.target.value as UserActivationFilter)}
              aria-label={t('admin.uaColState')}
            >
              {FILTERS.map((f) => (
                <option key={f} value={f}>
                  {filterLabel(f)}
                </option>
              ))}
            </select>
          </label>
          <label className="relative grid min-w-0 flex-1 gap-1 text-[11px] text-muted">
            <span className="sr-only">{t('admin.uaSearch')}</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              strokeWidth={1.75}
              aria-hidden
            />
            <input
              className={`${adminFieldClass} pl-9`}
              value={search}
              placeholder={t('admin.uaSearchPh')}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t('admin.uaSearch')}
            />
          </label>
          <p className="flex min-w-0 items-start gap-1.5 text-[11px] leading-snug text-muted sm:max-w-[16rem] lg:max-w-[18rem]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
            <span>{t('admin.uaInviteConditionsHint')}</span>
          </p>
        </div>

        {loading ? (
          <p className="px-4 py-6 text-sm text-muted">{t('admin.loading')}</p>
        ) : rows.length === 0 ? (
          <div className="px-3 py-4">
            <AdminEmptyState title={t('admin.uaEmpty')} text={t('admin.uaEmptyHint')} />
          </div>
        ) : (
          <AdminTableShell className="!rounded-none !border-0 !shadow-none">
            <table className="w-full table-fixed text-sm max-md:min-w-[640px]">
              <colgroup>
                <col style={{ width: '28%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '14%' }} />
                <col style={{ width: '18%' }} />
              </colgroup>
              <thead>
                <tr className={adminTableHeadRowClass}>
                  <th scope="col" className={CELL}>
                    {t('admin.uaColOwner')}
                  </th>
                  <th scope="col" className={CELL}>
                    {t('admin.uaColApartment')}
                  </th>
                  <th scope="col" className={CELL}>
                    {t('admin.uaColState')}
                  </th>
                  <th scope="col" className={CELL}>
                    {t('admin.uaColLastLogin')}
                  </th>
                  <th scope="col" className={CELL}>
                    {t('admin.uaColLastActivity')}
                  </th>
                  <th scope="col" className={`${CELL} text-right`}>
                    <span className="sr-only">{t('admin.uaColActions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const apts = formatCompactApartments(row.properties);
                  const lastLoginAt = formatCompactDateTime(row.last_login_at);
                  const activityAt = formatCompactDateTime(row.last_activity_at);
                  const action = resolveUserActivationRowAction(row, approvedPropertyIds);
                  const actionLabel =
                    action.kind === 'invite' ? t('admin.uaActionInvite') : t('admin.uaActionRemind');
                  const unavailable =
                    !action.enabled && action.blockReason
                      ? t('admin.uaInviteUnavailable', {
                          reason: blockReasonText(action.blockReason),
                        })
                      : null;

                  return (
                    <tr key={row.email} className={adminTableRowClass}>
                      <td className={CELL}>
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium leading-5 text-foreground">
                              {row.display_name}
                            </span>
                            {row.needs_attention ? (
                              <span
                                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-warning"
                                title={t('admin.uaNeedsAttention')}
                                aria-label={t('admin.uaNeedsAttention')}
                              />
                            ) : null}
                          </div>
                          <p
                            className="mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] leading-4 text-muted"
                            title={row.email}
                          >
                            {row.email}
                          </p>
                        </div>
                      </td>
                      <td className={CELL}>
                        <p
                          className="truncate text-xs leading-5 text-secondary"
                          title={apts.title || undefined}
                        >
                          {apts.label === '—' ? '—' : `№${apts.label}`}
                        </p>
                      </td>
                      <td className={CELL}>
                        <div className="flex justify-start">
                          <StatusBadge
                            tone={activationStateTone(row.activation_state)}
                            label={stateLabel(row.activation_state)}
                          />
                        </div>
                      </td>
                      <td className={CELL}>
                        <span className="truncate text-xs leading-5 text-secondary">
                          {lastLoginAt ?? '—'}
                        </span>
                      </td>
                      <td className={CELL}>
                        <div className="flex min-w-0 flex-col items-start gap-1">
                          <span className="truncate text-xs leading-5 text-secondary">
                            {activityAt ?? '—'}
                          </span>
                          {row.recently_active ? (
                            <StatusBadge tone="success" label={t('admin.uaOnlineLabel')} />
                          ) : null}
                        </div>
                      </td>
                      <td className={CELL}>
                        <div className="flex min-w-0 items-center justify-end gap-1.5">
                          <AdminSecondaryButton
                            className="!min-h-0 !shrink-0 !justify-center !rounded-lg !px-2.5 !py-1 !text-xs"
                            disabled={
                              busyEmail === row.email || migrationNeeded || !action.enabled
                            }
                            aria-disabled={
                              busyEmail === row.email || migrationNeeded || !action.enabled
                            }
                            title={unavailable ?? undefined}
                            onClick={() => void runRowAction(row)}
                          >
                            {actionLabel}
                          </AdminSecondaryButton>
                          {unavailable ? (
                            <Tooltip content={unavailable}>
                              <button
                                type="button"
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                                aria-label={unavailable}
                              >
                                <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                              </button>
                            </Tooltip>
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
      </section>
    </div>
  );
}

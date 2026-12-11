'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import {
  isPollAcceptingVotes,
  ownerHasVotedOnPoll,
  type OwnerPollBallotParty,
  type Poll,
  type PollVote,
} from '@/lib/polls';
import type { FinanceTab, MeterTab } from '@/components/account/OwnerUtilities';
import type { SupportFeeAssessment } from '@/lib/supportFeeAnnual';
import { formatEurAmount } from '@/lib/supportFeeAnnual';
import {
  balanceTone,
  emptyBalance,
  formatEur,
  type UtilityBalance,
  type WaterMeter,
} from '@/lib/utilities';

type OccupancyStatus = 'owner' | 'standby' | 'rented';
type Announcement = Database['public']['Tables']['announcements']['Row'];

function firstBalance(data: UtilityBalance[] | UtilityBalance | null | undefined): UtilityBalance {
  const row = !data ? null : Array.isArray(data) ? data[0] ?? null : data;
  return row ? { ...emptyBalance(), ...row } : emptyBalance();
}

function statusLabel(
  balance: number,
  t: (key: 'account.utilStatusDebt' | 'account.utilStatusOver' | 'account.utilStatusSettled') => string,
) {
  const tone = balanceTone(balance);
  if (tone === 'debt') return t('account.utilStatusDebt');
  if (tone === 'over') return t('account.utilStatusOver');
  return t('account.utilStatusSettled');
}

function amountClass(balance: number) {
  if (balance > 0) return 'text-danger';
  if (balance < 0) return 'text-success';
  return 'text-foreground';
}

export function OwnerOverview({
  supabase,
  property,
  waterEnabled,
  electricityEnabled,
  capitalEnabled = true,
  internetEnabled = true,
  supportFeeEnabled = true,
  pollsEnabled = true,
  announcementsEnabled = true,
  requestsEnabled = true,
  chatEnabled = true,
  supportDebt,
  supportOver,
  supportAssessment,
  occupancyStatus: _occupancyStatus,
  polls,
  pollVotes,
  votingParty = null,
  announcements = [],
  announcementReadIds,
  openRequestsCount,
  unreadChatCount,
  electricMeter,
  onOpenFinance,
  onOpenMeters,
  onOpenPolls,
  onOpenAnnouncements,
  onOpenRequests,
  onOpenChat,
  guestLimited = false,
  guestRelationLabel = null,
}: {
  supabase: SupabaseClient<Database>;
  property: {
    id: number;
    apartment_number: string | number | null;
    area_sqm?: number | null;
    floor?: number | null;
    section_code?: string | null;
    block_code?: string | null;
  };
  waterEnabled: boolean;
  electricityEnabled: boolean;
  capitalEnabled?: boolean;
  internetEnabled?: boolean;
  supportFeeEnabled?: boolean;
  pollsEnabled?: boolean;
  announcementsEnabled?: boolean;
  requestsEnabled?: boolean;
  chatEnabled?: boolean;
  documentsEnabled?: boolean;
  meetingsEnabled?: boolean;
  supportDebt: number;
  supportOver: number;
  supportAssessment: SupportFeeAssessment | null;
  occupancyStatus: OccupancyStatus;
  polls: Poll[];
  pollVotes: PollVote[];
  /** Current owner's party on this apartment — shared ownership ballots are per party. */
  votingParty?: OwnerPollBallotParty | null;
  announcements?: Announcement[];
  announcementReadIds?: ReadonlySet<number>;
  openRequestsCount: number;
  unreadChatCount: number;
  electricLastDay?: number | null;
  electricLastNight?: number | null;
  electricLastDate?: string | null;
  electricMeter: { id?: number | string; meter_number?: string | null } | null;
  onOpenFinance: (tab: FinanceTab) => void;
  onOpenMeters: (tab: MeterTab) => void;
  onOpenApartment?: () => void;
  /** Opens Связь и новости → Опросы; optional poll id expands that card. */
  onOpenPolls: (pollId?: number) => void;
  onOpenAnnouncements?: () => void;
  onOpenRequests: () => void;
  onOpenChat: () => void;
  onOpenDocuments?: () => void;
  onOpenMeetings?: () => void;
  onOpenDecisions?: () => void;
  guestLimited?: boolean;
  guestRelationLabel?: string | null;
}) {
  void _occupancyStatus;
  const { t } = useI18n();
  const showSupport = !guestLimited && supportFeeEnabled;
  const showWater = !guestLimited && waterEnabled;
  const showElectricity = !guestLimited && electricityEnabled;
  const showCapital = !guestLimited && capitalEnabled;
  const showInternet = !guestLimited && internetEnabled;
  const showPolls = !guestLimited && pollsEnabled;
  const showAnnouncements = !guestLimited && announcementsEnabled;
  const [extrasLoading, setExtrasLoading] = useState(true);
  const [waterBalance, setWaterBalance] = useState<UtilityBalance | null>(null);
  const [electricityBalance, setElectricityBalance] = useState<UtilityBalance | null>(null);
  const [capitalBalance, setCapitalBalance] = useState<UtilityBalance | null>(null);
  const [internetBalance, setInternetBalance] = useState<UtilityBalance | null>(null);
  const [waterLoadFailed, setWaterLoadFailed] = useState(false);
  const [electricityLoadFailed, setElectricityLoadFailed] = useState(false);
  const [capitalLoadFailed, setCapitalLoadFailed] = useState(false);
  const [internetLoadFailed, setInternetLoadFailed] = useState(false);
  const [waterMeter, setWaterMeter] = useState<WaterMeter | null>(null);
  const [depositBalance, setDepositBalance] = useState<number | null>(null);
  const [depositLoadFailed, setDepositLoadFailed] = useState(false);

  const loadExtras = useCallback(async () => {
    setExtrasLoading(true);
    setWaterLoadFailed(false);
    setElectricityLoadFailed(false);
    setCapitalLoadFailed(false);
    setInternetLoadFailed(false);
    setDepositLoadFailed(false);
    try {
      if (guestLimited) {
        setCapitalBalance(null);
        setInternetBalance(null);
        setWaterBalance(null);
        setElectricityBalance(null);
        setWaterMeter(null);
        setDepositBalance(null);
        return;
      }
      const jobs: Promise<unknown>[] = [];
      jobs.push(
        Promise.resolve(
          supabase.rpc('get_owner_deposit_balance' as never, {
            p_property_id: property.id,
          } as never),
        ).then((res) => {
          if (res.error) {
            setDepositBalance(null);
            setDepositLoadFailed(true);
          } else {
            const row = Array.isArray(res.data) ? res.data[0] : res.data;
            setDepositBalance(Number((row as { balance_eur?: number } | null)?.balance_eur ?? 0));
            setDepositLoadFailed(false);
          }
        }),
      );
      if (showCapital) {
        jobs.push(
          Promise.resolve(supabase.rpc('get_capital_repair_balance', { p_property_id: property.id })).then(
            (capRes) => {
              if (!capRes.error) {
                setCapitalBalance(firstBalance(capRes.data as UtilityBalance[] | null));
                setCapitalLoadFailed(false);
              } else {
                setCapitalBalance(null);
                setCapitalLoadFailed(true);
              }
            },
          ),
        );
      } else {
        setCapitalBalance(null);
        setCapitalLoadFailed(false);
      }
      if (showInternet) {
        jobs.push(
          Promise.resolve(supabase.rpc('get_internet_balance', { p_property_id: property.id })).then(
            (netRes) => {
              if (!netRes.error) {
                setInternetBalance(firstBalance(netRes.data as UtilityBalance[] | null));
                setInternetLoadFailed(false);
              } else {
                setInternetBalance(null);
                setInternetLoadFailed(true);
              }
            },
          ),
        );
      } else {
        setInternetBalance(null);
        setInternetLoadFailed(false);
      }
      if (showWater) {
        jobs.push(
          (async () => {
            const [meterRes, waterBalRes] = await Promise.all([
              supabase
                .from('water_meters')
                .select('*')
                .eq('property_id', property.id)
                .is('retired_at', null)
                .maybeSingle(),
              supabase.rpc('get_water_balance', { p_property_id: property.id }),
            ]);
            setWaterMeter((meterRes.data as WaterMeter | null) ?? null);
            if (!waterBalRes.error) {
              setWaterBalance(firstBalance(waterBalRes.data as UtilityBalance[] | null));
              setWaterLoadFailed(false);
            } else {
              setWaterBalance(null);
              setWaterLoadFailed(true);
            }
          })(),
        );
      } else {
        setWaterBalance(null);
        setWaterLoadFailed(false);
        setWaterMeter(null);
      }
      if (showElectricity) {
        jobs.push(
          Promise.resolve(supabase.rpc('get_electricity_balance', { p_property_id: property.id })).then(
            (elRes) => {
              if (!elRes.error) {
                setElectricityBalance(firstBalance(elRes.data as UtilityBalance[] | null));
                setElectricityLoadFailed(false);
              } else {
                setElectricityBalance(null);
                setElectricityLoadFailed(true);
              }
            },
          ),
        );
      } else {
        setElectricityBalance(null);
        setElectricityLoadFailed(false);
      }
      await Promise.all(jobs);
    } catch {
      setWaterBalance(null);
      setElectricityBalance(null);
      setCapitalBalance(null);
      setInternetBalance(null);
      setDepositBalance(null);
      setWaterLoadFailed(true);
      setElectricityLoadFailed(true);
      setCapitalLoadFailed(true);
      setInternetLoadFailed(true);
      setDepositLoadFailed(true);
      setWaterMeter(null);
    } finally {
      setExtrasLoading(false);
    }
  }, [
    property.id,
    supabase,
    guestLimited,
    showWater,
    showElectricity,
    showCapital,
    showInternet,
  ]);

  useEffect(() => {
    void loadExtras();
  }, [loadExtras]);

  const supportNet = supportDebt > 0 ? supportDebt : supportOver > 0 ? -supportOver : 0;
  const waterDebt = waterBalance != null ? Number(waterBalance.balance_eur) : null;
  const electricityDebt = electricityBalance != null ? Number(electricityBalance.balance_eur) : null;
  const capitalDebt = capitalBalance != null ? Number(capitalBalance.balance_eur) : null;
  const internetDebt = internetBalance != null ? Number(internetBalance.balance_eur) : null;

  function kpiAmount(debt: number | null, failed: boolean) {
    if (extrasLoading) return t('common.loading');
    if (failed || debt == null) return '—';
    return formatEur(Math.abs(debt));
  }
  function kpiStatus(debt: number | null, failed: boolean) {
    if (extrasLoading) return '—';
    if (failed || debt == null) return '—';
    return statusLabel(debt, t);
  }
  function kpiAmountClass(debt: number | null, failed: boolean) {
    if (extrasLoading || failed || debt == null) return 'text-muted';
    return amountClass(debt);
  }

  const activePolls = useMemo(() => polls.filter((p) => isPollAcceptingVotes(p)), [polls]);
  const unvotedPolls = useMemo(() => {
    const party: OwnerPollBallotParty =
      votingParty ?? { property_id: property.id, registry_people_id: null };
    return activePolls.filter((p) => !ownerHasVotedOnPoll(pollVotes, p.id, party));
  }, [activePolls, pollVotes, property.id, votingParty]);

  const recentAnnouncements = useMemo(() => {
    const sorted = [...announcements].sort((a, b) =>
      String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')),
    );
    if (!announcementReadIds) return sorted.slice(0, 3);
    const unread = sorted.filter((a) => !announcementReadIds.has(a.id));
    return (unread.length > 0 ? unread : sorted).slice(0, 3);
  }, [announcements, announcementReadIds]);

  const unreadAnnouncementCount = useMemo(() => {
    if (!announcementReadIds) return 0;
    return announcements.reduce((n, a) => (announcementReadIds.has(a.id) ? n : n + 1), 0);
  }, [announcements, announcementReadIds]);

  // Debt amounts live only in finance cards (once). Attention = actionable items.
  const attention: Array<{ key: string; title: string; detail: string; onClick: () => void }> = [];
  if (showWater && !extrasLoading && !waterMeter) {
    attention.push({
      key: 'no-water-meter',
      title: t('account.meterTabWater'),
      detail: t('account.utilNoMeter'),
      onClick: () => onOpenMeters('water'),
    });
  }
  if (showElectricity && !electricMeter) {
    attention.push({
      key: 'no-el-meter',
      title: t('account.meterTabElectricity'),
      detail: t('account.elNoMeter'),
      onClick: () => onOpenMeters('electricity'),
    });
  }
  if (showPolls) {
    for (const poll of unvotedPolls.slice(0, 3)) {
      attention.push({
        key: `poll-${poll.id}`,
        title: poll.title?.trim() || t('account.polls'),
        detail: t('account.pollNotVoted'),
        onClick: () => onOpenPolls(poll.id),
      });
    }
  }
  if (requestsEnabled && openRequestsCount > 0) {
    attention.push({
      key: 'requests',
      title: t('account.requests'),
      detail: t('account.openRequests') + `: ${openRequestsCount}`,
      onClick: onOpenRequests,
    });
  }
  if (chatEnabled && unreadChatCount > 0) {
    attention.push({
      key: 'chat',
      title: t('account.chat'),
      detail: t('account.overviewUnreadChat', { n: String(unreadChatCount) }),
      onClick: onOpenChat,
    });
  }

  const financeCards: Array<{
    key: string;
    title: string;
    amount: string;
    amountClass: string;
    status: string;
    hint?: string | null;
    onClick: () => void;
  }> = [];
  if (showSupport) {
    financeCards.push({
      key: 'support',
      title: t('account.financeTabSupport'),
      amount: formatEur(Math.abs(supportNet)),
      amountClass: amountClass(supportNet),
      status: statusLabel(supportNet, t),
      hint: supportAssessment
        ? `${t('account.supportFee')} ${supportAssessment.billing_year}${
            Number(supportAssessment.remaining_due) > 0
              ? ` · ${t('account.sfDue')} ${formatEurAmount(supportAssessment.remaining_due)}`
              : ` · ${t('account.paid')}`
          } · ${t('account.sfMore')}`
        : null,
      onClick: () => onOpenFinance('support'),
    });
  }
  if (showWater) {
    financeCards.push({
      key: 'water',
      title: t('account.financeTabWater'),
      amount: kpiAmount(waterDebt, waterLoadFailed),
      amountClass: kpiAmountClass(waterDebt, waterLoadFailed),
      status: kpiStatus(waterDebt, waterLoadFailed),
      onClick: () => onOpenFinance('water'),
    });
  }
  if (showCapital) {
    financeCards.push({
      key: 'capital',
      title: t('account.financeTabCapital'),
      amount: kpiAmount(capitalDebt, capitalLoadFailed),
      amountClass: kpiAmountClass(capitalDebt, capitalLoadFailed),
      status: kpiStatus(capitalDebt, capitalLoadFailed),
      onClick: () => onOpenFinance('capital'),
    });
  }
  if (showInternet) {
    financeCards.push({
      key: 'internet',
      title: t('account.financeTabInternet'),
      amount: kpiAmount(internetDebt, internetLoadFailed),
      amountClass: kpiAmountClass(internetDebt, internetLoadFailed),
      status: kpiStatus(internetDebt, internetLoadFailed),
      onClick: () => onOpenFinance('internet'),
    });
  }
  if (showElectricity) {
    financeCards.push({
      key: 'electricity',
      title: t('account.financeTabElectricity'),
      amount: kpiAmount(electricityDebt, electricityLoadFailed),
      amountClass: kpiAmountClass(electricityDebt, electricityLoadFailed),
      status: kpiStatus(electricityDebt, electricityLoadFailed),
      onClick: () => onOpenFinance('electricity'),
    });
  }
  if (!guestLimited) {
    financeCards.push({
      key: 'deposit',
      title: t('account.financeTabDeposit'),
      amount: depositLoadFailed
        ? '—'
        : extrasLoading
          ? '…'
          : formatEur(Math.max(0, Number(depositBalance ?? 0))),
      amountClass:
        depositLoadFailed || extrasLoading
          ? 'text-muted'
          : Number(depositBalance ?? 0) > 0
            ? 'text-success'
            : 'text-foreground',
      status: depositLoadFailed
        ? '—'
        : extrasLoading
          ? t('common.loading')
          : t('account.depositBalance'),
      onClick: () => onOpenFinance('deposit'),
    });
  }

  const panel = 'flex flex-col rounded-xl border border-border bg-background';
  const financeTile =
    'flex min-h-[6.5rem] flex-col justify-between rounded-xl border border-border bg-background px-3 py-3 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

  return (
    <div className="space-y-3 md:space-y-4">
      {guestLimited ? (
        <p className="rounded-xl border border-accent/20 bg-accent-bg px-3 py-2 text-sm text-accent">
          {t('account.guestModeBanner')}
          {guestRelationLabel ? ` · ${guestRelationLabel}` : ''}
        </p>
      ) : null}

      {/* Top: finance 2×N compact cards | attention */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
        <section className="min-w-0 space-y-2">
          <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-muted">
            {t('account.finance')}
          </p>
          {financeCards.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              {financeCards.map((card) => {
                const debtHighlight = card.amountClass === 'text-danger';
                const creditHighlight = card.amountClass === 'text-success';
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={card.onClick}
                    className={`${financeTile} ${
                      debtHighlight
                        ? 'border-danger/25 bg-danger-bg/40 hover:bg-danger-bg/70'
                        : creditHighlight
                          ? 'border-success/20 bg-success-bg/30 hover:bg-success-bg/50'
                          : ''
                    }`}
                  >
                    <span className="text-xs font-medium text-secondary sm:text-sm">{card.title}</span>
                    <span className="mt-2">
                      <span
                        className={`block text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${card.amountClass}`}
                      >
                        {card.amount}
                      </span>
                      <span
                        className={`mt-0.5 block text-[11px] sm:text-xs ${
                          debtHighlight
                            ? 'text-danger'
                            : creditHighlight
                              ? 'text-success'
                              : 'text-secondary'
                        }`}
                      >
                        {card.status}
                      </span>
                      {card.hint ? (
                        <span className="mt-1 block line-clamp-2 text-[10px] text-muted sm:text-[11px]">
                          {card.hint}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className={`${panel} px-3 py-4 text-sm text-secondary`}>{t('account.overviewOk')}</p>
          )}
        </section>

        <section className={panel}>
          <p className="px-3 pt-2.5 pb-1 text-[10px] font-medium uppercase tracking-[0.16em] text-muted">
            {t('account.needsAttention')}
          </p>
          {attention.length > 0 ? (
            <div className="divide-y divide-border">
              {attention.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  className="flex w-full items-start gap-3 border-l-2 border-l-warning bg-warning-bg/50 px-3 py-2.5 text-left transition hover:bg-warning-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {item.title}
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-warning">
                      {item.detail}
                    </span>
                  </span>
                  <span className="mt-0.5 shrink-0 text-muted" aria-hidden>
                    →
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="px-3 py-4 text-sm text-secondary">✓ {t('account.overviewOk')}</p>
          )}
        </section>
      </div>

      {/* Bottom: polls | announcements */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {showPolls ? (
          <button
            type="button"
            onClick={() => onOpenPolls()}
            className="flex min-h-[7rem] flex-col rounded-xl border border-border bg-background px-3 py-3 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-muted">
              {t('account.overviewPolls')}
            </p>
            <p className="mt-2 text-sm text-secondary">
              {activePolls.length === 0
                ? t('account.noActivePolls')
                : `${t('account.pollsActive', { n: String(activePolls.length) })} · ${t('account.pollsNeedVote', { n: String(unvotedPolls.length) })}`}
            </p>
          </button>
        ) : null}

        {showAnnouncements ? (
          <button
            type="button"
            onClick={() => onOpenAnnouncements?.()}
            className="flex min-h-[7rem] flex-col rounded-xl border border-border bg-background px-3 py-3 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-muted">
              {t('account.announcementsTitle')}
            </p>
            {recentAnnouncements.length === 0 ? (
              <p className="mt-2 text-sm text-secondary">{t('account.noNewAnnouncements')}</p>
            ) : (
              <>
                {unreadAnnouncementCount > 0 ? (
                  <p className="mt-1 text-xs font-medium text-accent">
                    {t('account.annUnreadCount', { n: String(unreadAnnouncementCount) })}
                  </p>
                ) : null}
                <ul className="mt-2 space-y-1.5">
                  {recentAnnouncements.map((a) => (
                    <li key={a.id} className="truncate text-sm text-foreground">
                      {a.title}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </button>
        ) : null}
      </div>
    </div>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import { labelPollCategory, labelPollDecision } from '@/i18n/labels';
import { PollOptionBars } from '@/components/PollPanel';
import { PollAttachmentsView } from '@/components/PollAttachments';
import {
  findOwnerPollVote,
  isPollAcceptingVotes,
  pollAttachmentList,
  pollDecisionLabel,
  tallyFromAggregates,
  type OwnerPollBallotParty,
  type Poll,
  type PollOption,
  type PollTallyAggregate,
  type PollVote,
} from '@/lib/polls';
import { formatOwnerDate } from '@/lib/ownerFormat';
import {
  CompactCard,
  EmptyState,
  PillTabs,
  SectionHeader,
  StatusBadge,
  TextLinkButton,
} from '@/components/account/ownerUi';

function pollTone(decision: string): 'neutral' | 'info' | 'success' | 'danger' {
  if (decision === 'принято') return 'success';
  if (decision === 'не принято') return 'danger';
  return 'info';
}

export function OwnerPolls({
  polls,
  pollOptions,
  pollVotes,
  pollTallies,
  votingPropertyId,
  votingParty,
  myVoteWeight,
  voteExcluded = false,
  voteExclusionReason = null,
  votingPollId,
  focusPollId = null,
  onVote,
}: {
  polls: Poll[];
  pollOptions: PollOption[];
  pollVotes: PollVote[];
  pollTallies: PollTallyAggregate[];
  /** Active apartment in the owner cabinet. */
  votingPropertyId: number | null;
  /**
   * Current owner's voting party on that apartment (shared ownership).
   * Required so «Ваш голос» is this owner's ballot, not a co-owner's.
   */
  votingParty: OwnerPollBallotParty | null;
  /** Countable ideal-parts weight (% of complex) for this owner's share. */
  myVoteWeight: number;
  /** True when this apartment's ballot would not count (missing ideal parts / share). */
  voteExcluded?: boolean;
  voteExclusionReason?: string | null;
  votingPollId: number | null;
  /** Deep-link / attention: expand this poll card when present. */
  focusPollId?: number | null;
  onVote: (poll: Poll, optionId: number) => void;
}) {
  const { t, dateLocale } = useI18n();
  const [filter, setFilter] = useState<'active' | 'done' | 'all'>('active');
  const [openId, setOpenId] = useState<number | null>(focusPollId);
  /** When a lone active poll is auto-expanded, Close must still be able to collapse it. */
  const [collapsedAloneId, setCollapsedAloneId] = useState<number | null>(null);

  useEffect(() => {
    if (focusPollId == null) return;
    setOpenId(focusPollId);
    setCollapsedAloneId(null);
    const target = polls.find((p) => p.id === focusPollId);
    if (target && !isPollAcceptingVotes(target)) setFilter('all');
    else setFilter('active');
    const id = window.setTimeout(() => {
      document
        .querySelector(`[data-poll-card="${focusPollId}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 50);
    return () => window.clearTimeout(id);
  }, [focusPollId, polls]);

  const active = polls.filter((p) => isPollAcceptingVotes(p));
  const done = polls.filter((p) => !isPollAcceptingVotes(p));
  const shown = filter === 'active' ? active : filter === 'done' ? done : polls;

  const sorted = useMemo(
    () => [...shown].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))),
    [shown],
  );

  return (
    <div className="min-w-0 space-y-3 pb-[max(2.5rem,calc(1rem+env(safe-area-inset-bottom)))]">
      <SectionHeader title={t('account.polls')} secondary={t('account.pollsLead')} />
      <p className="text-xs text-muted">{t('account.pollsNotMeeting')}</p>
      <p className="text-xs text-muted">{t('account.pollsPerApartment')}</p>
      {polls.length > 0 ? (
        <PillTabs
          items={[
            { id: 'active', label: t('account.filterActive'), count: active.length },
            { id: 'done', label: t('account.filterDone'), count: done.length },
            { id: 'all', label: t('account.filterAll') },
          ]}
          value={filter}
          onChange={(next) => {
            setFilter(next);
            setCollapsedAloneId(null);
          }}
        />
      ) : null}
      {sorted.length === 0 ? (
        <EmptyState
          title={filter === 'active' ? t('account.noActivePolls') : t('account.noPolls')}
          text={t('account.pollsEmptyHint')}
        />
      ) : (
        sorted.map((poll) => {
          const options = pollOptions.filter((o) => o.poll_id === poll.id).sort((a, b) => a.sort_order - b.sort_order);
          const party: OwnerPollBallotParty | null =
            votingParty ??
            (votingPropertyId != null
              ? { property_id: votingPropertyId, registry_people_id: null }
              : null);
          const myVote = findOwnerPollVote(pollVotes, poll.id, party);
          const open = isPollAcceptingVotes(poll);
          const tally = tallyFromAggregates(options, pollTallies);
          const decision = pollDecisionLabel(poll, tally.accepted);
          const aloneActiveAuto =
            filter === 'active' && open && sorted.length === 1 && collapsedAloneId !== poll.id;
          const expanded = openId === poll.id || aloneActiveAuto;
          const start = poll.voting_starts ? formatOwnerDate(poll.voting_starts, dateLocale) : null;
          const end = poll.deadline ? formatOwnerDate(poll.deadline, dateLocale) : null;
          const myOption = options.find((o) => o.id === myVote?.option_id);
          const attachments = pollAttachmentList(poll);
          return (
            <CompactCard
              key={poll.id}
              className={expanded ? 'scroll-mt-20' : undefined}
              data-poll-card={poll.id}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{poll.title}</p>
                  <p className="mt-0.5 text-xs text-muted">{labelPollCategory(poll.category, t)}</p>
                </div>
                <StatusBadge
                  label={open ? t('account.pollStOpen') : labelPollDecision(decision, t)}
                  tone={open ? 'info' : pollTone(decision)}
                />
              </div>
              {poll.body ? <p className="mt-2 line-clamp-2 text-sm text-secondary">{poll.body}</p> : null}
              {(start || end) ? (
                <p className="mt-2 text-xs text-muted">
                  {start && end ? `${start} – ${end}` : end ?? start}
                </p>
              ) : null}
              {!open ? (
                <p className="mt-2 text-sm text-secondary">
                  {t('account.pollResult')}: {labelPollDecision(decision, t)}
                </p>
              ) : null}
              {expanded ? (
                <div className="mt-3 space-y-3 border-t border-border pt-3">
                  {attachments.length > 0 ? (
                    <PollAttachmentsView attachments={attachments} alt={poll.title} />
                  ) : null}
                  {poll.body ? <p className="text-sm text-secondary whitespace-pre-wrap">{poll.body}</p> : null}
                  {open && end ? (
                    <p className="text-xs text-muted">{t('account.pollUntil', { d: end })}</p>
                  ) : null}
                  {open && voteExcluded ? (
                    <p className="rounded-lg border border-warning/30 bg-warning-bg px-3 py-2 text-xs text-warning">
                      {voteExclusionReason === 'missing_ownership_share'
                        ? t('account.voteNotCountedShare')
                        : voteExclusionReason === 'missing_apartment_ideal_parts'
                          ? t('account.voteNotCountedIdeal')
                          : t('account.voteNotCounted')}
                    </p>
                  ) : null}
                  {open && !voteExcluded && myVoteWeight > 0 ? (
                    <p className="text-xs text-secondary">
                      {t('account.yourWeight', { n: myVoteWeight.toFixed(2) })}
                    </p>
                  ) : null}
                  {myVote ? (
                    <p className="text-sm text-accent">
                      {t('account.yourVote')}: {myOption?.label ?? '—'} · {t('account.voteLockedShort')}
                    </p>
                  ) : null}
                  <PollOptionBars
                    poll={poll}
                    options={options}
                    tally={tally}
                    myOptionId={myVote?.option_id}
                    disabled={!open || Boolean(myVote) || votingPollId === poll.id}
                    onVote={open && !myVote ? (optionId) => onVote(poll, optionId) : undefined}
                    alwaysShowStats={!open}
                  />
                  {!open ? (
                    <p className="text-xs text-muted">
                      {t('poll.stats', { voted: tally.votedWeight.toFixed(1), total: tally.total.toFixed(1) })}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <div className="mt-2">
                <TextLinkButton
                  onClick={() => {
                    if (expanded) {
                      setOpenId(null);
                      if (filter === 'active' && open && sorted.length === 1) {
                        setCollapsedAloneId(poll.id);
                      }
                      return;
                    }
                    setCollapsedAloneId(null);
                    setOpenId(poll.id);
                  }}
                >
                  {expanded
                    ? t('common.close')
                    : open
                      ? t('account.openPoll')
                      : t('account.viewPollResults')}
                </TextLinkButton>
              </div>
            </CompactCard>
          );
        })
      )}
    </div>
  );
}

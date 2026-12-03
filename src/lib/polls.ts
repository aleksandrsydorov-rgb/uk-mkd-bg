import { computeOwnerVoteWeightPercent } from '@/lib/propertyBookVoteWeight';

export type PollCategory = 'покупка' | 'ремонт' | 'опрос';
export type PollStatus = 'открыт' | 'закрыт';
export type PollResult = 'идёт' | 'принято' | 'не принято';
export type SuggestionStatus = 'новая' | 'принята' | 'отклонена';

/** Decision threshold: ≥ 51% of the building's 100% ideal parts. */
export const MAJORITY_SHARE = 0.51;
/** Polls always use the full complex ideal-parts base (not sum of filled apartments). */
export const BUILDING_IDEAL_PARTS_TOTAL = 100;
/** Images + PDF per poll; same private bucket as legacy photo_url. */
export const MAX_POLL_ATTACHMENTS = 5;
/** Explicit extensions for the picker (no image/* / MIME jargon in hints). */
export const POLL_ATTACHMENT_ACCEPT = '.jpg,.jpeg,.png,.webp,.gif,.heic,.bmp,.pdf';

export type PollAttachment = {
  path: string;
  name: string;
  size: number | null;
  contentType: string;
};

export interface Poll {
  id: number;
  created_at: string;
  title: string;
  body: string | null;
  category: PollCategory | string;
  status: PollStatus | string;
  deadline: string | null;
  created_by: string | null;
  photo_url?: string | null;
  /** Ordered attachments; falls back to photo_url when empty. */
  attachments?: PollAttachment[] | null;
  budget_eur?: number | null;
  voting_starts?: string | null;
  result?: PollResult | string | null;
  result_option_id?: number | null;
}

export function isPollAttachmentPdf(att: {
  path?: string | null;
  name?: string | null;
  contentType?: string | null;
}): boolean {
  const mime = String(att.contentType ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim();
  if (mime === 'application/pdf') return true;
  const source = `${att.name ?? ''} ${att.path ?? ''}`.toLowerCase();
  return /\.pdf(?:$|\?)/.test(source);
}

export function isPollAttachmentImage(att: {
  path?: string | null;
  name?: string | null;
  contentType?: string | null;
}): boolean {
  if (isPollAttachmentPdf(att)) return false;
  const mime = String(att.contentType ?? '')
    .toLowerCase()
    .split(';')[0]
    .trim();
  if (mime.startsWith('image/')) return true;
  const source = `${att.name ?? ''} ${att.path ?? ''}`.toLowerCase();
  return /\.(png|jpe?g|gif|webp|heic|heif|bmp)(?:$|\?)/.test(source);
}

/** Normalize DB/legacy rows into a stable attachment list (max MAX_POLL_ATTACHMENTS). */
export function pollAttachmentList(poll: {
  photo_url?: string | null;
  attachments?: PollAttachment[] | null | unknown;
}): PollAttachment[] {
  const raw = Array.isArray(poll.attachments) ? poll.attachments : [];
  const fromJson: PollAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const path = String(row.path ?? '').trim();
    if (!path) continue;
    const sizeRaw = row.size;
    const size =
      typeof sizeRaw === 'number' && Number.isFinite(sizeRaw)
        ? sizeRaw
        : sizeRaw == null
          ? null
          : Number(sizeRaw);
    fromJson.push({
      path,
      name: String(row.name ?? path.split('/').pop() ?? 'file').trim() || 'file',
      size: size != null && Number.isFinite(size) ? size : null,
      contentType: String(row.contentType ?? row.content_type ?? '').trim() || 'application/octet-stream',
    });
  }
  if (fromJson.length > 0) return fromJson.slice(0, MAX_POLL_ATTACHMENTS);
  const legacy = String(poll.photo_url ?? '').trim();
  if (!legacy) return [];
  return [
    {
      path: legacy,
      name: legacy.split('/').pop() || 'photo',
      size: null,
      contentType: isPollAttachmentPdf({ path: legacy }) ? 'application/pdf' : 'image/jpeg',
    },
  ];
}

/** First image path kept in photo_url for older UI; otherwise first attachment. */
export function pollLegacyPhotoUrl(attachments: PollAttachment[]): string | null {
  const image = attachments.find((a) => isPollAttachmentImage(a));
  return (image ?? attachments[0])?.path ?? null;
}

export function pollAttachmentFromFile(file: File, path: string): PollAttachment {
  return {
    path,
    name: file.name || path.split('/').pop() || 'file',
    size: file.size,
    contentType: (file.type || '').split(';')[0].trim() || 'application/octet-stream',
  };
}

export interface PollOption {
  id: number;
  poll_id: number;
  label: string;
  sort_order: number;
}

export interface PollVote {
  id: number;
  created_at: string;
  poll_id: number;
  option_id: number;
  property_id: number;
  weight?: number | null;
  exclusion_reason?: string | null;
  registry_people_id?: number | null;
}

/** Owner ballot identity for shared ownership (долевое участие): one vote per party. */
export type OwnerPollBallotParty = {
  property_id: number;
  registry_people_id: number | null;
};

/** Match cast_poll_vote / owner_voting_parties identity for one ballot row. */
export function isOwnerPollVoteForParty(
  vote: Pick<PollVote, 'property_id' | 'registry_people_id'>,
  party: OwnerPollBallotParty,
): boolean {
  if (vote.property_id !== party.property_id) return false;
  if (party.registry_people_id != null) {
    return vote.registry_people_id === party.registry_people_id;
  }
  // Legacy sole-owner ballot (no party id on either side).
  return vote.registry_people_id == null;
}

export function findOwnerPollVote(
  votes: PollVote[],
  pollId: number,
  party: OwnerPollBallotParty | null | undefined,
): PollVote | undefined {
  if (!party) return undefined;
  return votes.find((v) => v.poll_id === pollId && isOwnerPollVoteForParty(v, party));
}

export function ownerHasVotedOnPoll(
  votes: PollVote[],
  pollId: number,
  party: OwnerPollBallotParty | null | undefined,
): boolean {
  return Boolean(findOwnerPollVote(votes, pollId, party));
}

export interface PollVoteHistory {
  id: number;
  created_at: string;
  poll_id: number;
  option_id: number;
  property_id: number;
  weight: number | null;
  exclusion_reason?: string | null;
  registry_people_id?: number | null;
}

export interface PollSuggestion {
  id: number;
  created_at: string;
  property_id: number;
  category: PollCategory | string;
  title: string;
  body: string | null;
  status: SuggestionStatus | string;
}

/** Property snapshot for client-side poll tallies (ideal parts only). */
export type IdealPartsShare = {
  id: number;
  ideal_parts_percent?: number | null;
  /** @deprecated Not used as poll weight. Kept for call-site compatibility. */
  area_sqm?: number | null;
};

/** @deprecated Use IdealPartsShare — area is not a poll weight. */
export type AreaShare = IdealPartsShare;

export type PollExclusionReason =
  | 'missing_apartment_ideal_parts'
  | 'missing_ownership_share'
  | 'zero_vote_weight';

export function isMissingRelation(
  error: { message?: string } | null | undefined,
  table: string
) {
  if (!error) return false;
  const msg = error.message ?? '';
  return msg.includes(table) || msg.includes('schema cache') || msg.includes('Could not find');
}

export function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

/** Positive ideal-parts percent, else 0 (excluded from tallies). */
export function propertyIdealPartsWeight(ideal: number | null | undefined) {
  const n = Number(ideal ?? 0);
  return n > 0 ? n : 0;
}

/**
 * Ballot weight for one owner party:
 * apartment ideal parts × ownership share ÷ 100.
 * Missing apartment ideal or share ⇒ 0 (not counted toward any option).
 */
export function ownerBallotIdealWeight(
  apartmentIdealPartsPercent: number | null | undefined,
  ownershipSharePercent: number | null | undefined,
): number {
  return computeOwnerVoteWeightPercent(apartmentIdealPartsPercent, ownershipSharePercent) ?? 0;
}

/**
 * @deprecated Area must not be used as poll weight. Returns 0 unless value is ideal-parts.
 * Prefer {@link propertyIdealPartsWeight}.
 */
export function propertyVoteWeight(areaOrIdeal: number | null | undefined) {
  return propertyIdealPartsWeight(areaOrIdeal);
}

/** Prefer apartment ideal parts; never fall back to area/m². */
export function propertyIdealOrAreaWeight(p: {
  ideal_parts_percent?: number | null;
  area_sqm?: number | null;
}) {
  return propertyIdealPartsWeight(p.ideal_parts_percent);
}

/**
 * Owner cabinet “your poll weight” = Σ countable ideal-part weights.
 * Pass precomputed party weights (from owner_poll_ballot_preview), not area_sqm.
 */
export function accountPollVoteWeight(partyWeights: Array<number | null | undefined>): number {
  return partyWeights.reduce<number>((sum, w) => sum + propertyIdealPartsWeight(w), 0);
}

/**
 * @deprecated Do not use area_sqm as poll weight. Kept for apartment-area summaries
 * that incorrectly reused this helper — prefer summing area_sqm directly.
 */
export function accountVoteWeight(properties: IdealPartsShare[]) {
  return properties.reduce((sum, p) => sum + propertyIdealPartsWeight(p.area_sqm), 0);
}

/** Building base for polls is always 100% ideal parts. */
export function totalBuildingWeight(_properties?: IdealPartsShare[]) {
  return BUILDING_IDEAL_PARTS_TOTAL;
}

export function isPollAcceptingVotes(poll: Poll) {
  if (poll.status !== 'открыт') return false;
  if (poll.result === 'принято') return false;
  const today = todayIsoDate();
  if (poll.voting_starts && poll.voting_starts.slice(0, 10) > today) return false;
  if (poll.deadline && poll.deadline.slice(0, 10) < today) return false;
  return true;
}

export function pollCategoryClass(category: string) {
  if (category === 'покупка') return 'bg-accent-bg text-accent border-accent/25';
  if (category === 'ремонт') return 'bg-warning-bg text-warning border-warning/25';
  return 'bg-surface-secondary text-secondary border-border';
}

export type PollTallyAggregate = {
  poll_id: number;
  option_id: number;
  option_weight: number;
  apartment_count: number;
  total_building_weight: number;
  percentage: number;
};

function countableVoteWeight(
  vote: PollVote,
  idealByPropertyId: Map<number, number>,
): number {
  if (vote.exclusion_reason) return 0;
  const stored = Number(vote.weight ?? NaN);
  if (Number.isFinite(stored)) {
    return stored > 0 ? stored : 0;
  }
  // Legacy rows without weight: apartment ideal only (never area/m²).
  return idealByPropertyId.get(vote.property_id) ?? 0;
}

/**
 * Client-side tally for admin preview.
 * Weight = stored ideal-parts ballot weight (or apartment ideal fallback).
 * Base = 100% ideal parts. Accepted only if leading option ≥ 51% of that base.
 */
export function tallyPoll(
  options: PollOption[],
  votes: PollVote[],
  properties: IdealPartsShare[]
) {
  const idealById = new Map(
    properties.map((p) => [p.id, propertyIdealPartsWeight(p.ideal_parts_percent)]),
  );
  const total = BUILDING_IDEAL_PARTS_TOTAL;
  const rows = options.map((option) => {
    const related = votes.filter((v) => v.option_id === option.id);
    const weight = related.reduce(
      (sum, v) => sum + countableVoteWeight(v, idealById),
      0,
    );
    const apartments = new Set(
      related.filter((v) => countableVoteWeight(v, idealById) > 0).map((v) => v.property_id),
    ).size;
    return {
      option,
      apartments,
      weight,
      pctOfTotal: total > 0 ? (weight / total) * 100 : 0,
    };
  });
  const votedWeight = rows.reduce((s, r) => s + r.weight, 0);
  const winner =
    [...rows].sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      if (a.option.sort_order !== b.option.sort_order) return a.option.sort_order - b.option.sort_order;
      return a.option.id - b.option.id;
    })[0] ?? null;
  const accepted = Boolean(
    winner && total > 0 && winner.weight / total >= MAJORITY_SHARE,
  );
  return {
    total,
    votedWeight,
    rows,
    winner,
    accepted,
    majorityWeight: total * MAJORITY_SHARE,
  };
}

export type PollTally = ReturnType<typeof tallyPoll>;

export function tallyFromAggregates(
  options: PollOption[],
  aggregates: PollTallyAggregate[],
): PollTally {
  const pollId = options[0]?.poll_id;
  const related = pollId == null ? [] : aggregates.filter((a) => a.poll_id === pollId);
  // Always use the complex ideal-parts base (100%). Ignore legacy aggregates that
  // used Σ area_sqm (~5000 → threshold "2584.5%") as total_building_weight.
  const total = BUILDING_IDEAL_PARTS_TOTAL;
  const byOption = new Map(related.map((a) => [a.option_id, a]));
  const rows = options.map((option) => {
    const row = byOption.get(option.id);
    const weight = Number(row?.option_weight ?? 0);
    const pctOfTotal = total > 0 ? (weight / total) * 100 : 0;
    return {
      option,
      apartments: Number(row?.apartment_count ?? 0),
      weight,
      pctOfTotal,
    };
  });
  const votedWeight = rows.reduce((s, r) => s + r.weight, 0);
  const winner =
    [...rows].sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      if (a.option.sort_order !== b.option.sort_order) return a.option.sort_order - b.option.sort_order;
      return a.option.id - b.option.id;
    })[0] ?? null;
  const accepted = Boolean(winner && total > 0 && winner.weight / total >= MAJORITY_SHARE);
  return {
    total,
    votedWeight,
    rows,
    winner,
    accepted,
    majorityWeight: total * MAJORITY_SHARE,
  };
}

export function pollDecisionLabel(poll: Poll, accepted: boolean): PollResult {
  if (accepted || poll.result === 'принято') return 'принято';
  // Final reject only after the poll is closed (admin close or post-deadline close).
  // Open polls must not show «Не принято» just because the threshold is not met yet
  // or voting has not started.
  if (poll.status === 'открыт') return 'идёт';
  if (poll.result === 'не принято' || poll.status === 'закрыт') return 'не принято';
  if (!isPollAcceptingVotes(poll)) return 'не принято';
  return 'идёт';
}

/** Closed / finished polls suitable for OS ratification agenda. */
export function isPollReadyForMeetingAgenda(poll: Poll) {
  if (poll.status === 'закрыт') return true;
  return poll.result === 'принято' || poll.result === 'не принято';
}

export function buildPollRatificationAgenda(args: {
  poll: Poll;
  tally: PollTally;
  locale?: string;
}): {
  title: string;
  description: string;
  proposed_decision_text: string;
} {
  const { poll, tally } = args;
  const resultLabel = pollDecisionLabel(poll, tally.accepted);
  const winner = tally.winner;
  const winnerPct = winner ? winner.pctOfTotal.toFixed(1) : '0';
  const lines = [
    `Опрос №${poll.id}: ${poll.title}`,
    poll.body?.trim() ? poll.body.trim() : null,
    poll.budget_eur != null ? `Бюджет: ${poll.budget_eur} €` : null,
    `Статус опроса: ${poll.status}`,
    `Результат опроса: ${resultLabel}`,
    winner
      ? `Лидирующий вариант: «${winner.option.label}» — ${winnerPct}% идеальных частей (вес ${winner.weight.toFixed(2)}, апартаментов ${winner.apartments})`
      : 'Варианты без голосов.',
    `Учтено идеальных частей: ${tally.votedWeight.toFixed(2)}% из ${tally.total.toFixed(0)}%`,
    '',
    'Варианты:',
    ...tally.rows.map(
      (r) =>
        `• ${r.option.label}: ${r.pctOfTotal.toFixed(1)}% (вес ${r.weight.toFixed(2)}, апартаментов ${r.apartments})`,
    ),
  ].filter((x): x is string => Boolean(x));

  const title = `Утверждение результата опроса: ${poll.title}`;
  const proposed =
    resultLabel === 'принято' && winner
      ? `Общото събрание утвърждава резултата от допитването №${poll.id} «${poll.title}»: прието е предложението «${winner.option.label}» (${winnerPct}%).`
      : `Общото събрание утвърждава резултата от допитването №${poll.id} «${poll.title}»: решението не е прието по допитването.`;

  return {
    title,
    description: lines.join('\n'),
    proposed_decision_text: proposed,
  };
}

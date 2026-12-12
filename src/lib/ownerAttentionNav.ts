/**
 * Single source of truth: owner-cabinet attention / unread events → menu + tab + URL.
 * Badge counts and deep-links must use these targets so counters stay on the
 * section that actually hosts the feature after menu regroups.
 *
 * Does not create or deliver notifications — routing only.
 */
import type {
  OwnerCommTab,
  OwnerDocsCabinetTab,
  OwnerFacilityTab,
  OwnerMenu,
  OwnerUkWorkTab,
} from '@/lib/ownerNav';
import {
  ownerDocsCabinetParam,
  ownerFacilityParam,
  ownerMgmtParam,
  ownerSectionParam,
  ownerUkWorkParam,
} from '@/lib/ownerNav';

export type OwnerAttentionKind =
  | 'poll_unvoted'
  | 'chat_unread'
  | 'request_open'
  | 'announcement'
  | 'meeting'
  | 'decision'
  | 'uk_expense'
  | 'uk_budget'
  | 'uk_execution'
  | 'building_document'
  | 'support_debt'
  | 'water_debt'
  | 'electricity_debt'
  | 'capital_debt'
  | 'internet_debt'
  | 'meter_missing_water'
  | 'meter_missing_electricity'
  | 'legal_ack'
  | 'cleaning_done_unseen';

export type OwnerFinanceAttentionTab =
  | 'support'
  | 'water'
  | 'electricity'
  | 'capital'
  | 'internet';

export type OwnerMeterAttentionTab = 'water' | 'electricity';

export type OwnerAttentionTarget = {
  /** Sidebar / bottom-nav menu key (internal). */
  menu: OwnerMenu;
  /** «Связь и новости» tab when menu is `ук`. */
  mgmtTab?: OwnerCommTab;
  /** «Работа УК» tab when menu is `работа_ук`. */
  ukWorkTab?: OwnerUkWorkTab;
  /** «Услуги» facility tab when menu is `услуги`. */
  facilityTab?: OwnerFacilityTab;
  /** «Собрания» sub-tab when menu is `документы` (meetings shell). */
  docsSubTab?: 'meetings' | 'decisions';
  /** Unified «Документы» cabinet tab when menu is `потвърждения`. */
  docsCabinetTab?: OwnerDocsCabinetTab;
  financeTab?: OwnerFinanceAttentionTab;
  meterTab?: OwnerMeterAttentionTab;
  /** Clears when: vote cast / chat read / request closed / debt paid / meter appears. */
  clearsWhen: string;
};

/** Canonical placement after menu regroup (polls ≠ meetings). */
export const OWNER_ATTENTION_TARGETS: Record<OwnerAttentionKind, OwnerAttentionTarget> = {
  poll_unvoted: {
    menu: 'ук',
    mgmtTab: 'опросы',
    clearsWhen: 'owner casts a vote for this poll on any owned property',
  },
  chat_unread: {
    menu: 'ук',
    mgmtTab: 'чат',
    clearsWhen: 'UK chat messages marked read_by_owner',
  },
  request_open: {
    menu: 'ук',
    mgmtTab: 'заявки',
    clearsWhen: 'request reaches выполненa/отклонена',
  },
  announcement: {
    menu: 'ук',
    mgmtTab: 'объявления',
    clearsWhen: 'no unread counter today — open section only',
  },
  meeting: {
    menu: 'документы',
    docsSubTab: 'meetings',
    clearsWhen: 'no unread counter today — open Собрания / meetings',
  },
  decision: {
    menu: 'документы',
    docsSubTab: 'decisions',
    clearsWhen: 'no unread counter today — open Собрания / decisions',
  },
  uk_expense: {
    menu: 'работа_ук',
    ukWorkTab: 'execution',
    clearsWhen: 'no sidebar badge today — open Работа УК / budget execution',
  },
  uk_budget: {
    menu: 'работа_ук',
    ukWorkTab: 'execution',
    clearsWhen: 'no sidebar badge today',
  },
  uk_execution: {
    menu: 'работа_ук',
    ukWorkTab: 'execution',
    clearsWhen: 'no sidebar badge today',
  },
  building_document: {
    menu: 'потвърждения',
    docsCabinetTab: 'complex',
    clearsWhen: 'no sidebar badge today',
  },
  support_debt: {
    menu: 'финансы',
    financeTab: 'support',
    clearsWhen: 'support outstanding reaches 0',
  },
  water_debt: {
    menu: 'финансы',
    financeTab: 'water',
    clearsWhen: 'water debt reaches 0',
  },
  electricity_debt: {
    menu: 'финансы',
    financeTab: 'electricity',
    clearsWhen: 'electricity debt reaches 0',
  },
  capital_debt: {
    menu: 'финансы',
    financeTab: 'capital',
    clearsWhen: 'capital debt reaches 0',
  },
  internet_debt: {
    menu: 'финансы',
    financeTab: 'internet',
    clearsWhen: 'internet debt reaches 0',
  },
  meter_missing_water: {
    menu: 'счётчики',
    meterTab: 'water',
    clearsWhen: 'water meter appears for property',
  },
  meter_missing_electricity: {
    menu: 'счётчики',
    meterTab: 'electricity',
    clearsWhen: 'electricity meter appears for property',
  },
  legal_ack: {
    menu: 'потвърждения',
    docsCabinetTab: 'rules',
    clearsWhen: 'acknowledgements viewed / accepted in section',
  },
  cleaning_done_unseen: {
    menu: 'услуги',
    facilityTab: 'уборка',
    clearsWhen: 'owner opens Клининг квартиры (owner_completed_seen_at set)',
  },
};

export type OwnerMenuBadgeCounts = {
  unansweredPolls: number;
  unreadChat: number;
  unseenCleaningDone: number;
};

/**
 * Sidebar / bottom-nav numeric badge for a top-level menu key.
 * Polls contribute only to «Связь и новости» (`ук`), never to «Собрания» (`документы`).
 */
export function ownerMenuBadgeCount(
  menuKey: OwnerMenu | string,
  counts: OwnerMenuBadgeCounts,
): number {
  const polls = Math.max(0, Number(counts.unansweredPolls) || 0);
  const chat = Math.max(0, Number(counts.unreadChat) || 0);
  const cleaningDone = Math.max(0, Number(counts.unseenCleaningDone) || 0);
  if (menuKey === OWNER_ATTENTION_TARGETS.poll_unvoted.menu) {
    return polls + chat;
  }
  if (menuKey === OWNER_ATTENTION_TARGETS.cleaning_done_unseen.menu) {
    return cleaningDone;
  }
  if (menuKey === OWNER_ATTENTION_TARGETS.meeting.menu) {
    // Meetings shell — no poll/chat leakage after menu regroup.
    return 0;
  }
  return 0;
}

export function ownerMenuBadgeTone(
  menuKey: OwnerMenu | string,
  counts: OwnerMenuBadgeCounts,
): 'danger' | 'warning' | null {
  const n = ownerMenuBadgeCount(menuKey, counts);
  if (n <= 0) return null;
  if (menuKey === 'ук' && (Number(counts.unreadChat) || 0) > 0) return 'danger';
  if (menuKey === 'ук' && (Number(counts.unansweredPolls) || 0) > 0) return 'warning';
  if (menuKey === 'услуги' && (Number(counts.unseenCleaningDone) || 0) > 0) return 'warning';
  return 'warning';
}

/** Query params for a deep-link into the attention target (optional poll id). */
export function ownerAttentionHref(
  kind: OwnerAttentionKind,
  opts?: { pollId?: number; basePath?: string },
): string {
  const target = OWNER_ATTENTION_TARGETS[kind];
  const params = new URLSearchParams();
  params.set('section', ownerSectionParam(target.menu));
  if (target.mgmtTab) params.set('tab', ownerMgmtParam(target.mgmtTab));
  if (target.ukWorkTab) params.set('ukWorkTab', ownerUkWorkParam(target.ukWorkTab));
  if (target.facilityTab) params.set('serviceTab', ownerFacilityParam(target.facilityTab));
  if (target.docsSubTab) params.set('docsTab', target.docsSubTab);
  if (target.docsCabinetTab) params.set('cabinetTab', ownerDocsCabinetParam(target.docsCabinetTab));
  if (target.financeTab) params.set('financeTab', target.financeTab);
  if (target.meterTab) params.set('meterTab', target.meterTab);
  if (kind === 'poll_unvoted' && opts?.pollId != null && Number.isFinite(opts.pollId)) {
    params.set('poll', String(opts.pollId));
  }
  const q = params.toString();
  return `${opts?.basePath ?? '/account'}${q ? `?${q}` : ''}`;
}

export function parseOwnerPollId(raw: string | null | undefined): number | null {
  const n = Number(String(raw ?? '').trim());
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

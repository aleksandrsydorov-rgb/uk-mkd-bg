/**
 * Admin/staff workplace: attention badges → nav leaf.
 * Polls must never attach to «собрания» or «документы».
 * Does not change notification delivery — routing of counters only.
 */
import type { AdminNavSection } from '@/lib/adminNav';

export type AdminAttentionKind =
  | 'pending_transfer'
  | 'open_poll'
  | 'chat_unread'
  | 'new_request'
  | 'pending_expense'
  | 'returned_expense'
  | 'support_debt'
  | 'internet_open_task'
  | 'service_lock_active'
  | 'pending_cleaning_order'
  | 'pending_security_request'
  | 'active_my_tasks'
  | 'claimable_requests';

export type AdminAttentionTarget = {
  section: AdminNavSection;
  /** Bottom-nav / overview attention key when different from section. */
  clearsWhen: string;
};

export const ADMIN_ATTENTION_TARGETS: Record<AdminAttentionKind, AdminAttentionTarget> = {
  pending_transfer: {
    section: 'смены',
    clearsWhen: 'transfer leaves status ожидает',
  },
  open_poll: {
    section: 'опросы',
    clearsWhen: 'poll stops accepting votes (closed / deadline)',
  },
  chat_unread: {
    section: 'чат',
    clearsWhen: 'admin marks thread seen (chatSeenAt)',
  },
  new_request: {
    section: 'заявки',
    clearsWhen: 'request leaves status новая',
  },
  pending_expense: {
    section: 'расходы',
    clearsWhen: 'UK expense published / no longer pending review',
  },
  returned_expense: {
    section: 'мои_расходы',
    clearsWhen: 'returned UK expense resubmitted / no longer на исправлении',
  },
  support_debt: {
    section: 'такса',
    clearsWhen: 'aggregate support debt reaches 0',
  },
  internet_open_task: {
    section: 'интернет',
    clearsWhen: 'internet open / claimable tasks count reaches 0',
  },
  service_lock_active: {
    section: 'блокировка',
    clearsWhen: 'no active service locks',
  },
  pending_cleaning_order: {
    section: 'уборка',
    clearsWhen: 'cleaning order leaves status pending',
  },
  pending_security_request: {
    section: 'охрана',
    clearsWhen: 'security request leaves open status (pending / seen / at_post)',
  },
  active_my_tasks: {
    section: 'мои_задачи',
    clearsWhen: 'no open / in_progress work orders assigned to the staff member',
  },
  claimable_requests: {
    section: 'доступные_заявки',
    clearsWhen: 'no claimable requests / system work orders left to accept',
  },
};

export type AdminMenuBadgeCounts = {
  pendingTransfers: number;
  openPolls: number;
  unreadChats: number;
  newRequests: number;
  pendingExpenses: number;
  /** Field cabinet: own expenses sent back for revision. */
  returnedExpenses: number;
  pendingCleaningOrders: number;
  /** Open security requests (pending / seen / at post). */
  pendingSecurityRequests: number;
  /** Field «Мои задачи»: open + in_progress assigned to the staff member. */
  activeMyTasks: number;
  /** Field «Доступные заявки»: claimable pool ready to accept. */
  claimableRequests: number;
  /** Engineer «Интернет»: claimable + own open enable/disable work orders. */
  internetOpenTasks: number;
};

/** Sidebar leaf badge — polls only on «опросы». */
export function adminNavBadgeCount(
  section: string,
  counts: AdminMenuBadgeCounts,
): number {
  const map: Record<string, number> = {
    [ADMIN_ATTENTION_TARGETS.pending_transfer.section]: Math.max(
      0,
      Number(counts.pendingTransfers) || 0,
    ),
    [ADMIN_ATTENTION_TARGETS.open_poll.section]: Math.max(0, Number(counts.openPolls) || 0),
    [ADMIN_ATTENTION_TARGETS.chat_unread.section]: Math.max(0, Number(counts.unreadChats) || 0),
    [ADMIN_ATTENTION_TARGETS.new_request.section]: Math.max(0, Number(counts.newRequests) || 0),
    [ADMIN_ATTENTION_TARGETS.pending_expense.section]: Math.max(
      0,
      Number(counts.pendingExpenses) || 0,
    ),
    [ADMIN_ATTENTION_TARGETS.returned_expense.section]: Math.max(
      0,
      Number(counts.returnedExpenses) || 0,
    ),
    [ADMIN_ATTENTION_TARGETS.pending_cleaning_order.section]: Math.max(
      0,
      Number(counts.pendingCleaningOrders) || 0,
    ),
    [ADMIN_ATTENTION_TARGETS.pending_security_request.section]: Math.max(
      0,
      Number(counts.pendingSecurityRequests) || 0,
    ),
    [ADMIN_ATTENTION_TARGETS.active_my_tasks.section]: Math.max(
      0,
      Number(counts.activeMyTasks) || 0,
    ),
    [ADMIN_ATTENTION_TARGETS.claimable_requests.section]: Math.max(
      0,
      Number(counts.claimableRequests) || 0,
    ),
    [ADMIN_ATTENTION_TARGETS.internet_open_task.section]: Math.max(
      0,
      Number(counts.internetOpenTasks) || 0,
    ),
  };
  return map[section] ?? 0;
}

/**
 * Sum of menu notification badges for a nav group's visible leaves.
 * Dedupes the same section if it appears twice in one group; does not include
 * overview-only attention (debt, internet tasks, locks).
 */
export function adminNavGroupBadgeCount(
  sections: readonly string[],
  counts: AdminMenuBadgeCounts,
): number {
  let sum = 0;
  const seen = new Set<string>();
  for (const section of sections) {
    if (seen.has(section)) continue;
    seen.add(section);
    sum += adminNavBadgeCount(section, counts);
  }
  return sum;
}

/** Match leaf badge chrome: chat-only → danger; otherwise warning. */
export function adminNavGroupBadgeIsChatTone(
  sections: readonly string[],
  counts: AdminMenuBadgeCounts,
): boolean {
  const chat = adminNavBadgeCount(ADMIN_ATTENTION_TARGETS.chat_unread.section, counts);
  if (chat <= 0) return false;
  const total = adminNavGroupBadgeCount(sections, counts);
  return total > 0 && total === chat && sections.includes(ADMIN_ATTENTION_TARGETS.chat_unread.section);
}

export function assertPollBadgeNotOnMeetingsOrDocs(): boolean {
  // Poll attention must stay on «опросы», never meetings/docs leaves.
  return ADMIN_ATTENTION_TARGETS.open_poll.section === 'опросы';
}

import { describe, expect, it } from 'vitest';
import {
  ADMIN_ATTENTION_TARGETS,
  adminNavBadgeCount,
  adminNavGroupBadgeCount,
  adminNavGroupBadgeIsChatTone,
  assertPollBadgeNotOnMeetingsOrDocs,
} from '@/lib/adminAttentionNav';

const emptyCounts = {
  pendingTransfers: 0,
  openPolls: 0,
  unreadChats: 0,
  newRequests: 0,
  pendingExpenses: 0,
  returnedExpenses: 0,
  pendingCleaningOrders: 0,
  pendingSecurityRequests: 0,
  activeMyTasks: 0,
  claimableRequests: 0,
  internetOpenTasks: 0,
};

describe('adminAttentionNav', () => {
  it('routes open polls to опросы, never собрания/документы', () => {
    expect(ADMIN_ATTENTION_TARGETS.open_poll.section).toBe('опросы');
    expect(assertPollBadgeNotOnMeetingsOrDocs()).toBe(true);
  });

  it('computes leaf badges without leaking polls onto meetings', () => {
    const counts = {
      ...emptyCounts,
      pendingTransfers: 2,
      openPolls: 4,
      unreadChats: 1,
      newRequests: 3,
      pendingExpenses: 5,
      returnedExpenses: 2,
      pendingCleaningOrders: 7,
      pendingSecurityRequests: 2,
      activeMyTasks: 4,
      claimableRequests: 12,
      internetOpenTasks: 1,
    };
    expect(adminNavBadgeCount('опросы', counts)).toBe(4);
    expect(adminNavBadgeCount('собрания', counts)).toBe(0);
    expect(adminNavBadgeCount('документы', counts)).toBe(0);
    expect(adminNavBadgeCount('чат', counts)).toBe(1);
    expect(adminNavBadgeCount('заявки', counts)).toBe(3);
    expect(adminNavBadgeCount('смены', counts)).toBe(2);
    expect(adminNavBadgeCount('расходы', counts)).toBe(5);
    expect(adminNavBadgeCount('мои_расходы', counts)).toBe(2);
    expect(adminNavBadgeCount('уборка', counts)).toBe(7);
    expect(adminNavBadgeCount('охрана', counts)).toBe(2);
    expect(adminNavBadgeCount('мои_задачи', counts)).toBe(4);
    expect(adminNavBadgeCount('доступные_заявки', counts)).toBe(12);
    expect(adminNavBadgeCount('интернет', counts)).toBe(1);
    expect(ADMIN_ATTENTION_TARGETS.pending_cleaning_order.section).toBe('уборка');
    expect(ADMIN_ATTENTION_TARGETS.pending_security_request.section).toBe('охрана');
    expect(ADMIN_ATTENTION_TARGETS.active_my_tasks.section).toBe('мои_задачи');
    expect(ADMIN_ATTENTION_TARGETS.claimable_requests.section).toBe('доступные_заявки');
    expect(ADMIN_ATTENTION_TARGETS.internet_open_task.section).toBe('интернет');
  });

  it('sums group badges from leaves (polls+chat → 2) and hides empty groups', () => {
    const counts = {
      ...emptyCounts,
      openPolls: 1,
      unreadChats: 1,
    };
    const comms = ['объявления', 'опросы', 'чат'] as const;
    expect(adminNavGroupBadgeCount(comms, counts)).toBe(2);
    expect(adminNavGroupBadgeIsChatTone(comms, counts)).toBe(false);

    expect(adminNavGroupBadgeCount(comms, { ...counts, openPolls: 0 })).toBe(1);
    expect(adminNavGroupBadgeIsChatTone(comms, { ...counts, openPolls: 0 })).toBe(true);

    expect(adminNavGroupBadgeCount(comms, { ...counts, openPolls: 0, unreadChats: 0 })).toBe(0);
    expect(adminNavGroupBadgeCount(['объявления', 'собрания'], counts)).toBe(0);
    // Same leaf twice in one group must not double-count.
    expect(adminNavGroupBadgeCount(['чат', 'чат', 'опросы'], counts)).toBe(2);

    const ops = ['заявки', 'мои_задачи', 'доступные_заявки'] as const;
    expect(
      adminNavGroupBadgeCount(ops, {
        ...emptyCounts,
        newRequests: 6,
        activeMyTasks: 4,
        claimableRequests: 12,
      }),
    ).toBe(22);
  });
});

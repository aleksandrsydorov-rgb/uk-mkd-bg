import { describe, expect, it } from 'vitest';
import {
  OWNER_ATTENTION_TARGETS,
  ownerAttentionHref,
  ownerMenuBadgeCount,
  ownerMenuBadgeTone,
  parseOwnerPollId,
} from '@/lib/ownerAttentionNav';

describe('ownerAttentionNav', () => {
  it('routes polls to Связь и новости / опросы, not Собрания', () => {
    const poll = OWNER_ATTENTION_TARGETS.poll_unvoted;
    expect(poll.menu).toBe('ук');
    expect(poll.mgmtTab).toBe('опросы');
    expect(OWNER_ATTENTION_TARGETS.meeting.menu).toBe('документы');
    expect(OWNER_ATTENTION_TARGETS.meeting.menu).not.toBe(poll.menu);
  });

  it('puts unanswered poll badge on ук and never on документы (Собрания)', () => {
    const counts = { unansweredPolls: 1, unreadChat: 0, unseenCleaningDone: 0 };
    expect(ownerMenuBadgeCount('ук', counts)).toBe(1);
    expect(ownerMenuBadgeCount('документы', counts)).toBe(0);
    expect(ownerMenuBadgeTone('ук', counts)).toBe('warning');
    expect(ownerMenuBadgeTone('документы', counts)).toBeNull();
  });

  it('combines chat + polls on ук; chat wins tone', () => {
    const counts = { unansweredPolls: 2, unreadChat: 3, unseenCleaningDone: 0 };
    expect(ownerMenuBadgeCount('ук', counts)).toBe(5);
    expect(ownerMenuBadgeTone('ук', counts)).toBe('danger');
  });

  it('puts unseen done cleaning badge on услуги / cleaning tab target', () => {
    const counts = { unansweredPolls: 0, unreadChat: 0, unseenCleaningDone: 2 };
    expect(OWNER_ATTENTION_TARGETS.cleaning_done_unseen).toMatchObject({
      menu: 'услуги',
      facilityTab: 'уборка',
    });
    expect(ownerMenuBadgeCount('услуги', counts)).toBe(2);
    expect(ownerMenuBadgeTone('услуги', counts)).toBe('warning');
    expect(ownerAttentionHref('cleaning_done_unseen')).toBe(
      '/account?section=services&serviceTab=cleaning',
    );
  });

  it('maps communication, UK work and meetings kinds to current menu shell', () => {
    expect(OWNER_ATTENTION_TARGETS.chat_unread).toMatchObject({ menu: 'ук', mgmtTab: 'чат' });
    expect(OWNER_ATTENTION_TARGETS.request_open).toMatchObject({ menu: 'ук', mgmtTab: 'заявки' });
    expect(OWNER_ATTENTION_TARGETS.announcement).toMatchObject({
      menu: 'ук',
      mgmtTab: 'объявления',
    });
    expect(OWNER_ATTENTION_TARGETS.uk_expense).toMatchObject({
      menu: 'работа_ук',
      ukWorkTab: 'execution',
    });
    expect(OWNER_ATTENTION_TARGETS.building_document).toMatchObject({
      menu: 'потвърждения',
      docsCabinetTab: 'complex',
    });
    expect(OWNER_ATTENTION_TARGETS.decision).toMatchObject({
      menu: 'документы',
      docsSubTab: 'decisions',
    });
  });

  it('builds poll deep-link with management + polls + poll id', () => {
    expect(ownerAttentionHref('poll_unvoted', { pollId: 10 })).toBe(
      '/account?section=management&tab=polls&poll=10',
    );
    expect(ownerAttentionHref('meeting')).toBe(
      '/account?section=documents&docsTab=meetings',
    );
    expect(ownerAttentionHref('uk_expense')).toBe(
      '/account?section=uk-work&ukWorkTab=execution',
    );
    expect(ownerAttentionHref('building_document')).toBe(
      '/account?section=docs&cabinetTab=complex',
    );
    expect(ownerAttentionHref('legal_ack')).toBe(
      '/account?section=docs&cabinetTab=rules',
    );
  });

  it('parses poll id from query', () => {
    expect(parseOwnerPollId('10')).toBe(10);
    expect(parseOwnerPollId('0')).toBeNull();
    expect(parseOwnerPollId('x')).toBeNull();
  });
});

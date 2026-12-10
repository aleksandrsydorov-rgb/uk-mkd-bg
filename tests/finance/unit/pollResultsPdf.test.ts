import { describe, expect, it } from 'vitest';
import { buildPollPdfVoteRows } from '@/lib/pollResultsPdf';
import type { PollOption, PollVote } from '@/lib/polls';

describe('buildPollPdfVoteRows', () => {
  const options: PollOption[] = [
    { id: 1, poll_id: 10, label: 'yes', sort_order: 0 },
    { id: 2, poll_id: 10, label: 'no', sort_order: 1 },
  ];
  const properties = [
    {
      id: 22,
      apartment_number: '22',
      section_code: 'A',
      block_code: '1',
      ideal_parts_percent: 0.7,
    },
    {
      id: 12,
      apartment_number: '12',
      section_code: 'A',
      block_code: '1',
      ideal_parts_percent: 1.33,
    },
  ];

  it('sorts by apartment identity and formats weight', () => {
    const votes: PollVote[] = [
      {
        id: 1,
        created_at: '2026-12-10T10:00:00Z',
        poll_id: 10,
        option_id: 1,
        property_id: 22,
        weight: 0.7,
      },
      {
        id: 2,
        created_at: '2026-12-10T11:00:00Z',
        poll_id: 10,
        option_id: 2,
        property_id: 12,
        weight: 1.33,
      },
    ];
    const rows = buildPollPdfVoteRows({
      votes,
      options,
      properties,
      formatApartment: (id) => `apt-${id}`,
      formatWhen: (iso) => iso.slice(0, 10),
    });
    expect(rows.map((r) => r.propertyId)).toEqual([12, 22]);
    expect(rows[0]?.optionLabel).toBe('no');
    expect(rows[0]?.weightPct).toBe('1.33%');
    expect(rows[1]?.weightPct).toBe('0.70%');
  });

  it('shows 0% when vote is excluded', () => {
    const votes: PollVote[] = [
      {
        id: 1,
        created_at: '2026-12-10T10:00:00Z',
        poll_id: 10,
        option_id: 1,
        property_id: 22,
        weight: 0.7,
        exclusion_reason: 'missing_apartment_ideal_parts',
      },
    ];
    const rows = buildPollPdfVoteRows({
      votes,
      options,
      properties,
      formatApartment: (id) => `apt-${id}`,
      formatWhen: () => '—',
    });
    expect(rows[0]?.weightPct).toBe('0%');
  });
});

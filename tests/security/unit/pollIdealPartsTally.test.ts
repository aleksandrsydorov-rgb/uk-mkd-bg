import { describe, expect, it } from 'vitest';
import {
  BUILDING_IDEAL_PARTS_TOTAL,
  MAJORITY_SHARE,
  ownerBallotIdealWeight,
  tallyPoll,
  type PollOption,
  type PollVote,
} from '@/lib/polls';

const options: PollOption[] = [
  { id: 1, poll_id: 10, label: 'За', sort_order: 0 },
  { id: 2, poll_id: 10, label: 'Против', sort_order: 1 },
];

function vote(
  optionId: number,
  propertyId: number,
  weight: number,
  exclusion_reason: string | null = null,
): PollVote {
  return {
    id: propertyId * 10 + optionId,
    created_at: '2026-01-01T00:00:00Z',
    poll_id: 10,
    option_id: optionId,
    property_id: propertyId,
    weight,
    exclusion_reason,
  };
}

describe('poll ideal-parts tally', () => {
  it('uses a fixed 100% building base', () => {
    const tally = tallyPoll(options, [vote(1, 1, 40)], [
      { id: 1, ideal_parts_percent: 40 },
      { id: 2, ideal_parts_percent: null },
    ]);
    expect(tally.total).toBe(BUILDING_IDEAL_PARTS_TOTAL);
    expect(tally.majorityWeight).toBe(BUILDING_IDEAL_PARTS_TOTAL * MAJORITY_SHARE);
    expect(tally.rows[0]?.pctOfTotal).toBeCloseTo(40, 5);
    expect(tally.accepted).toBe(false);
  });

  it('rejects 50.99% and accepts exactly 51%', () => {
    const justUnder = tallyPoll(options, [vote(1, 1, 50.99)], [
      { id: 1, ideal_parts_percent: 50.99 },
    ]);
    expect(justUnder.accepted).toBe(false);
    expect(justUnder.winner?.pctOfTotal).toBeCloseTo(50.99, 5);

    const exact = tallyPoll(options, [vote(1, 1, 51)], [{ id: 1, ideal_parts_percent: 51 }]);
    expect(exact.accepted).toBe(true);
    expect(exact.winner?.pctOfTotal).toBeCloseTo(51, 5);

    const over = tallyPoll(options, [vote(1, 1, 60)], [{ id: 1, ideal_parts_percent: 60 }]);
    expect(over.accepted).toBe(true);
  });

  it('does not accept a leader below 51% even with low turnout', () => {
    const tally = tallyPoll(
      options,
      [vote(1, 1, 10), vote(2, 2, 5)],
      [
        { id: 1, ideal_parts_percent: 10 },
        { id: 2, ideal_parts_percent: 5 },
      ],
    );
    expect(tally.winner?.option.label).toBe('За');
    expect(tally.winner?.pctOfTotal).toBeCloseTo(10, 5);
    expect(tally.accepted).toBe(false);
  });

  it('ignores ballots with missing ideal parts (weight 0 / exclusion)', () => {
    const tally = tallyPoll(
      options,
      [
        vote(1, 1, 0, 'missing_apartment_ideal_parts'),
        vote(1, 2, 30),
      ],
      [
        { id: 1, ideal_parts_percent: null },
        { id: 2, ideal_parts_percent: 30 },
      ],
    );
    expect(tally.rows.find((r) => r.option.id === 1)?.weight).toBeCloseTo(30, 5);
    expect(tally.accepted).toBe(false);
  });

  it('never uses area_sqm as weight fallback', () => {
    const tally = tallyPoll(
      options,
      [{ ...vote(1, 1, 0), weight: null, exclusion_reason: null }],
      [{ id: 1, ideal_parts_percent: null, area_sqm: 120 }],
    );
    expect(tally.rows[0]?.weight).toBe(0);
    expect(tally.accepted).toBe(false);
  });

  it('splits multi-owner apartment by ownership share without double-counting', () => {
    const aptIdeal = 10;
    const a = ownerBallotIdealWeight(aptIdeal, 60);
    const b = ownerBallotIdealWeight(aptIdeal, 40);
    expect(a).toBeCloseTo(6, 5);
    expect(b).toBeCloseTo(4, 5);
    expect(a + b).toBeCloseTo(aptIdeal, 5);

    const tally = tallyPoll(
      options,
      [vote(1, 7, a), vote(1, 7, b)],
      [{ id: 7, ideal_parts_percent: aptIdeal }],
    );
    // Two history rows for same property: apartment counted once in apartment set size,
    // weight sums to full apt ideal when both co-owners vote the same option.
    expect(tally.rows[0]?.weight).toBeCloseTo(10, 5);
    expect(tally.rows[0]?.apartments).toBe(1);
  });
});

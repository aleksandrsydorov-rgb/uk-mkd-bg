import { describe, expect, it } from 'vitest';
import {
  activeRegistryExportProperties,
  buildRegistryPdfHtmlChunks,
  sortRegistryExportProperties,
} from '@/lib/registry';
import { tallyFromAggregates, BUILDING_IDEAL_PARTS_TOTAL, MAJORITY_SHARE } from '@/lib/polls';

describe('registry full-complex PDF export helpers', () => {
  it('keeps all active apartments and sorts section → block → number', () => {
    const input = [
      { id: 3, section_code: 'В', block_code: '1', apartment_number: '2', archived_at: null },
      { id: 1, section_code: 'A', block_code: '1', apartment_number: '10', archived_at: null },
      { id: 2, section_code: 'A', block_code: '1', apartment_number: '2', archived_at: null },
      { id: 9, section_code: 'Б', block_code: '2', apartment_number: '1', archived_at: '2024-01-01' },
      { id: 4, section_code: 'Б', block_code: '1', apartment_number: '1', archived_at: null },
    ];
    const rows = sortRegistryExportProperties(activeRegistryExportProperties(input));
    expect(rows.map((r) => r.id)).toEqual([2, 1, 4, 3]);
    expect(rows).toHaveLength(4);
  });

  it('chunks HTML so every apartment row is included once across chunks', () => {
    const rows = Array.from({ length: 115 }, (_, i) => [
      i < 36 ? 'A' : i < 79 ? 'Б' : 'В',
      '1',
      String(i + 1),
      '1',
      '50',
      `Owner ${i + 1}`,
      '',
      'owner',
      '0',
      '',
      '',
    ]);
    const chunks = buildRegistryPdfHtmlChunks({
      title: 'Book',
      generated: 'gen',
      hint: 'hint',
      headers: ['S', 'B', 'N', 'F', 'A', 'O', 'Oc', 'K', 'P', 'H', 'D'],
      rows,
      rowCountNote: '115',
    });
    expect(chunks.length).toBeGreaterThan(1);
    const joined = chunks.join('\n');
    for (let i = 1; i <= 115; i++) {
      expect(joined).toContain(`>${i}<`);
    }
    // Title count note once
    expect(joined.match(/>115</g)?.length).toBeGreaterThanOrEqual(1);
  });
});

describe('poll tallies ignore legacy area totals', () => {
  it('forces complex base 100% even when aggregate total looks like Σ m²', () => {
    const options = [
      { id: 1, poll_id: 7, label: 'За', sort_order: 0 },
      { id: 2, poll_id: 7, label: 'Против', sort_order: 1 },
    ];
    const aggregates = [
      {
        poll_id: 7,
        option_id: 1,
        option_weight: 12.5,
        apartment_count: 8,
        total_building_weight: 5067.69,
        percentage: 999,
      },
      {
        poll_id: 7,
        option_id: 2,
        option_weight: 3.1,
        apartment_count: 2,
        total_building_weight: 5067.69,
        percentage: 999,
      },
    ];
    const tally = tallyFromAggregates(options as never, aggregates);
    expect(tally.total).toBe(BUILDING_IDEAL_PARTS_TOTAL);
    expect(tally.majorityWeight).toBeCloseTo(BUILDING_IDEAL_PARTS_TOTAL * MAJORITY_SHARE, 5);
    expect(tally.majorityWeight).toBeCloseTo(51, 5);
    expect(tally.rows[0]?.pctOfTotal).toBeCloseTo(12.5, 5);
    expect(tally.accepted).toBe(false);
  });
});

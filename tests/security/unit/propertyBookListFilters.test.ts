import { describe, expect, it } from 'vitest';
import {
  EMPTY_PROPERTY_BOOK_LIST_FILTERS,
  collectPropertyBookFilterOptions,
  filterPropertyBookListRows,
  propertyBookListFiltersActive,
  type PropertyBookListRow,
} from '@/lib/propertyBookAdmin';

function row(partial: Partial<PropertyBookListRow> & Pick<PropertyBookListRow, 'property_id' | 'apartment_number'>): PropertyBookListRow {
  return {
    floor: null,
    section_code: null,
    block_code: null,
    purpose: null,
    area_sqm: null,
    ideal_parts_percent: null,
    ownership_type: null,
    owner_count: 0,
    book_complete: true,
    validation: null,
    ...partial,
  };
}

const sample = [
  row({ property_id: 1, apartment_number: '1', block_code: '1', section_code: 'A', floor: 2, book_complete: true }),
  row({ property_id: 2, apartment_number: '10', block_code: '1', section_code: 'B', floor: 3, book_complete: false }),
  row({ property_id: 3, apartment_number: '2', block_code: '2', section_code: 'A', floor: 2, book_complete: false }),
  row({ property_id: 4, apartment_number: '1', block_code: '2', section_code: 'Б', floor: 1, book_complete: true }),
  row({ property_id: 5, apartment_number: '1', block_code: '3', section_code: 'В', floor: 1, book_complete: true }),
  row({ property_id: 6, apartment_number: '10', block_code: '1', section_code: 'A', floor: 1, book_complete: true }),
];

describe('property book list filters', () => {
  it('sorts by section A→Б→В, then block, then natural apartment number', () => {
    const filtered = filterPropertyBookListRows(sample, EMPTY_PROPERTY_BOOK_LIST_FILTERS);
    expect(
      filtered.map((r) => `${r.section_code}/${r.block_code}#${r.apartment_number}`),
    ).toEqual(['A/1#1', 'A/1#10', 'A/2#2', 'B/1#10', 'Б/2#1', 'В/3#1']);
  });

  it('combines completeness, block, section, floor and apartment query', () => {
    const filtered = filterPropertyBookListRows(sample, {
      completeness: 'incomplete',
      block: '1',
      section: 'B',
      floor: '3',
      apartmentQuery: '1',
    });
    expect(filtered.map((r) => r.apartment_number)).toEqual(['10']);
  });

  it('resets to inactive empty filters', () => {
    expect(propertyBookListFiltersActive(EMPTY_PROPERTY_BOOK_LIST_FILTERS)).toBe(false);
    expect(
      propertyBookListFiltersActive({
        ...EMPTY_PROPERTY_BOOK_LIST_FILTERS,
        floor: '2',
      }),
    ).toBe(true);
  });

  it('collects distinct filter options', () => {
    expect(collectPropertyBookFilterOptions(sample)).toEqual({
      blocks: ['1', '2', '3'],
      sections: ['Б', 'В', 'A', 'B'],
      floors: ['1', '2', '3'],
    });
  });
});

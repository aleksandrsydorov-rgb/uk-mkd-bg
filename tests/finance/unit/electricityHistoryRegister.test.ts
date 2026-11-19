import { describe, expect, it } from 'vitest';
import {
  buildElectricityHistoryRegisterRows,
  filterElectricityHistoryRegisterRows,
} from '@/lib/electricityHistoryRegister';

describe('electricityHistoryRegister', () => {
  const properties = [
    { id: 1, apartment_number: '10', section_code: 'Б', block_code: '1', owner_name: 'Иванов' },
    { id: 2, apartment_number: '2', section_code: 'A', block_code: '1', owner_name: 'Petrov' },
    { id: 3, apartment_number: '2', section_code: 'Б', block_code: '2', owner_name: null },
  ];

  const meters = [
    { property_id: 1, meter_number: 'E-100' },
    { property_id: 2, meter_number: 'E-old' },
  ];

  const readings = [
    { property_id: 1, reading_date: '2024-01-01' },
    { property_id: 1, reading_date: '2024-06-15' },
    { property_id: 2, reading_date: '2024-03-01' },
  ];

  it('lists every property; empty history stays; sorts section→block→apt', () => {
    const rows = buildElectricityHistoryRegisterRows(meters, readings, properties);
    // A/1/2 → Б/1/10 → Б/2/2
    expect(rows.map((r) => r.propertyId)).toEqual([2, 1, 3]);
    expect(rows.find((r) => r.propertyId === 3)?.lastEventDate).toBeNull();
    expect(rows.find((r) => r.propertyId === 1)?.lastEventDate).toBe('2024-06-15');
  });

  it('natural-sorts apartment numbers when section and block match', () => {
    const rows = buildElectricityHistoryRegisterRows(
      [],
      [],
      [
        { id: 10, apartment_number: '10', section_code: 'A', block_code: '', owner_name: null },
        { id: 2, apartment_number: '2', section_code: 'A', block_code: '', owner_name: null },
        { id: 1, apartment_number: '1', section_code: 'A', block_code: '', owner_name: null },
      ],
    );
    expect(rows.map((r) => r.apartmentNumber)).toEqual(['1', '2', '10']);
  });

  it('date range affects last event only', () => {
    const rows = buildElectricityHistoryRegisterRows(
      meters,
      readings,
      properties,
      '2024-01-01',
      '2024-02-01',
    );
    expect(rows.find((r) => r.propertyId === 1)?.lastEventDate).toBe('2024-01-01');
    expect(rows.find((r) => r.propertyId === 2)?.lastEventDate).toBeNull();
    expect(rows).toHaveLength(3);
  });

  it('search matches meter numbers including retired', () => {
    const rows = buildElectricityHistoryRegisterRows(meters, readings, properties);
    expect(
      filterElectricityHistoryRegisterRows(rows, {
        query: 'E-old',
        section: '',
        block: '',
        periodFrom: '',
        periodTo: '',
      }).map((r) => r.propertyId),
    ).toEqual([2]);
  });
});

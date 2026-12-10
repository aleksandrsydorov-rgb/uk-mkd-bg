import { describe, expect, it } from 'vitest';
import {
  operatorMissingFields,
  parsePublicOperatorFacts,
} from '@/lib/portalLegal/operatorFacts';

describe('parsePublicOperatorFacts', () => {
  it('maps first-run building profile fields', () => {
    const facts = parsePublicOperatorFacts({
      complex_display_name: 'Amadeus XI',
      operator_name: 'АКВИТЕНС ООД',
      eik: '203078547',
      manager: 'Иван Иванов',
      registered_address: 'гр. Несебър',
      phone: '+359',
      email: 'uk@example.com',
      vat_registered: true,
      vat_number: 'BG203078547',
      correspondence_address: 'к.к. Слънчев бряг',
      apartment_count: 115,
    });
    expect(facts.operator_name).toBe('АКВИТЕНС ООД');
    expect(facts.eik).toBe('203078547');
    expect(facts.apartment_count).toBe(115);
    expect(operatorMissingFields(facts)).toEqual([]);
  });

  it('lists missing imprint fields', () => {
    expect(operatorMissingFields(parsePublicOperatorFacts({}))).toEqual([
      'operatorName',
      'eik',
      'manager',
      'registeredAddress',
      'phone',
      'email',
      'activityAddress',
    ]);
  });

  it('flags VAT number only when VAT-registered without number', () => {
    expect(
      operatorMissingFields(
        parsePublicOperatorFacts({ vat_registered: true, vat_number: null }),
      ),
    ).toContain('vatStatus');
  });
});

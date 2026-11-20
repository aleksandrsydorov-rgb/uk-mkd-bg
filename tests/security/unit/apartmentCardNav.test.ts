import { describe, expect, it } from 'vitest';
import {
  buildApartmentCardHref,
  cardTabForModule,
  isApartmentCardTab,
  parseApartmentCardTab,
} from '@/lib/apartmentCardNav';

describe('apartmentCardNav · tabs', () => {
  it('accepts all card tabs including legacy счётчики', () => {
    const ids = [
      'инфо',
      'жильцы',
      'финансы',
      'заявки',
      'чат',
      'вода',
      'электроэнергия',
      'интернет',
      'счётчики',
    ] as const;
    for (const id of ids) {
      expect(isApartmentCardTab(id)).toBe(true);
      expect(parseApartmentCardTab(id)).toBe(id);
    }
    expect(parseApartmentCardTab('unknown')).toBe('инфо');
    expect(parseApartmentCardTab(null)).toBe('инфо');
  });
});

describe('apartmentCardNav · cardTabForModule', () => {
  it('maps utility modules to split meter tabs', () => {
    expect(cardTabForModule('water')).toBe('вода');
    expect(cardTabForModule('electricity')).toBe('электроэнергия');
    expect(cardTabForModule('internet')).toBe('интернет');
    expect(cardTabForModule('meters')).toBe('счётчики');
    expect(cardTabForModule('finance')).toBe('финансы');
    expect(cardTabForModule('support')).toBe('финансы');
    expect(cardTabForModule('capital')).toBe('финансы');
    expect(cardTabForModule('occupancy')).toBe('жильцы');
    expect(cardTabForModule('requests')).toBe('заявки');
    expect(cardTabForModule('chat')).toBe('чат');
    expect(cardTabForModule('info')).toBe('инфо');
  });
});

describe('apartmentCardNav · href', () => {
  it('omits cardTab for инфо but keeps legacy счётчики', () => {
    const info = buildApartmentCardHref({
      propertyId: 42,
      cardTab: 'инфо',
      mode: 'navigate',
    });
    expect(info).toContain('property=42');
    expect(info).not.toContain('cardTab');

    const meters = buildApartmentCardHref({
      propertyId: 42,
      cardTab: 'счётчики',
      mode: 'navigate',
    });
    expect(meters).toContain('cardTab=%D1%81%D1%87%D1%91%D1%82%D1%87%D0%B8%D0%BA%D0%B8');
  });
});
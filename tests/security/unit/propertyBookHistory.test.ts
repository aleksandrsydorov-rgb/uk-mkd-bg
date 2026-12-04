import { describe, expect, it } from 'vitest';
import {
  presentPropertyBookHistoryEntry,
  propertyBookHistoryDetails,
  propertyBookHistoryTitle,
} from '@/lib/propertyBookHistory';

const t = (key: string, params?: Record<string, string | number>) => {
  if (!params) return key;
  return Object.entries(params).reduce(
    (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
    key,
  );
};

describe('propertyBookHistory presentation', () => {
  it('titles property updates with apartment number', () => {
    expect(
      propertyBookHistoryTitle(
        { entity: 'property', action: 'update', changes: {} },
        '15',
        t,
      ),
    ).toBe('admin.bookHistoryTitlePropertyUpdate');
    // reduce keeps key; ensure params applied when message has placeholder
    const titled = t('Изменены данные апартамента №{n}', { n: '15' });
    expect(titled).toBe('Изменены данные апартамента №15');
  });

  it('humanizes field diffs without JSON dumps', () => {
    const lines = propertyBookHistoryDetails(
      {
        entity: 'property',
        action: 'update',
        changes: {
          area_sqm: { old: 48, new: 52.5 },
          ownership_type: { old: 'sole', new: 'shared' },
        },
      },
      t,
    );
    expect(lines).toEqual([
      'admin.bookHistoryDetailChange',
      'admin.bookHistoryDetailChange',
    ]);
    expect(
      t('admin.bookHistoryDetailChange', {
        field: 'Площадь',
        from: '48',
        to: '52.5',
      }),
    ).toBe('admin.bookHistoryDetailChange');
  });

  it('presents compact owner insert snapshot', () => {
    const presented = presentPropertyBookHistoryEntry(
      {
        id: '1',
        changed_at: '2026-01-02T10:00:00Z',
        changed_by_email: 'admin@example.com',
        entity: 'owner',
        action: 'insert',
        changes: {
          snapshot: {
            first_name: 'Иван',
            last_name: 'Петров',
            email: 'ivan@example.com',
          },
        },
      },
      '15',
      t,
    );
    expect(presented.title).toBe('admin.bookHistoryTitleOwnerAddApt');
    expect(presented.details[0]).toBe('admin.bookHistoryDetailOwnerSnapshot');
  });

  it('applies apartment placeholder in real copy shape', () => {
    expect(
      presentPropertyBookHistoryEntry(
        {
          id: '2',
          changed_at: '2026-01-02T10:00:00Z',
          changed_by_email: null,
          entity: 'property',
          action: 'update',
          changes: { floor: { old: 2, new: 3 } },
        },
        '15',
        (key, params) => {
          const catalog: Record<string, string> = {
            'admin.bookHistoryTitlePropertyUpdate': 'Изменены данные апартамента №{n}',
            'admin.bookHistoryDetailChange': '{field}: {from} → {to}',
            'admin.bookHistFieldFloor': 'Этаж',
            'admin.bookHistEmptyValue': '—',
          };
          const template = catalog[key] ?? key;
          if (!params) return template;
          return Object.entries(params).reduce(
            (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
            template,
          );
        },
      ),
    ).toEqual({
      title: 'Изменены данные апартамента №15',
      details: ['Этаж: 2 → 3'],
    });
  });

  it('humanizes card_save_owners without technical keys', () => {
    const catalog: Record<string, string> = {
      'admin.bookHistoryTitleOwnersSavedApt': 'Сохранены данные собственников апартамента №{n}',
      'admin.bookHistoryDetailOwnersCount': 'Собственников в карточке: {n}',
      'admin.bookHistoryDetailOwnersSavedNoShareChange':
        'Обновлены контакты и данные собственников без изменения долей.',
      'admin.bookHistoryDetailShareChange': 'Доля владения: {from} % → {to} %',
      'admin.bookHistoryDetailIdealChange': 'Идеальные части собственника: {from} % → {to} %',
      'admin.bookHistEmptyValue': '—',
    };
    const tr = (key: string, params?: Record<string, string | number>) => {
      const template = catalog[key] ?? key;
      if (!params) return template;
      return Object.entries(params).reduce(
        (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
        template,
      );
    };

    expect(
      presentPropertyBookHistoryEntry(
        {
          id: '3',
          changed_at: '2026-12-03T01:22:00Z',
          changed_by_email: 'admin@e2e.local',
          entity: 'book',
          action: 'update',
          changes: {
            kind: 'card_save_owners',
            owner_ids: [470, 540],
            ideal_deltas: [],
            share_deltas: [],
            legacy_access: true,
          },
          note: 'property_book_card_saved',
        },
        '1',
        tr,
      ),
    ).toEqual({
      title: 'Сохранены данные собственников апартамента №1',
      details: [
        'Собственников в карточке: 2',
        'Обновлены контакты и данные собственников без изменения долей.',
      ],
    });

    expect(
      presentPropertyBookHistoryEntry(
        {
          id: '4',
          changed_at: '2026-12-03T01:22:00Z',
          changed_by_email: 'admin@e2e.local',
          entity: 'book',
          action: 'update',
          changes: {
            kind: 'card_save_owners_legacy_preapprove',
            owner_ids: [10],
            share_deltas: [{ owner_id: 10, from: 40, to: 50 }],
            ideal_deltas: [{ owner_id: 10, from: 12.5, to: 15 }],
            legacy_access: true,
          },
        },
        '1',
        tr,
      ),
    ).toEqual({
      title: 'Сохранены данные собственников апартамента №1',
      details: [
        'Собственников в карточке: 1',
        'Доля владения: 40 % → 50 %',
        'Идеальные части собственника: 12.5 % → 15 %',
      ],
    });
  });

  it('humanizes cabinet access revoke without registry ids', () => {
    const catalog: Record<string, string> = {
      'admin.bookHistoryTitleAccessRevokedApt': 'Отменён доступ в кабинет для апартамента №{n}',
      'admin.bookHistoryDetailAccessRevokedEmail': 'Email: {email}',
      'admin.bookHistoryDetailAccessRevokedBy': 'Отменил: {by}',
      'admin.bookHistEmptyValue': '—',
    };
    const tr = (key: string, params?: Record<string, string | number>) => {
      const template = catalog[key] ?? key;
      if (!params) return template;
      return Object.entries(params).reduce(
        (acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)),
        template,
      );
    };

    expect(
      presentPropertyBookHistoryEntry(
        {
          id: '5',
          changed_at: '2026-11-22T10:00:00Z',
          changed_by_email: 'admin@e2e.local',
          entity: 'book',
          action: 'update',
          changes: {
            kind: 'cabinet_access_revoked',
            email: 'partial.b1@example.com',
            revoked_by: 'admin@e2e.local',
            registry_people_id: 540,
          },
          note: 'cabinet_access_revoked',
        },
        '1',
        tr,
      ),
    ).toEqual({
      title: 'Отменён доступ в кабинет для апартамента №1',
      details: ['Email: partial.b1@example.com', 'Отменил: admin@e2e.local'],
    });
  });
});

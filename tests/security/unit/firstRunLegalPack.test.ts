import { describe, expect, it } from 'vitest';
import {
  FIRST_RUN_LEGAL_KINDS,
  firstRunLegalTemplate,
  isFirstRunLegalKind,
} from '@/lib/portalLegal/firstRunTemplates';
import { CLIENT_STORAGE_INVENTORY, COOKIE_BANNER_REQUIRED } from '@/lib/portalLegal/cookies';
import { FIRST_RUN_STAGES } from '@/lib/firstRun';

describe('first-run legal pack templates', () => {
  it('covers the five mandatory kinds in BG/RU/EN', () => {
    expect([...FIRST_RUN_LEGAL_KINDS]).toEqual([
      'operator_contacts',
      'portal_terms',
      'privacy',
      'cookies',
      'house_rules',
    ]);
    for (const kind of FIRST_RUN_LEGAL_KINDS) {
      expect(isFirstRunLegalKind(kind)).toBe(true);
      for (const locale of ['bg', 'ru', 'en'] as const) {
        const text = firstRunLegalTemplate(kind, locale);
        expect(text.title.trim().length).toBeGreaterThan(3);
        expect(text.body.trim().length).toBeGreaterThan(40);
      }
    }
  });

  it('is wired before complete in the wizard stage list', () => {
    expect(FIRST_RUN_STAGES).toContain('legal_documents');
    expect(FIRST_RUN_STAGES.indexOf('legal_documents')).toBeLessThan(
      FIRST_RUN_STAGES.indexOf('complete'),
    );
  });

  it('cookie policy stays aligned with the real inventory (no optional banner)', () => {
    expect(COOKIE_BANNER_REQUIRED).toBe(false);
    expect(CLIENT_STORAGE_INVENTORY.every((row) => row.class !== 'optional')).toBe(true);
    const cookies = firstRunLegalTemplate('cookies', 'bg');
    expect(cookies.body).toMatch(/строго необходими/i);
    expect(cookies.body).toMatch(/необязателни|незадължителни/i);
    expect(cookies.body).toMatch(/сесията за вход/i);
    expect(cookies.body).toMatch(/език на интерфейса/i);
    expect(cookies.body).not.toMatch(/sb-\*-auth-token|ui_locale|uk_chat_seen|uk_overview/);
  });

  it('privacy pack uses numbered sections and Category KV blocks in BG/RU/EN', () => {
    for (const locale of ['bg', 'ru', 'en'] as const) {
      const privacy = firstRunLegalTemplate('privacy', locale);
      expect(privacy.body).toMatch(/\n1\.\s/);
      expect(privacy.body).toMatch(/\n3\.\s/);
      expect(privacy.body).toMatch(/Категория 1 —|Category 1 —/);
      expect(privacy.body).toMatch(/^(Категория|Category):/m);
      expect(privacy.body).toMatch(/^(Цель|Цел|Purpose):/m);
      expect(privacy.body).toMatch(/^(Основание|Basis):/m);
      expect(privacy.body).toMatch(/^(Срок|Retention):/m);
      expect(privacy.body).toMatch(/\[.*\]\(https:\/\/www\.cpdp\.bg\/\)/);
      expect(privacy.body).toMatch(/\[.*(GDPR|GDPR).*\]\(https:\/\/eur-lex/);
    }
  });

  it('house rules pack seeds BG/RU/EN like cookies and starts the plea on a new line', () => {
    const bg = firstRunLegalTemplate('house_rules', 'bg');
    const ru = firstRunLegalTemplate('house_rules', 'ru');
    const en = firstRunLegalTemplate('house_rules', 'en');
    expect(bg.body).toMatch(/^Уважаеми жители и гости!\nМолим ви/);
    expect(ru.body).toMatch(/^Уважаемые жители и гости!\nПросим соблюдать/);
    expect(en.body).toMatch(/^Dear residents and guests!\nPlease follow/);
    expect(bg.body).toMatch(/Часове за тишина/);
    expect(ru.body).toMatch(/Часы тишины/);
    expect(en.body).toMatch(/Quiet hours/);
    expect(bg.body).toMatch(/Ползване на басейна/);
    expect(ru.body).toMatch(/Пользование бассейном/);
    expect(en.body).toMatch(/Pool use/);
  });
});

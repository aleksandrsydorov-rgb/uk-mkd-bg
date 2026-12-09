import { describe, expect, it } from 'vitest';
import {
  canRecordPrivacyAckDuringOnboarding,
  onboardingRequiredActionHints,
} from '@/lib/ownerOnboardingPdConsent';
import type { AcceptanceStatus } from '@/lib/portalLegal/acceptance';

function legal(partial: Partial<AcceptanceStatus>): AcceptanceStatus {
  return {
    must_accept: false,
    is_update: false,
    role: 'owner',
    complex_id: 'c1',
    obligation_id: null,
    terms: null,
    privacy: null,
    house_rules: null,
    statements: {
      accept_terms: '',
      ack_privacy: '',
      ack_house_rules: '',
    },
    ...partial,
  };
}

const privacyOffer = {
  revision_id: 'r1',
  text_id: 't1',
  document_kind: 'privacy',
  revision_number: 1,
  effective_on: null,
  title: 'Privacy',
  body: '',
  locale: 'ru' as const,
  translation_missing: false,
  test_edition: false,
  body_sha256: 'x',
};

describe('ownerOnboardingPdConsent', () => {
  it('blocks formal privacy ack while terms are still required', () => {
    expect(
      canRecordPrivacyAckDuringOnboarding(
        legal({ must_accept: true, privacy: privacyOffer }),
      ),
    ).toBe(false);
  });

  it('allows formal privacy ack when terms gate is already clear', () => {
    expect(
      canRecordPrivacyAckDuringOnboarding(
        legal({ must_accept: false, privacy: privacyOffer }),
      ),
    ).toBe(true);
  });

  it('lists missing checkbox hints for confirm step', () => {
    expect(
      onboardingRequiredActionHints({
        pdConsent: false,
        confirmStep: true,
        confirmCorrect: false,
        changeNote: '',
      }),
    ).toEqual(['pdConsentRequired', 'confirmOrChangeRequired']);

    expect(
      onboardingRequiredActionHints({
        pdConsent: true,
        confirmStep: true,
        confirmCorrect: true,
        changeNote: '',
      }),
    ).toEqual([]);
  });
});

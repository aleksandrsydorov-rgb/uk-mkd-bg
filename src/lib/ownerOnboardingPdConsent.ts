import type { AcceptanceStatus } from '@/lib/portalLegal/acceptance';

/**
 * Formal `ack_privacy` via portal_legal_record_acknowledgements requires
 * portal terms already accepted (or included in the same call). During
 * first-login onboarding terms are a later gate — privacy-only RPC fails.
 */
export function canRecordPrivacyAckDuringOnboarding(
  legal: AcceptanceStatus | null | undefined,
): boolean {
  return Boolean(legal?.privacy && !legal.must_accept);
}

/** Visible hints when required onboarding actions are still unchecked. */
export function onboardingRequiredActionHints(args: {
  pdConsent: boolean;
  /** Confirm-data step: need confirmCorrect or a change note. */
  confirmStep?: boolean;
  confirmCorrect?: boolean;
  changeNote?: string;
}): Array<'pdConsentRequired' | 'confirmOrChangeRequired'> {
  const hints: Array<'pdConsentRequired' | 'confirmOrChangeRequired'> = [];
  if (!args.pdConsent) hints.push('pdConsentRequired');
  if (args.confirmStep) {
    const note = String(args.changeNote ?? '').trim();
    if (!args.confirmCorrect && !note) hints.push('confirmOrChangeRequired');
  }
  return hints;
}

/**
 * Public operator imprint.
 * Live values come from first-run / building profile via public_portal_operator_facts().
 * Registry links are static (official portals), not complex-specific.
 */

export type PublicOperatorFacts = {
  complex_display_name: string | null;
  complex_address: string | null;
  apartment_count: number | null;
  operator_name: string | null;
  legal_form: string | null;
  registration_country: string | null;
  eik: string | null;
  vat_registered: boolean;
  vat_number: string | null;
  manager: string | null;
  manager_title: string | null;
  registered_address: string | null;
  correspondence_address: string | null;
  phone: string | null;
  email: string | null;
};

export const OPERATOR_REGISTRY_LINKS = [
  {
    id: 'commercial' as const,
    href: 'https://portal.registryagency.bg/',
  },
  {
    id: 'mrrb' as const,
    href: 'https://www.mrrb.bg/',
  },
] as const;

export const EMPTY_OPERATOR_FACTS: PublicOperatorFacts = {
  complex_display_name: null,
  complex_address: null,
  apartment_count: null,
  operator_name: null,
  legal_form: null,
  registration_country: null,
  eik: null,
  vat_registered: false,
  vat_number: null,
  manager: null,
  manager_title: null,
  registered_address: null,
  correspondence_address: null,
  phone: null,
  email: null,
};

export function parsePublicOperatorFacts(raw: unknown): PublicOperatorFacts {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...EMPTY_OPERATOR_FACTS };
  }
  const row = raw as Record<string, unknown>;
  const text = (key: string) => {
    const v = row[key];
    if (v == null) return null;
    const s = String(v).trim();
    return s ? s : null;
  };
  const apt = row.apartment_count;
  return {
    complex_display_name: text('complex_display_name'),
    complex_address: text('complex_address'),
    apartment_count:
      apt == null || apt === ''
        ? null
        : Number.isFinite(Number(apt))
          ? Number(apt)
          : null,
    operator_name: text('operator_name'),
    legal_form: text('legal_form'),
    registration_country: text('registration_country'),
    eik: text('eik'),
    vat_registered: row.vat_registered === true,
    vat_number: text('vat_number'),
    manager: text('manager'),
    manager_title: text('manager_title'),
    registered_address: text('registered_address'),
    correspondence_address: text('correspondence_address'),
    phone: text('phone'),
    email: text('email'),
  };
}

export function operatorMissingFields(facts: PublicOperatorFacts): Array<
  'phone' | 'email' | 'activityAddress' | 'vatStatus' | 'operatorName' | 'eik' | 'manager' | 'registeredAddress'
> {
  const missing: Array<
    'phone' | 'email' | 'activityAddress' | 'vatStatus' | 'operatorName' | 'eik' | 'manager' | 'registeredAddress'
  > = [];
  if (!facts.operator_name) missing.push('operatorName');
  if (!facts.eik) missing.push('eik');
  if (!facts.manager) missing.push('manager');
  if (!facts.registered_address) missing.push('registeredAddress');
  if (!facts.phone) missing.push('phone');
  if (!facts.email) missing.push('email');
  if (!facts.correspondence_address) missing.push('activityAddress');
  // vat_registered is always present from profile (boolean); only flag missing if VAT
  // is claimed without a number.
  if (facts.vat_registered && !facts.vat_number) missing.push('vatStatus');
  return missing;
}

/** @deprecated Hardcoded Amadeus imprint — kept only for emergency fallback if RPC missing. */
export const OPERATOR_FACTS = {
  complexBg: 'Амадеус XI',
  complexEn: 'Amadeus XI',
  operatorName: '„АКВИТЕНС“ ООД',
  eik: '203078547',
  manager: 'Татяна Черенкова',
  registeredAddress:
    'гр. Несебър, п.к. 8230, к.к. „Сл. Бряг“, к-с „Амадеус XI“, вх. Б, ет. 5, ап. 34Б',
  certificateNumber: '02-01-549',
  certificateIssuedOn: '10.08.2026',
  certificateValidUntil: '10.08.2031',
  apartmentCount: 116,
  registries: OPERATOR_REGISTRY_LINKS,
  missingForPublication: ['phone', 'email', 'activityAddress', 'vatStatus'] as const,
} as const;

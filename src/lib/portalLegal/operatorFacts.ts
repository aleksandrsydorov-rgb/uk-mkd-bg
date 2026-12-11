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

type OperatorLocaleLabels = {
  complex: string;
  complexAddress: string;
  name: string;
  legalForm: string;
  eik: string;
  country: string;
  phone: string;
  email: string;
  registeredAddress: string;
  correspondenceAddress: string;
  manager: string;
  vat: string;
  vatYes: string;
  vatNo: string;
};

function operatorLocaleLabels(locale: 'bg' | 'ru' | 'en'): OperatorLocaleLabels {
  if (locale === 'bg') {
    return {
      complex: 'Комплекс',
      complexAddress: 'Адрес на комплекса',
      name: 'Оператор',
      legalForm: 'Правна форма',
      eik: 'ЕИК',
      country: 'Държава на регистрация',
      phone: 'Телефон',
      email: 'Имейл',
      registeredAddress: 'Адрес по регистъра',
      correspondenceAddress: 'Адрес за кореспонденция',
      manager: 'Управител',
      vat: 'ДДС',
      vatYes: 'регистриран по ЗДДС',
      vatNo: 'не е регистриран по ЗДДС',
    };
  }
  if (locale === 'ru') {
    return {
      complex: 'Комплекс',
      complexAddress: 'Адрес комплекса',
      name: 'Оператор',
      legalForm: 'Правовая форма',
      eik: 'ЕИК',
      country: 'Страна регистрации',
      phone: 'Телефон',
      email: 'E-mail',
      registeredAddress: 'Адрес по реестру',
      correspondenceAddress: 'Адрес для корреспонденции',
      manager: 'Управитель',
      vat: 'НДС',
      vatYes: 'зарегистрирован по НДС',
      vatNo: 'не зарегистрирован по НДС',
    };
  }
  return {
    complex: 'Complex',
    complexAddress: 'Complex address',
    name: 'Operator',
    legalForm: 'Legal form',
    eik: 'Registration no.',
    country: 'Registration country',
    phone: 'Phone',
    email: 'Email',
    registeredAddress: 'Registry address',
    correspondenceAddress: 'Correspondence address',
    manager: 'Manager',
    vat: 'VAT',
    vatYes: 'VAT-registered',
    vatNo: 'Not VAT-registered',
  };
}

/** Full operator imprint from the complex card (no apartment count) — draft body BG/RU/EN. */
export function formatOperatorImprintBody(
  facts: PublicOperatorFacts,
  locale: 'bg' | 'ru' | 'en',
): string {
  const labels = operatorLocaleLabels(locale);
  const lines: string[] = [];
  if (facts.complex_display_name) lines.push(`${labels.complex}: ${facts.complex_display_name}`);
  if (facts.complex_address) lines.push(`${labels.complexAddress}: ${facts.complex_address}`);
  const operatorLine = [facts.operator_name, facts.legal_form].filter(Boolean).join(', ');
  if (operatorLine) lines.push(`${labels.name}: ${operatorLine}`);
  if (facts.eik) lines.push(`${labels.eik}: ${facts.eik}`);
  if (facts.registration_country) lines.push(`${labels.country}: ${facts.registration_country}`);
  if (facts.manager) {
    lines.push(
      `${labels.manager}${facts.manager_title ? ` (${facts.manager_title})` : ''}: ${facts.manager}`,
    );
  }
  if (facts.registered_address) {
    lines.push(`${labels.registeredAddress}: ${facts.registered_address}`);
  }
  if (facts.correspondence_address) {
    lines.push(`${labels.correspondenceAddress}: ${facts.correspondence_address}`);
  }
  if (facts.phone) lines.push(`${labels.phone}: ${facts.phone}`);
  if (facts.email) lines.push(`${labels.email}: ${facts.email}`);
  lines.push(
    `${labels.vat}: ${
      facts.vat_number ? facts.vat_number : facts.vat_registered ? labels.vatYes : labels.vatNo
    }`,
  );
  return lines.join('\n');
}

/** Compact contact lines for cookie/terms/privacy contact sections. */
export function formatOperatorContactBlock(
  facts: PublicOperatorFacts,
  locale: 'bg' | 'ru' | 'en',
): string {
  const labels = operatorLocaleLabels(locale);
  const lines: string[] = [];
  if (facts.operator_name) lines.push(`${labels.name}: ${facts.operator_name}`);
  if (facts.eik) lines.push(`${labels.eik}: ${facts.eik}`);
  if (facts.manager) {
    lines.push(
      `${labels.manager}: ${facts.manager}${facts.manager_title ? ` (${facts.manager_title})` : ''}`,
    );
  }
  const address = facts.correspondence_address || facts.registered_address;
  if (address) lines.push(`${labels.registeredAddress}: ${address}`);
  if (facts.phone) lines.push(`${labels.phone}: ${facts.phone}`);
  if (facts.email) lines.push(`${labels.email}: ${facts.email}`);
  return lines.join('\n');
}

const CONTACT_ANCHORS: Record<'bg' | 'ru' | 'en', string[]> = {
  bg: [
    'Въпроси — контактите на оператора.',
    'За въпроси — контактите на оператора.',
    'За връзка по въпроси относно тази политика и за упражняване на права — контактите на оператора.',
  ],
  ru: [
    'Вопросы — на контакты оператора.',
    'По вопросам этой политики и для осуществления прав — на контакты оператора.',
  ],
  en: [
    'Questions: operator contacts.',
    'Contact the operator for questions.',
    'For questions about this policy and to exercise your rights — contact the operator.',
  ],
};

/**
 * Appends complex-card contacts under the document’s contact placeholder, once.
 * Keeps contacts in sync with the card when drafts are (re)filled from templates.
 */
export function applyOperatorContactsToLegalBody(
  body: string,
  locale: 'bg' | 'ru' | 'en',
  facts: PublicOperatorFacts,
): string {
  const block = formatOperatorContactBlock(facts, locale);
  if (!block || !body) return body;
  if (
    (facts.email && body.includes(facts.email)) ||
    (facts.phone && body.includes(facts.phone)) ||
    (facts.eik && body.includes(facts.eik) && facts.operator_name && body.includes(facts.operator_name))
  ) {
    return body;
  }
  for (const anchor of CONTACT_ANCHORS[locale]) {
    if (!body.includes(anchor)) continue;
    return body.replace(anchor, `${anchor}\n${block}`);
  }
  return body;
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

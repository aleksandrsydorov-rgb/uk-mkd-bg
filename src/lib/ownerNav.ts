export type OwnerMenu =
  | 'обзор'
  | 'квартира'
  | 'жильцы'
  | 'финансы'
  | 'интернет'
  | 'охрана'
  | 'уборка'
  | 'бюджет'
  | 'собрания'
  | 'решения'
  | 'счётчики'
  | 'документы'
  | 'документация'
  | 'опросы'
  | 'ук'
  | 'услуги'
  | 'работа_ук'
  | 'настройки'
  | 'потвърждения';

export type OwnerMgmtTab = 'заявки' | 'объявления' | 'расходы' | 'чат' | 'опросы';

/** «Связь и новости» tabs. */
export type OwnerCommTab = 'заявки' | 'объявления' | 'чат' | 'опросы';

/** Facility services under section=services (Охрана / Уборка / Интернет). */
export type OwnerFacilityTab = 'охрана' | 'уборка' | 'интернет';

/**
 * Legacy «Работа УК» tab ids kept for URL / deep-link compatibility.
 * UI now shows only budget execution under Работа УК;
 * building docs live under «Документы» (`потвърждения`) with cabinet tab `complex`.
 */
export type OwnerUkWorkTab = 'expenses' | 'budget' | 'execution' | 'documents';

/** Unified owner «Документы» panel: rules/terms vs complex building documentation. */
export type OwnerDocsCabinetTab = 'rules' | 'complex';

const SECTION_TO_MENU: Record<string, OwnerMenu> = {
  overview: 'обзор',
  обзор: 'обзор',
  apartment: 'квартира',
  apt: 'квартира',
  квартира: 'квартира',
  residency: 'жильцы',
  occupancy: 'жильцы',
  living: 'жильцы',
  жильцы: 'жильцы',
  finance: 'финансы',
  финансы: 'финансы',
  internet: 'интернет',
  интернет: 'интернет',
  security: 'охрана',
  охрана: 'охрана',
  cleaning: 'уборка',
  уборка: 'уборка',
  budget: 'бюджет',
  бюджет: 'бюджет',
  meetings: 'собрания',
  собрания: 'собрания',
  decisions: 'решения',
  решения: 'решения',
  meters: 'счётчики',
  счётчики: 'счётчики',
  documents: 'документы',
  документы: 'документы',
  'building-docs': 'потвърждения',
  building_docs: 'потвърждения',
  building_documents: 'потвърждения',
  документация: 'потвърждения',
  'building-documentation': 'потвърждения',
  acknowledgements: 'потвърждения',
  потвърждения: 'потвърждения',
  docs: 'потвърждения',
  polls: 'опросы',
  опросы: 'опросы',
  management: 'ук',
  uk: 'ук',
  ук: 'ук',
  requests: 'ук',
  заявки: 'ук',
  messages: 'ук',
  announcements: 'ук',
  сообщения: 'ук',
  объявления: 'ук',
  services: 'услуги',
  услуги: 'услуги',
  facility: 'услуги',
  expenses: 'работа_ук',
  расходы: 'работа_ук',
  расходы_ук: 'работа_ук',
  'uk-work': 'работа_ук',
  uk_work: 'работа_ук',
  работа_ук: 'работа_ук',
  'mc-work': 'работа_ук',
  chat: 'ук',
  чат: 'ук',
  settings: 'настройки',
  notifications: 'настройки',
  настройки: 'настройки',
  уведомления: 'настройки',
};

const TAB_TO_MGMT: Record<string, OwnerMgmtTab> = {
  requests: 'заявки',
  заявки: 'заявки',
  announcements: 'объявления',
  messages: 'объявления',
  сообщения: 'объявления',
  объявления: 'объявления',
  expenses: 'расходы',
  расходы: 'расходы',
  расходы_ук: 'расходы',
  chat: 'чат',
  чат: 'чат',
  polls: 'опросы',
  опросы: 'опросы',
};

const MENU_TO_SECTION: Record<OwnerMenu, string> = {
  обзор: 'overview',
  квартира: 'apartment',
  жильцы: 'residency',
  финансы: 'finance',
  интернет: 'internet',
  охрана: 'security',
  уборка: 'cleaning',
  бюджет: 'budget',
  собрания: 'meetings',
  решения: 'decisions',
  счётчики: 'meters',
  документы: 'documents',
  документация: 'building-docs',
  потвърждения: 'docs',
  опросы: 'polls',
  ук: 'management',
  услуги: 'services',
  работа_ук: 'uk-work',
  настройки: 'settings',
};

const FACILITY_TAB_TO_PARAM: Record<OwnerFacilityTab, string> = {
  охрана: 'security',
  уборка: 'cleaning',
  интернет: 'internet',
};

const PARAM_TO_FACILITY_TAB: Record<string, OwnerFacilityTab> = {
  security: 'охрана',
  охрана: 'охрана',
  cleaning: 'уборка',
  уборка: 'уборка',
  internet: 'интернет',
  интернет: 'интернет',
};

const UK_WORK_TAB_TO_PARAM: Record<OwnerUkWorkTab, string> = {
  expenses: 'expenses',
  budget: 'budget',
  execution: 'execution',
  documents: 'documents',
};

const PARAM_TO_UK_WORK_TAB: Record<string, OwnerUkWorkTab> = {
  expenses: 'expenses',
  расходы: 'expenses',
  budget: 'budget',
  бюджет: 'budget',
  execution: 'execution',
  исполнение: 'execution',
  'budget-execution': 'execution',
  исполнение_бюджета: 'execution',
  documents: 'documents',
  документы: 'documents',
};

const MGMT_TO_TAB: Record<OwnerMgmtTab, string> = {
  заявки: 'requests',
  объявления: 'announcements',
  расходы: 'expenses',
  чат: 'chat',
  опросы: 'polls',
};

export function isOwnerCommTab(tab: OwnerMgmtTab | null | undefined): tab is OwnerCommTab {
  return tab === 'заявки' || tab === 'объявления' || tab === 'чат' || tab === 'опросы';
}

function norm(raw: string | null | undefined) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^#/, '');
}

export function parseOwnerNav(url: URL): {
  menu?: OwnerMenu;
  mgmt?: OwnerMgmtTab;
  facility?: OwnerFacilityTab;
  ukWork?: OwnerUkWorkTab;
} {
  const section = norm(url.searchParams.get('section') || url.searchParams.get('menu') || url.hash);
  const tab = norm(url.searchParams.get('tab') || url.searchParams.get('mgmtTab'));
  const serviceTab = norm(url.searchParams.get('serviceTab'));
  const ukWorkRaw = norm(url.searchParams.get('ukWorkTab') || url.searchParams.get('uk_work_tab'));
  let menu = SECTION_TO_MENU[section];
  const mgmt = TAB_TO_MGMT[tab] ?? TAB_TO_MGMT[section];
  const facility =
    PARAM_TO_FACILITY_TAB[serviceTab] ||
    (menu === 'охрана' || menu === 'уборка' || menu === 'интернет' ? menu : undefined);
  let ukWork =
    PARAM_TO_UK_WORK_TAB[ukWorkRaw] ||
    (menu === 'работа_ук' ? PARAM_TO_UK_WORK_TAB[tab] : undefined) ||
    (mgmt === 'расходы' && (!menu || menu === 'работа_ук') ? 'expenses' : undefined);
  // Legacy: building docs → unified «Документы» (потвърждения) / complex tab.
  if (
    ukWork === 'documents' &&
    (!menu || menu === 'работа_ук' || menu === 'бюджет' || menu === 'документы' || menu === 'документация')
  ) {
    menu = 'потвърждения';
  } else if (
    menu === 'документы' &&
    (tab === 'documents' || tab === 'документы' || tab === 'building-docs' || tab === 'complex')
  ) {
    menu = 'потвърждения';
    ukWork = 'documents';
  } else if (menu === 'документация') {
    menu = 'потвърждения';
  }
  return { menu, mgmt, facility, ukWork };
}

const CABINET_TAB_TO_PARAM: Record<OwnerDocsCabinetTab, string> = {
  rules: 'rules',
  complex: 'complex',
};

const PARAM_TO_CABINET_TAB: Record<string, OwnerDocsCabinetTab> = {
  rules: 'rules',
  terms: 'rules',
  legal: 'rules',
  acknowledgements: 'rules',
  complex: 'complex',
  building: 'complex',
  documents: 'complex',
  docs: 'complex',
};

export function ownerDocsCabinetParam(tab: OwnerDocsCabinetTab) {
  return CABINET_TAB_TO_PARAM[tab];
}

export function parseOwnerDocsCabinetTab(raw: string | null | undefined): OwnerDocsCabinetTab | null {
  const key = norm(raw);
  return PARAM_TO_CABINET_TAB[key] ?? null;
}

export function ownerSectionParam(menu: OwnerMenu) {
  return MENU_TO_SECTION[menu];
}

export function ownerMgmtParam(tab: OwnerMgmtTab) {
  return MGMT_TO_TAB[tab];
}

export function ownerFacilityParam(tab: OwnerFacilityTab) {
  return FACILITY_TAB_TO_PARAM[tab];
}

export function parseOwnerFacilityTab(raw: string | null | undefined): OwnerFacilityTab | null {
  const key = norm(raw);
  return PARAM_TO_FACILITY_TAB[key] ?? null;
}

export function ownerUkWorkParam(tab: OwnerUkWorkTab) {
  return UK_WORK_TAB_TO_PARAM[tab];
}

export function parseOwnerUkWorkTab(raw: string | null | undefined): OwnerUkWorkTab | null {
  const key = norm(raw);
  return PARAM_TO_UK_WORK_TAB[key] ?? null;
}

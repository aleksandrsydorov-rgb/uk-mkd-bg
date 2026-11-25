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
  | 'опросы'
  | 'ук'
  | 'услуги'
  | 'работа_ук'
  | 'настройки'
  | 'потвърждения';

export type OwnerMgmtTab = 'заявки' | 'объявления' | 'расходы' | 'чат' | 'опросы';

/** «Связь и новости» tabs (no expenses — those stay in Работа УК). */
export type OwnerCommTab = 'заявки' | 'объявления' | 'чат' | 'опросы';

/** Facility services under section=services (Охрана / Уборка / Интернет). */
export type OwnerFacilityTab = 'охрана' | 'уборка' | 'интернет';

/** «Работа УК» tabs: expenses → budget → execution → documents. */
export type OwnerUkWorkTab = 'expenses' | 'budget' | 'execution' | 'documents';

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
  acknowledgements: 'потвърждения',
  потвърждения: 'потвърждения',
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
  потвърждения: 'acknowledgements',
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
  // Legacy: Documents & info → Documents now lives under Работа УК.
  // Rewrite menu immediately so persist cannot land on Собрания and drop tab=.
  if (
    menu === 'документы' &&
    (ukWork === 'documents' || tab === 'documents' || tab === 'документы')
  ) {
    menu = 'работа_ук';
    ukWork = 'documents';
  }
  return { menu, mgmt, facility, ukWork };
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

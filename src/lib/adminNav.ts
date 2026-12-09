/** R1-UX-IMPLEMENT — approved admin/staff navigation composition (leaves stay permission-gated). */

export type AdminNavSection =
  | 'обзор'
  | 'квартиры'
  | 'книга'
  | 'смены'
  | 'заявки'
  | 'рабочие_задачи'
  | 'мои_задачи'
  | 'доступные_заявки'
  | 'счётчики'
  | 'вода'
  | 'показания'
  | 'персонал'
  | 'настройки'
  | 'уведомления'
  | 'такса'
  | 'депозит'
  | 'электроэнергия'
  | 'капремонт'
  | 'интернет'
  | 'блокировка'
  | 'охрана'
  | 'уборка'
  | 'инвентарь'
  | 'моя_инвентаризация'
  | 'бюджет'
  | 'собрания'
  | 'решения'
  | 'расходы'
  | 'мои_расходы'
  | 'отчётность'
  | 'тарифы'
  | 'опросы'
  | 'документы'
  | 'правни'
  | 'объявления'
  | 'чат'
  | 'платформа'
  | 'активация'
  | 'начальная_настройка';

export type AdminNavGroup = {
  id: string;
  /** i18n key under admin.* */
  labelKey: string;
  items: AdminNavSection[];
};

export type AdminNavFlags = {
  isComplexAdmin: boolean;
  showMyTasks: boolean;
  /** Field self-claim pool (separate menu leaf from «Мои задачи»). */
  showAvailableRequests: boolean;
  showInventoryStaff: boolean;
  showApartments: boolean;
  showBook: boolean;
  showTransfers: boolean;
  showServiceLock: boolean;
  showSecurity: boolean;
  showCleaning: boolean;
  showInventory: boolean;
  /** Utilities workplace: meters / readings (module ready + role). */
  showWater: boolean;
  showElectricity: boolean;
  /** Finance workplace leaves for the same modules (ready + finance role). */
  showWaterFinance: boolean;
  showElectricityFinance: boolean;
  showSupportFee: boolean;
  /** Owner deposit wallet workplace (admin / accountant). */
  showOwnerDeposit: boolean;
  showCapital: boolean;
  showInternet: boolean;
  /** Finance workplace for internet (register / payment card). */
  showInternetFinance: boolean;
  showExpenses: boolean;
  /** Engineer personal expense workplace (own rows only). */
  showMyExpenses: boolean;
  showBudget: boolean;
  /** Unified water+electricity readings workplace for engineer. */
  showReadings: boolean;
  /** Engineer technical internet workplace (system WOs, no finance). */
  showEngineerInternet: boolean;
  showTariffs: boolean;
  showReporting: boolean;
  showRequests: boolean;
  showWorkOrders: boolean;
  showAnnouncements: boolean;
  showPolls: boolean;
  showChat: boolean;
  /** RC8+: General Meetings workplace (AdminDocumentsDecisions mode=meetings). */
  showMeetings: boolean;
  showDocuments: boolean;
  showLegalDocuments: boolean;
  showStaff: boolean;
  showSettings: boolean;
  /** Complex admin notifications / email workplace. */
  showNotifications: boolean;
  showInitialSetup: boolean;
  showPlatform: boolean;
  showUserActivation: boolean;
};

function nonempty(items: AdminNavSection[]): AdminNavSection[] {
  return items.filter(Boolean);
}

/** Administrator — approved top-level groups (empty groups omitted). */
export function buildAdminNavGroups(f: AdminNavFlags): AdminNavGroup[] {
  const groups: AdminNavGroup[] = [
    { id: 'overview', labelKey: 'overview', items: ['обзор'] },
    {
      id: 'objects',
      labelKey: 'menuObjectsResidence',
      items: nonempty([
        ...(f.showApartments ? (['квартиры'] as const) : []),
        ...(f.showBook ? (['книга'] as const) : []),
        ...(f.showTransfers ? (['смены'] as const) : []),
      ]),
    },
    {
      id: 'finance',
      labelKey: 'menuFinance',
      items: nonempty([
        // Dual-entry with Economy: Finance → Такса = payments register (tab=finance).
        ...(f.showSupportFee ? (['такса'] as const) : []),
        ...(f.showOwnerDeposit ? (['депозит'] as const) : []),
        ...(f.showCapital ? (['капремонт'] as const) : []),
        // Same module surfaces as Utilities — finance entry opens the finance tab.
        ...(f.showWaterFinance ? (['вода'] as const) : []),
        ...(f.showElectricityFinance ? (['электроэнергия'] as const) : []),
        ...(f.showInternetFinance ? (['интернет'] as const) : []),
      ]),
    },
    {
      id: 'economy',
      labelKey: 'menuEconomyManagement',
      items: nonempty([
        // Dual-entry with Finance: Economy → Такса / Капремонт = module tabs (overview…).
        ...(f.showSupportFee ? (['такса'] as const) : []),
        ...(f.showCapital ? (['капремонт'] as const) : []),
        ...(f.showExpenses ? (['расходы'] as const) : []),
        ...(f.showBudget ? (['бюджет'] as const) : []),
        ...(f.showTariffs ? (['тарифы'] as const) : []),
        // Service lock: same section URL/ACL; moved from Objects into Economy.
        ...(f.showServiceLock ? (['блокировка'] as const) : []),
        // User activation: same section URL/ACL; moved from System into Economy.
        ...(f.showUserActivation ? (['активация'] as const) : []),
        ...(f.showReporting ? (['отчётность'] as const) : []),
      ]),
    },
    {
      id: 'utilities',
      labelKey: 'menuUtilitiesMetering',
      items: nonempty([
        ...(f.showWater ? (['вода'] as const) : []),
        // Meters / readings entry into the same water & electricity modules.
        ...(f.showElectricity ? (['электроэнергия'] as const) : []),
        ...(f.showInternet ? (['интернет'] as const) : []),
      ]),
    },
    {
      id: 'services',
      labelKey: 'menuServices',
      items: nonempty([
        ...(f.showSecurity ? (['охрана'] as const) : []),
        ...(f.showCleaning ? (['уборка'] as const) : []),
      ]),
    },
    {
      id: 'operations',
      labelKey: 'menuOperations',
      items: nonempty([
        ...(f.showRequests ? (['заявки'] as const) : []),
        ...(f.showWorkOrders ? (['рабочие_задачи'] as const) : []),
        ...(f.showMyTasks ? (['мои_задачи'] as const) : []),
        ...(f.showInventory ? (['инвентарь'] as const) : []),
        ...(f.showInventoryStaff ? (['моя_инвентаризация'] as const) : []),
      ]),
    },
    {
      id: 'comms',
      labelKey: 'menuComm',
      items: nonempty([
        ...(f.showAnnouncements ? (['объявления'] as const) : []),
        ...(f.showPolls ? (['опросы'] as const) : []),
        ...(f.showChat ? (['чат'] as const) : []),
      ]),
    },
    {
      id: 'docs',
      labelKey: 'menuDocs',
      items: nonempty([
        ...(f.showMeetings ? (['собрания'] as const) : []),
        ...(f.showDocuments ? (['документы'] as const) : []),
        ...(f.showLegalDocuments ? (['правни'] as const) : []),
      ]),
    },
    {
      id: 'system',
      labelKey: 'menuSystem',
      items: nonempty([
        ...(f.showStaff ? (['персонал'] as const) : []),
        ...(f.showSettings ? (['настройки'] as const) : []),
        ...(f.showNotifications ? (['уведомления'] as const) : []),
        ...(f.showInitialSetup ? (['начальная_настройка'] as const) : []),
        ...(f.showPlatform ? (['платформа'] as const) : []),
      ]),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/**
 * Staff — at most 6 sections from the approved set, capability-filtered.
 * Accountant finance / economy leaves appear when present (still ≤6 total groups).
 */
export function buildStaffNavGroups(f: AdminNavFlags): AdminNavGroup[] {
  const candidates: AdminNavGroup[] = [
    { id: 'overview', labelKey: 'overview', items: ['обзор'] },
    {
      id: 'mytasks',
      labelKey: 'myTasks',
      items: nonempty([
        ...(f.showMyTasks ? (['мои_задачи'] as const) : []),
        ...(f.showInventoryStaff ? (['моя_инвентаризация'] as const) : []),
      ]),
    },
    {
      id: 'objects',
      labelKey: 'menuObjects',
      items: nonempty([
        ...(f.showApartments ? (['квартиры'] as const) : []),
        ...(f.showBook ? (['книга'] as const) : []),
        ...(f.showTransfers ? (['смены'] as const) : []),
      ]),
    },
    {
      id: 'finance',
      labelKey: 'menuFinance',
      items: nonempty([
        ...(f.showSupportFee ? (['такса'] as const) : []),
        ...(f.showOwnerDeposit ? (['депозит'] as const) : []),
        ...(f.showCapital ? (['капремонт'] as const) : []),
        ...(f.showWaterFinance ? (['вода'] as const) : []),
        ...(f.showElectricityFinance ? (['электроэнергия'] as const) : []),
        ...(f.showInternetFinance ? (['интернет'] as const) : []),
      ]),
    },
    {
      id: 'economy',
      labelKey: 'menuEconomyManagement',
      items: nonempty([
        ...(f.showSupportFee ? (['такса'] as const) : []),
        ...(f.showCapital ? (['капремонт'] as const) : []),
        ...(f.showExpenses ? (['расходы'] as const) : []),
        ...(f.showBudget ? (['бюджет'] as const) : []),
        ...(f.showTariffs ? (['тарифы'] as const) : []),
        ...(f.showServiceLock ? (['блокировка'] as const) : []),
        ...(f.showUserActivation ? (['активация'] as const) : []),
        ...(f.showReporting ? (['отчётность'] as const) : []),
      ]),
    },
    {
      id: 'maintenance',
      labelKey: 'menuMaintenance',
      items: nonempty([
        ...(f.showRequests ? (['заявки'] as const) : []),
        ...(f.showWorkOrders ? (['рабочие_задачи'] as const) : []),
        ...(f.showWater ? (['вода'] as const) : []),
        ...(f.showElectricity ? (['электроэнергия'] as const) : []),
        ...(f.showInternet ? (['интернет'] as const) : []),
        ...(f.showInventory ? (['инвентарь'] as const) : []),
      ]),
    },
    {
      // After metering group when present; staff has no separate utilities group.
      id: 'services',
      labelKey: 'menuServices',
      items: nonempty([
        ...(f.showSecurity ? (['охрана'] as const) : []),
        ...(f.showCleaning ? (['уборка'] as const) : []),
      ]),
    },
    {
      id: 'comms',
      labelKey: 'menuComm',
      items: nonempty([
        ...(f.showAnnouncements ? (['объявления'] as const) : []),
        ...(f.showPolls ? (['опросы'] as const) : []),
        ...(f.showChat ? (['чат'] as const) : []),
      ]),
    },
    {
      // Same IA as admin: meetings + building docs are not Communication (polls stay in comms).
      id: 'docs',
      labelKey: 'menuDocs',
      items: nonempty([
        ...(f.showMeetings ? (['собрания'] as const) : []),
        ...(f.showDocuments ? (['документы'] as const) : []),
      ]),
    },
    {
      id: 'settings',
      labelKey: 'settings',
      items: nonempty([
        ...(f.showSettings ? (['настройки'] as const) : []),
        ...(f.showNotifications ? (['уведомления'] as const) : []),
        ...(f.showStaff ? (['персонал'] as const) : []),
      ]),
    },
  ];

  const filled = candidates.filter((g) => g.items.length > 0);
  // Cap at 6: keep overview + highest-signal groups.
  if (filled.length <= 6) return filled;
  const priority = [
    'overview',
    'mytasks',
    'objects',
    'finance',
    'economy',
    'maintenance',
    'services',
    'comms',
    'docs',
    'settings',
  ];
  const ranked = [...filled].sort(
    (a, b) => priority.indexOf(a.id) - priority.indexOf(b.id),
  );
  return ranked.slice(0, 6).sort((a, b) => priority.indexOf(a.id) - priority.indexOf(b.id));
}

/**
 * Engineer — flat agreed menu (one leaf per group, no nested duplicate labels):
 * Обзор · Мои задачи · Доступные заявки · Объекты · Показания · Интернет · Мои расходы · Мои настройки
 * Documents catalog is intentionally omitted (server also denies building_documents).
 */
export function buildEngineerNavGroups(f: AdminNavFlags): AdminNavGroup[] {
  const groups: AdminNavGroup[] = [
    { id: 'overview', labelKey: 'overview', items: ['обзор'] },
    {
      id: 'mytasks',
      labelKey: 'myTasks',
      items: nonempty([...(f.showMyTasks ? (['мои_задачи'] as const) : [])]),
    },
    {
      id: 'availableRequests',
      labelKey: 'availableRequests',
      items: nonempty([
        ...(f.showAvailableRequests ? (['доступные_заявки'] as const) : []),
      ]),
    },
    {
      id: 'objects',
      labelKey: 'menuObjects',
      items: nonempty([...(f.showApartments ? (['квартиры'] as const) : [])]),
    },
    {
      id: 'readings',
      labelKey: 'readingsNav',
      items: nonempty([...(f.showReadings ? (['показания'] as const) : [])]),
    },
    {
      id: 'internet',
      labelKey: 'internet',
      items: nonempty([...(f.showEngineerInternet ? (['интернет'] as const) : [])]),
    },
    {
      id: 'myexpenses',
      labelKey: 'myExpenses',
      items: nonempty([...(f.showMyExpenses ? (['мои_расходы'] as const) : [])]),
    },
    {
      id: 'settings',
      labelKey: 'mySettings',
      items: nonempty([...(f.showSettings ? (['настройки'] as const) : [])]),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/**
 * Gardener — workplace without meters/internet/owner PII:
 * Обзор · Мои задачи · Мои расходы · Мои настройки
 * Inventory leaf only when a real field issue/return flag is on (session stocktake ≠ checkout).
 */
export function buildGardenerNavGroups(f: AdminNavFlags): AdminNavGroup[] {
  const groups: AdminNavGroup[] = [
    { id: 'overview', labelKey: 'overview', items: ['обзор'] },
    {
      id: 'mytasks',
      labelKey: 'myTasks',
      items: nonempty([...(f.showMyTasks ? (['мои_задачи'] as const) : [])]),
    },
    {
      id: 'availableRequests',
      labelKey: 'availableRequests',
      items: nonempty([
        ...(f.showAvailableRequests ? (['доступные_заявки'] as const) : []),
      ]),
    },
    {
      id: 'myexpenses',
      labelKey: 'myExpenses',
      items: nonempty([...(f.showMyExpenses ? (['мои_расходы'] as const) : [])]),
    },
    {
      id: 'inventory',
      labelKey: 'myInventory',
      items: nonempty([
        ...(f.showInventoryStaff ? (['моя_инвентаризация'] as const) : []),
      ]),
    },
    {
      id: 'settings',
      labelKey: 'mySettings',
      items: nonempty([...(f.showSettings ? (['настройки'] as const) : [])]),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/**
 * Cleaner — workplace:
 * Обзор · Мои задачи · Клининг · Мои расходы · Мои настройки
 * Inventory only when a real materials issue/return flag is on (not empty warehouse).
 */
export function buildCleanerNavGroups(f: AdminNavFlags): AdminNavGroup[] {
  const groups: AdminNavGroup[] = [
    { id: 'overview', labelKey: 'overview', items: ['обзор'] },
    {
      id: 'mytasks',
      labelKey: 'myTasks',
      items: nonempty([...(f.showMyTasks ? (['мои_задачи'] as const) : [])]),
    },
    {
      id: 'availableRequests',
      labelKey: 'availableRequests',
      items: nonempty([
        ...(f.showAvailableRequests ? (['доступные_заявки'] as const) : []),
      ]),
    },
    {
      id: 'cleaning',
      labelKey: 'navCleaning',
      items: nonempty([...(f.showCleaning ? (['уборка'] as const) : [])]),
    },
    {
      id: 'myexpenses',
      labelKey: 'myExpenses',
      items: nonempty([...(f.showMyExpenses ? (['мои_расходы'] as const) : [])]),
    },
    {
      id: 'inventory',
      labelKey: 'myInventory',
      items: nonempty([
        ...(f.showInventoryStaff ? (['моя_инвентаризация'] as const) : []),
      ]),
    },
    {
      id: 'settings',
      labelKey: 'mySettings',
      items: nonempty([...(f.showSettings ? (['настройки'] as const) : [])]),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/**
 * Accountant — finance workplace (no dual-entry tech metering, no staff/system):
 * Обзор · Объекты · Финансы · Мои настройки
 *
 * All finance registers and economy leaves live under «Финансы» so the accountant
 * always has that menu when any finance tool is enabled.
 */
export function buildAccountantNavGroups(f: AdminNavFlags): AdminNavGroup[] {
  const financeItems = nonempty([
    ...(f.showSupportFee ? (['такса'] as const) : []),
    ...(f.showOwnerDeposit ? (['депозит'] as const) : []),
    ...(f.showCapital ? (['капремонт'] as const) : []),
    ...(f.showWaterFinance ? (['вода'] as const) : []),
    ...(f.showElectricityFinance ? (['электроэнергия'] as const) : []),
    ...(f.showInternetFinance ? (['интернет'] as const) : []),
    ...(f.showExpenses ? (['расходы'] as const) : []),
    ...(f.showBudget ? (['бюджет'] as const) : []),
    ...(f.showTariffs ? (['тарифы'] as const) : []),
    ...(f.showReporting ? (['отчётность'] as const) : []),
  ]);
  const groups: AdminNavGroup[] = [
    { id: 'overview', labelKey: 'overview', items: ['обзор'] },
    {
      id: 'objects',
      labelKey: 'menuObjects',
      items: nonempty([...(f.showApartments ? (['квартиры'] as const) : [])]),
    },
    {
      id: 'finance',
      labelKey: 'menuFinance',
      items: financeItems,
    },
    {
      id: 'settings',
      labelKey: 'mySettings',
      items: nonempty([...(f.showSettings ? (['настройки'] as const) : [])]),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

export function buildRoleNavGroups(
  f: AdminNavFlags & {
    isEngineer?: boolean;
    isGardener?: boolean;
    isCleaner?: boolean;
    isAccountant?: boolean;
    /** Primary staff.role is бухгалтер — finance cabinet wins over engineer/cleaner dual. */
    isAccountantPrimary?: boolean;
    /** Primary staff.role is садовник — gardener workplace wins over engineer secondary. */
    isGardenerPrimary?: boolean;
    /** Primary staff.role is инженер. */
    isEngineerPrimary?: boolean;
    /** Primary staff.role is уборщик. */
    isCleanerPrimary?: boolean;
  },
): AdminNavGroup[] {
  if (f.isComplexAdmin) return buildAdminNavGroups(f);
  // Primary role decides the workplace; secondary only fills capability flags elsewhere.
  if (f.isAccountantPrimary) return buildAccountantNavGroups(f);
  if (f.isGardenerPrimary) return buildGardenerNavGroups(f);
  if (f.isEngineerPrimary) return buildEngineerNavGroups(f);
  if (f.isCleanerPrimary) return buildCleanerNavGroups(f);
  // Secondary-only UK roles (e.g. primary охрана + secondary садовник via dual entry).
  if (f.isAccountant && !f.isEngineer && !f.isGardener && !f.isCleaner) {
    return buildAccountantNavGroups(f);
  }
  if (f.isGardener) return buildGardenerNavGroups(f);
  if (f.isEngineer) return buildEngineerNavGroups(f);
  if (f.isCleaner) return buildCleanerNavGroups(f);
  if (f.isAccountant) return buildAccountantNavGroups(f);
  return buildStaffNavGroups(f);
}

/** Same leaf under Финансы and Коммунальные/учёт (or Economy for такса / staff Maintenance). */
export const DUAL_ENTRY_ADMIN_SECTIONS = [
  'вода',
  'электроэнергия',
  'интернет',
  'такса',
  'капремонт',
] as const;
export type DualEntryAdminSection = (typeof DUAL_ENTRY_ADMIN_SECTIONS)[number];

export function isDualEntryAdminSection(
  section: string | null | undefined,
): section is DualEntryAdminSection {
  return (
    section === 'вода' ||
    section === 'электроэнергия' ||
    section === 'интернет' ||
    section === 'такса' ||
    section === 'капремонт'
  );
}

/** Finance workplace for dual-entry modules is always `tab=finance`. */
export function isAdminFinanceWorkplaceTab(tab: string | null | undefined): boolean {
  return tab === 'finance';
}

/**
 * Which top-level group owns the dual-entry leaf for the current URL tab.
 * Finance wins only for `tab=finance`; otherwise utilities / economy / maintenance.
 */
export function resolveDualEntryNavGroupId(args: {
  section: string;
  tab: string | null | undefined;
  groups: ReadonlyArray<{ id: string; items: readonly string[] }>;
}): string | null {
  if (!isDualEntryAdminSection(args.section)) return null;
  const preferred = isAdminFinanceWorkplaceTab(args.tab)
    ? (['finance'] as const)
    : args.section === 'такса' || args.section === 'капремонт'
      ? (['economy'] as const)
      : (['utilities', 'maintenance'] as const);
  for (const id of preferred) {
    const group = args.groups.find((g) => g.id === id && g.items.includes(args.section));
    if (group) return group.id;
  }
  return null;
}

/** Active leaf = section match, and for dual-entry also the group that matches the tab. */
export function isAdminNavLeafActive(args: {
  section: string;
  groupId: string;
  activeSection: string;
  tab: string | null | undefined;
}): boolean {
  if (args.activeSection !== args.section) return false;
  if (!isDualEntryAdminSection(args.section)) return true;
  const onFinance = isAdminFinanceWorkplaceTab(args.tab);
  if (args.groupId === 'finance') return onFinance;
  if (args.groupId === 'utilities' || args.groupId === 'maintenance' || args.groupId === 'economy') {
    return !onFinance;
  }
  return !onFinance;
}

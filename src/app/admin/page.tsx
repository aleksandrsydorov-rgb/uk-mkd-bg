'use client';

import { useEffect, useState, useMemo, useRef, useCallback, Suspense, type ReactNode } from 'react';
import { createClient as createBrowserClient } from '@/lib/supabase/client';
import {
  redirectAfterVerifiedLogout,
  signOutFully,
  subscribeAuthLogoutBroadcast,
} from '@/lib/authSession';
import type { Database } from '@/lib/database.types';
import Link from 'next/link';
import {
  isMissingRelation,
  isPollAcceptingVotes,
  type Poll,
  type PollOption,
  type PollVote,
  type PollVoteHistory,
} from '@/lib/polls';
import { listingStatus, type OwnerTransfer } from '@/lib/ownership';
import { AdminOwnershipTransfers } from '@/components/admin/AdminOwnershipTransfers';
import { AdminLegalDocuments } from '@/components/admin/AdminLegalDocuments';
import { normalizePriority, priorityClass } from '@/lib/requests';
import {
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  ClipboardList,
  Clock,
  Coins,
  FileSpreadsheet,
  FileText,
  Loader2,
  Megaphone,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Receipt,
  Search,
  Shield,
  Trash2,
  Archive,
  Wallet,
} from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { ComplexBrandingProvider, useComplexBranding } from '@/components/ComplexBrandingProvider';
import { AppFilePicker, formatAcceptHint } from '@/components/ui/AppFilePicker';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import {
  canAccessGuardWorkplace,
  canAccessUkWorkplace,
  resolveAccess,
} from '@/lib/access';
import { escapeIlike, normalizeEmail } from '@/lib/email';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { useI18n } from '@/i18n/I18nProvider';
import {
  buildRoleNavGroups,
  isAdminNavLeafActive,
  resolveDualEntryNavGroupId,
} from '@/lib/adminNav';
import {
  adminNavBadgeCount,
  adminNavGroupBadgeCount,
  adminNavGroupBadgeIsChatTone,
} from '@/lib/adminAttentionNav';
import {
  navGroupIcon,
  navGroupIconChipClass,
  navSectionIcon,
  navSectionIconChipClass,
} from '@/components/nav/NavIcons';
import { labelCategory, labelExpenseStatus, labelListing, labelOccupancy, labelOccupantKind, labelOwnerType, labelPriority, labelRequestStatus, labelStaffCabinet, labelStaffRole, labelTransfer } from '@/i18n/labels';
import { StatusBadge } from '@/components/account/ownerUi';
import {
  AdminPageHeader,
  AdminCard,
  AdminToggle,
  AdminMetricCard,
  AdminTableShell,
  AdminFilterBar,
  AdminEmptyState,
  AdminLoadingScreen,
  AdminPrimaryButton,
  AdminSecondaryButton,
  AdminInlineAlert,
  AdminInfoRow,
  AdminTabBar,
  parseAdminUtilityTab,
  type AdminUtilityTab,
  adminFieldClass,
  adminFormPanelClass,
  adminTableHeadRowClass,
  adminTableRowClass,
  adminTableCellClass,
  adminModalOverlayClass,
  adminModalPanelClass,
  adminModalHeaderClass,
  adminBtnPrimaryClass,
  adminBtnSecondaryClass,
  adminBtnTertiaryClass,
  adminBtnDangerClass,
  adminCardClass,
  adminInfoGridClass,
} from '@/components/admin/AdminUi';
import { ApartmentCombobox } from '@/components/admin/ApartmentCombobox';
import { PropertyIdentityLink } from '@/components/admin/PropertyIdentityLink';
import { formatOwnerDate, formatOwnerDateTime } from '@/lib/ownerFormat';
import { formatIdealPartsPercent } from '@/lib/propertyBook';
import { ownerVisibleError } from '@/lib/ownerError';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  formatPropertyIdentity,
  formatPropertyIdentityFromList,
  rankPropertySearch,
} from '@/lib/propertyIdentity';
import {
  apartmentBookOwnerDisplayName,
  apartmentBookOwnerShareLabel,
  apartmentBookOwnersAreOfficial,
  apartmentBookOwnersSearchBlob,
  formatApartmentOwnersForRegistryExport,
  formatApartmentOwnersInline,
  formatApartmentOwnersMultiline,
  groupApartmentBookOwnersByProperty,
  parseApartmentBookOwnerRows,
  type ApartmentBookOwnerRow,
} from '@/lib/apartmentBookOwners';
import {
  moneyCellsFromUtilityBalance,
  parseUtilityBalanceRpcRow,
  supportFeeMoneyCells,
  type ApartmentFinanceMoneyCell,
  type ApartmentFinanceSectionKey,
} from '@/lib/apartmentFinanceSummary';
import { AdminApartmentFinanceHistoryShell } from '@/components/admin/AdminApartmentFinanceHistoryShell';
import {
  APARTMENT_CARD_PROPERTY_PARAM,
  APARTMENT_CARD_SECTION,
  clearApartmentCardParams,
  isApartmentCardOverlayOpen,
  parseApartmentCardPropertyId,
  parseApartmentCardTab,
  type ApartmentCardTab,
} from '@/lib/apartmentCardNav';
import {
  AdminUtilityRegisterFiltersBar,
  utilityRegisterFilterLabelClass,
  utilityRegisterFilterSearchClass,
  utilityRegisterFilterSelectClass,
  utilityRegisterFilterSelectWideClass,
} from '@/components/admin/AdminUtilityRegisterFiltersBar';
import { AdminInternetApartmentPanel } from '@/components/admin/AdminInternetApartmentPanel';
import { AdminWaterApartmentPanel } from '@/components/admin/AdminWaterApartmentPanel';
import { AdminElectricityApartmentPanel } from '@/components/admin/AdminElectricityApartmentPanel';
import {
  compareApartmentNumbers,
  compareSupportFeeSectionCodes,
  formatSupportFeeSectionBlock,
  listSupportFeeSectionsFromProperties,
} from '@/lib/supportFeeRegister';
import { listBlocksFromProperties } from '@/lib/waterMetersRegister';
import {
  STAFF_ROLE_OPTIONS,
  canApproveUkExpenses,
  canRecordSupportPayments,
  isUkAccountantRole,
  isUkAdminRole,
  isCleanerRole as isCleanerRoleFn,
  isGardenerRole as isGardenerRoleFn,
  isEngineerRole as isEngineerRoleFn,
  type SupportFeeEntry,
} from '@/lib/finance';
import {
  displaySupportOutstanding,
  indexCanonicalSupportOutstanding,
  sumDisplaySupportOutstanding,
  supportOverpayment,
  type SupportAssessmentBalanceRow,
} from '@/lib/supportFeeBalance';
import {
  EXPENSE_PENDING,
  EXPENSE_PUBLISHED,
  EXPENSE_RECEIPT_ACCEPT,
  EXPENSE_RECEIPT_CAMERA_ACCEPT,
  MAX_EXPENSE_PHOTOS,
  expensePhotoUrls,
  isExpensePublished,
  isExpenseResubmitted,
  isExpenseReturned,
  isOpeningExpense,
  expenseReceiptServerErrorKey,
  operationalExpenseRequiresSupportingFile,
  validateOperationalExpenseSupportingFiles,
} from '@/lib/expenses';
import {
  adminAssignableBudgetCategories,
  expenseNeedsAdminArticleAssignment,
  findOperationalExpenseDuplicate,
  isClientExpenseCategory,
  isComplexBudgetUkExpense,
  isComplexUnassignedCategory,
} from '@/lib/budget';
import { ExpensePhotoStrip } from '@/components/ExpensePhotoStrip';
import { AdminReports } from '@/components/AdminReports';
import { ChatMedia } from '@/components/ChatMedia';
import { SignedStorageLink } from '@/components/SignedStorageMedia';
import {
  CHAT_FILES_BUCKET,
  EXPENSE_RECEIPTS_BUCKET,
  chatFilePath,
  expensePendingReceiptPath,
  expenseReceiptPath,
  uploadPrivateFile,
  messageForUploadError,
} from '@/lib/privateMedia';
import { AdminWater } from '@/components/admin/AdminWater';
import { AdminCapital } from '@/components/admin/AdminCapital';
import { CAPITAL_ADMIN_TABS } from '@/lib/capitalRepairUi';
import { AdminInternet } from '@/components/admin/AdminInternet';
import { AdminServiceLock } from '@/components/admin/AdminServiceLock';
import { AdminAnnouncements } from '@/components/admin/AdminAnnouncements';
import { AdminPolls } from '@/components/admin/AdminPolls';
import { AdminSecurity } from '@/components/admin/AdminSecurity';
import { AdminCleaning } from '@/components/admin/AdminCleaning';
import { AdminInventory } from '@/components/admin/AdminInventory';
import { StaffInventory } from '@/components/admin/StaffInventory';
import { AdminBudget } from '@/components/admin/AdminBudget';
import { AdminPropertyBook } from '@/components/admin/AdminPropertyBook';
import { AdminDocumentsDecisions } from '@/components/admin/AdminDocumentsDecisions';
import { AdminElectricity } from '@/components/admin/AdminElectricity';
import { AdminElectricityMetersRegister } from '@/components/admin/AdminElectricityMetersRegister';
import { ElectricityMeterBillingSubjectPanel } from '@/components/admin/ElectricityMeterBillingSubjectPanel';
import type { ElectricityMeterRegisterRow } from '@/lib/electricityMetersRegister';
import { AdminElectricityReadingsRegister } from '@/components/admin/AdminElectricityReadingsRegister';
import { AdminElectricityReadingSubmitForm } from '@/components/admin/AdminElectricityReadingSubmitForm';
import { AdminElectricityHistoryWorkplace } from '@/components/admin/AdminElectricityHistoryWorkplace';
import type { ElectricityReadingRegisterRow } from '@/lib/electricityReadingsRegister';
import {
  electricitySubmitMeterAmbiguous,
} from '@/lib/electricityReadingsRegister';
import { AdminModal } from '@/components/admin/AdminModal';
import { AdminMeterCorrectionPanel } from '@/components/admin/AdminMeterCorrectionPanel';
import { MeterReadingHistory } from '@/components/meters/MeterReadingHistory';
import { buildElectricityHistoryEntries } from '@/lib/meterReadingHistory';
import { AdminSupportFeeWorkplace } from '@/components/admin/AdminSupportFeeWorkplace';
import { AdminOwnerDeposit } from '@/components/admin/AdminOwnerDeposit';
import {
  AdminSettingsHub,
  parsePersonalSettingsTab,
  parseSettingsTab,
  type SettingsTabId,
} from '@/components/admin/AdminSettingsHub';
import {
  AdminNotificationsWorkplace,
  parseNotificationsTab,
} from '@/components/admin/AdminNotificationsWorkplace';
import { AdminInitialSetup } from '@/components/admin/AdminInitialSetup';
import { AdminFirstRunWizard } from '@/components/admin/AdminFirstRunWizard';
import {
  FIRST_RUN_SECTION,
  fetchFirstRunState,
  isFirstRunGateRequired,
  type FirstRunState,
} from '@/lib/firstRun';
// firstRunLoadError blocks admin until RPC succeeds (no fail-open).
import { sofiaCalendarYear } from '@/lib/supportFeeAnnual';
import { AdminWorkOrders } from '@/components/admin/AdminWorkOrders';
import { AdminMyTasks } from '@/components/admin/AdminMyTasks';
import { AdminEngineerExpenses } from '@/components/admin/AdminEngineerExpenses';
import { AdminEngineerReadings } from '@/components/admin/AdminEngineerReadings';
import { AdminEngineerInternet } from '@/components/admin/AdminEngineerInternet';
import { AdminEngineerElectricityField } from '@/components/admin/AdminEngineerElectricityField';
import { AdminFieldOverview } from '@/components/admin/AdminFieldOverview';
import { AdminTariffs } from '@/components/admin/AdminTariffs';
import {
  canSeeMyWorkOrders,
  canSeeWorkOrdersAdmin,
  REQUEST_WORK_CATEGORIES,
  defaultStaffWorkProfileForRole,
  type MyWorkClaimProfile,
  type MyWorkOrderRow,
} from '@/lib/workOrders';
import { canViewTariffCore } from '@/lib/tariffs';
import {
  canSeeCapitalAdmin,
  canSeeWaterAdmin,
  canSeeElectricityFinance,
  canManageWaterFinance,
  mapAdminRpcError,
  todayIsoDate,
  parseWaterMode,
  DEFAULT_WATER_MODE,
  formatKwh,
  formatM3,
  formatEur,
  formatAreaSqm,
  type UtilityBalance,
  type WaterMode,
} from '@/lib/utilities';
import {
  isFirstRunStageComplete,
  isModuleWorkplaceAvailable,
} from '@/lib/moduleSetupCatalog';
import { getModuleAdapter } from '@/lib/moduleCore/registry';
import { bootstrapModuleSetupAdapters } from '@/lib/moduleCore/bootstrap';
import { canSeeInternetAdmin } from '@/lib/internet';
import { canSeeServiceLockAdmin } from '@/lib/serviceLock';
import {
  canSeeSecurityAdmin,
  isGuardRole,
  isOpenSecurityRequestStatus,
} from '@/lib/security';
import { canAccessCleaningOrders } from '@/lib/cleaning';
import {
  emptyInventoryStaffCapabilities,
  emptyStaffInventoryPermissionsForm,
  inventoryRpc,
  inventorySelect,
  parseInventoryStaffCapabilities,
  shouldShowInventoryAdmin,
  shouldShowInventoryStaff,
  staffInventoryCapabilitiesPayload,
  staffInventoryFormFromCapabilities,
  withInventoryAccess,
  type InventoryStaffCapabilityFlags,
  type StaffInventoryPermissionsForm,
} from '@/lib/inventory';
import { canSeeBudgetAdmin, categoryLabel, type BudgetCategory } from '@/lib/budget';
import { canSeePlatformSupportAdmin } from '@/lib/platformControl';
import { AdminPlatformSupport } from '@/components/admin/AdminPlatformSupport';
import { canSeeUserActivationAdmin } from '@/lib/userActivation';
import { AdminUserActivation } from '@/components/admin/AdminUserActivation';
import {
  OVERVIEW_CARD_KEYS,
  defaultOverviewCardPrefs,
  isOverviewCardEnabled,
  loadOverviewCardPrefs,
  persistOverviewCardPrefs,
  type OverviewCardKey,
  type OverviewCardPrefs,
} from '@/lib/adminOverviewPrefs';
import {
  buildingModulesFromV2Rows,
  emptyBuildingModulesState,
  groupModulesByCategory,
  isBuildingModuleEnabled,
  isImplementedModuleKey,
  isModuleToggleable,
  isPlatformCoreModuleKey,
  moduleCategoryMessageKey,
  moduleLabelMessageKey,
  type BuildingModulesState,
  type BuildingModuleV2Row,
} from '@/lib/modules';
import {
  canSubmitElectricityStaff,
  canManageElectricityMeter,
  canCorrectElectricityReading,
  activeElectricityMeter,
  electricityActiveMeterReadings,
  electricityPairIsActive,
  estimateElectricityCorrectionDeltaEur,
  latestCorrectableElectricityPair,
  pairElectricityReadings,
  displayElectricityMeterNumber,
  parseElectricityMode,
  DEFAULT_ELECTRICITY_MODE,
  mapSubmitElectricityError,
  type ElectricityMode,
  type ElectricityMeter,
  type ElectricityPair,
  type ElectricityChargeCorrectionRef,
} from '@/lib/electricity';
import { CHAT_FILE_ACCEPT, chatPreviewText, MAX_CHAT_FILE_BYTES } from '@/lib/chatMedia';
import {
  activeRegistryExportProperties,
  buildRegistryPdfPageHtml,
  dogChips,
  downloadCsv,
  householdNames,
  householdPeople,
  normalizeOccupantKind,
  sortRegistryExportProperties,
  type ApartmentPet,
} from '@/lib/registry';
import { buildFittedRegistryPdfHtmlPages, downloadHtmlAsPdf } from '@/lib/pdfDownload';
import { formatOccupancyPeriod } from '@/lib/residenceStatus';

type Property = Database['public']['Tables']['properties']['Row'];
type Request = Database['public']['Tables']['requests']['Row'];
type Announcement = Database['public']['Tables']['announcements']['Row'];
type UkExpense = Database['public']['Tables']['uk_expenses']['Row'];

interface StaffMember {
  id: number;
  name: string;
  role: string;
  secondary_roles?: string[] | null;
  phone: string | null;
  salary_eur: number | null;
  active: boolean;
  email?: string | null;
}

interface MeterReading {
  id: number;
  property_id: number;
  meter_type: 'electricity_day' | 'electricity_night' | 'cold_water';
  value: number;
  reading_date: string;
  submitted_by: string | null;
  submitted_source?: string | null;
  electricity_meter_id?: string | null;
}

interface ChatMessage {
  id: number;
  created_at: string;
  property_id: number;
  sender: 'owner' | 'guest' | 'uk';
  guest_access_id?: string | null;
  sender_email?: string | null;
  message: string;
  read_by_uk: boolean;
  read_by_owner: boolean;
  photo_url?: string | null;
  file_name?: string | null;
}

const UK_CHAT_SEEN_KEY = 'uk_chat_seen_v1';

function messageTime(iso: string) {
  const n = new Date(iso).getTime();
  return Number.isFinite(n) ? n : 0;
}

function loadUkChatSeenMap(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(UK_CHAT_SEEN_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function persistUkChatSeenMap(map: Record<string, string>) {
  try {
    localStorage.setItem(UK_CHAT_SEEN_KEY, JSON.stringify(map));
  } catch {
    /* ignore quota / private mode */
  }
}

/** Owner message is new until UK opened/replied at or after it, or sent a later reply in the thread. */
function isNewOwnerMessage(m: ChatMessage, thread: ChatMessage[], seenAt?: string) {
  if (m.sender === 'uk') return false;
  const t = messageTime(m.created_at);
  if (seenAt && t <= messageTime(seenAt)) return false;
  if (thread.some((x) => x.sender === 'uk' && messageTime(x.created_at) >= t)) return false;
  return true;
}

interface ApartmentGuest {
  id: number;
  property_id: number;
  first_name: string;
  last_name: string;
  birth_year: number | null;
  is_child: boolean;
  check_in: string | null;
  check_out: string | null;
  is_permanent?: boolean | null;
}

type AdminSection =
  | 'обзор'
  | 'квартиры'
  | 'книга'
  | 'смены'
  | 'заявки'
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
  | 'опросы'
  | 'документы'
  | 'правни'
  | 'объявления'
  | 'отчётность'
  | 'тарифы'
  | 'чат'
  | 'рабочие_задачи'
  | 'мои_задачи'
  | 'доступные_заявки'
  | 'платформа'
  | 'активация'
  | 'начальная_настройка';

const ADMIN_SECTIONS: readonly AdminSection[] = [
  'обзор',
  'квартиры',
  'книга',
  'смены',
  'заявки',
  'счётчики',
  'вода',
  'показания',
  'персонал',
  'настройки',
  'уведомления',
  'такса',
  'депозит',
  'электроэнергия',
  'капремонт',
  'интернет',
  'блокировка',
  'охрана',
  'уборка',
  'инвентарь',
  'моя_инвентаризация',
  'бюджет',
  'собрания',
  'решения',
  'расходы',
  'мои_расходы',
  'опросы',
  'документы',
  'правни',
  'объявления',
  'отчётность',
  'тарифы',
  'чат',
  'рабочие_задачи',
  'мои_задачи',
  'доступные_заявки',
  'платформа',
  'активация',
  'начальная_настройка',
] as const;

const DEFAULT_ADMIN_SECTION: AdminSection = 'обзор';

function isAdminSection(value: string | null | undefined): value is AdminSection {
  return Boolean(value && (ADMIN_SECTIONS as readonly string[]).includes(value));
}

type AdminMenuItem = { key: AdminSection; label: string; icon: ReactNode };
type AdminMenuGroup = { id: string; label: string; items: AdminSection[] };

function NavChevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden>
      <path
        d={open ? 'M4 6.25 8 10.25 12 6.25' : 'M6.25 4 10.25 8 6.25 12'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function NavGroupIcon({ id }: { id: string }) {
  return (
    <span
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${navGroupIconChipClass(id)}`}
    >
      {navGroupIcon(id)}
    </span>
  );
}

function formatUkDate(dateStr: string) {
  return formatOwnerDate(dateStr);
}

function expenseYearOf(dateStr: string) {
  const y = Number(dateStr.slice(0, 4));
  return Number.isFinite(y) && y > 0 ? y : 0;
}

function AdminPortal() {
  bootstrapModuleSetupAdapters();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { t, locale, dateLocale } = useI18n();
  const complexBranding = useComplexBranding();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const money = (n: number | null | undefined) => formatEur(Number(n) || 0, locale);
  const [supabase] = useState(() => createBrowserClient());
  const MENU_ITEMS: AdminMenuItem[] = useMemo(
    () =>
      (
        [
          ['обзор', 'admin.overview'],
          ['квартиры', 'admin.apartments'],
          ['книга', 'admin.book'],
          ['смены', 'admin.transfers'],
          ['заявки', 'admin.requests'],
          ['рабочие_задачи', 'admin.workOrders'],
          ['мои_задачи', 'admin.myTasks'],
          ['доступные_заявки', 'admin.availableRequests'],
          ['счётчики', 'admin.meters'],
          ['вода', 'admin.water'],
          ['показания', 'admin.readingsNav'],
          ['персонал', 'admin.staff'],
          ['настройки', 'admin.settings'],
          ['уведомления', 'admin.notifications'],
          ['такса', 'admin.fee'],
          ['депозит', 'admin.deposit'],
          ['электроэнергия', 'admin.electricityFinance'],
          ['капремонт', 'admin.capital'],
          ['интернет', 'admin.internet'],
          ['блокировка', 'admin.serviceLock'],
          ['охрана', 'admin.security'],
          ['уборка', 'admin.cleaning'],
          ['инвентарь', 'admin.inventory'],
          ['моя_инвентаризация', 'admin.invStaff'],
          ['бюджет', 'admin.budget'],
          ['собрания', 'admin.moduleGeneralMeeting'],
          ['решения', 'admin.navDecisions'],
          ['расходы', 'admin.expenses'],
          ['мои_расходы', 'admin.myExpenses'],
          ['отчётность', 'admin.reports'],
          ['тарифы', 'admin.tariffsCore'],
          ['опросы', 'admin.polls'],
          ['документы', 'admin.navDocuments'],
          ['правни', 'legal.admin.nav'],
          ['объявления', 'admin.announcements'],
          ['чат', 'admin.chat'],
          ['платформа', 'admin.platformTitle'],
          ['активация', 'admin.uaTitle'],
          ['начальная_настройка', 'admin.is1Title'],
        ] as const
      ).map(([key, labelKey]) => ({
        key,
        label: t(labelKey),
        icon: navSectionIcon(key),
      })),
    [t],
  );
  const [sessionEmail, setSessionEmail] = useState('');
  const [staffRole, setStaffRole] = useState('');
  const [staffSecondaryRoles, setStaffSecondaryRoles] = useState<string[]>([]);
  const [hasGuardWorkplace, setHasGuardWorkplace] = useState(false);
  const staffRolesAll = useMemo(() => {
    const out = [staffRole, ...staffSecondaryRoles]
      .map((r) => String(r ?? '').trim())
      .filter(Boolean);
    return Array.from(new Set(out));
  }, [staffRole, staffSecondaryRoles]);
  const isEngineerRole = staffRolesAll.some((r) => isEngineerRoleFn(r));
  const isGardenerRole = staffRolesAll.some((r) => isGardenerRoleFn(r));
  const isCleanerRole = staffRolesAll.some((r) => isCleanerRoleFn(r));
  const isAccountantRole = staffRolesAll.some((r) => isUkAccountantRole(r));
  const isFieldExpenseRole = isEngineerRole || isGardenerRole || isCleanerRole;
  /** Field issue/return for materials is not implemented — hide empty inventory workplaces. */
  const showFieldInventoryWorkplace = false;
  const menuByKey = useMemo(() => {
    const items = MENU_ITEMS.map((item) => {
      if (!isEngineerRole) return item;
      if (item.key === 'квартиры') return { ...item, label: t('admin.menuObjects') };
      if (item.key === 'настройки') return { ...item, label: t('admin.mySettings') };
      return item;
    });
    return new Map(items.map((item) => [item.key, item]));
  }, [MENU_ITEMS, isEngineerRole, t]);
  const [staffActive, setStaffActive] = useState(false);
  const [staffId, setStaffId] = useState<number | null>(null);
  const [inventoryStaffCaps, setInventoryStaffCaps] = useState<InventoryStaffCapabilityFlags>(
    () => emptyInventoryStaffCapabilities(),
  );
  const [inventoryAssigned, setInventoryAssigned] = useState(false);
  const [workClaimProfile, setWorkClaimProfile] = useState<MyWorkClaimProfile | null>(null);
  const [buildingModules, setBuildingModules] = useState<BuildingModulesState>(() => emptyBuildingModulesState());
  const [moduleCatalog, setModuleCatalog] = useState<BuildingModuleV2Row[]>([]);
  const [moduleLifecycleByKey, setModuleLifecycleByKey] = useState<Record<string, {
    state: string;
    building_enabled: boolean;
    has_setup_draft: boolean;
  }>>({});
  const [moduleSavingKey, setModuleSavingKey] = useState<string | null>(null);
  /** R1-RC8 mandatory first-run gate (server: admin_get_first_run_state.gate_required). */
  const [firstRunState, setFirstRunState] = useState<FirstRunState | null>(null);
  const [firstRunChecked, setFirstRunChecked] = useState(false);
  const [firstRunLoadError, setFirstRunLoadError] = useState<string | null>(null);
  const [firstRunRetryNonce, setFirstRunRetryNonce] = useState(0);
  const completedFirstRunStages = useMemo(() => {
    const done = new Set<string>();
    for (const row of firstRunState?.stages ?? []) {
      if (row.status === 'complete' && row.stage_key) done.add(String(row.stage_key));
    }
    return done;
  }, [firstRunState]);
  const firstRunCompleted = useMemo(() => {
    if (!firstRunState) return false;
    return (
      firstRunState.first_run_status === 'complete' ||
      (typeof firstRunState.completed_at === 'string' && firstRunState.completed_at.length > 0)
    );
  }, [firstRunState]);
  const workplaceMetaLoaded = Object.keys(moduleLifecycleByKey).length > 0 || firstRunChecked;
  const isWorkplaceModuleReady = useCallback(
    (moduleKey: 'water' | 'electricity') => {
      const buildingEnabled = isBuildingModuleEnabled(buildingModules, moduleKey);
      // Until lifecycle/first-run metadata arrives, keep deep-links from being stripped.
      if (!workplaceMetaLoaded) return buildingEnabled;
      const life = moduleLifecycleByKey[moduleKey];
      const adapter = getModuleAdapter(moduleKey);
      const requiresInitialSetup = adapter?.registration.requiresInitialSetup ?? true;
      // Single SoT for "module on": building_modules.enabled (not a stale lifecycle flag).
      return isModuleWorkplaceAvailable({
        state: life?.state ?? 'DISABLED',
        buildingEnabled,
        requiresInitialSetup,
        firstRunCompleted,
        firstRunStageComplete: isFirstRunStageComplete(moduleKey, completedFirstRunStages),
        hasSetupDraft: life?.has_setup_draft === true,
      });
    },
    [
      buildingModules,
      completedFirstRunStages,
      firstRunCompleted,
      moduleLifecycleByKey,
      workplaceMetaLoaded,
    ],
  );
  const waterWorkplaceReady = isWorkplaceModuleReady('water');
  const electricityWorkplaceReady = isWorkplaceModuleReady('electricity');
  // Accountant: finance registers only — no technical meter workplace.
  const showWater =
    !isAccountantRole &&
    staffRolesAll.some((r) => canSeeWaterAdmin(r)) &&
    waterWorkplaceReady;
  const showWaterFinance =
    staffRolesAll.some((r) => canManageWaterFinance(r)) && waterWorkplaceReady;
  const showCapital =
    staffRolesAll.some((r) => canSeeCapitalAdmin(r)) &&
    isBuildingModuleEnabled(buildingModules, 'capital_repair');
  const internetModuleEnabled = isBuildingModuleEnabled(buildingModules, 'internet');
  const showInternet =
    !isAccountantRole &&
    staffRolesAll.some((r) => canSeeInternetAdmin(r)) &&
    internetModuleEnabled;
  const showInternetFinance =
    staffRolesAll.some((r) => canSeeInternetAdmin(r)) && internetModuleEnabled;
  const showEngineerInternet = isEngineerRole && staffActive && internetModuleEnabled;
  const showServiceLock =
    canSeeServiceLockAdmin(staffRole) && isBuildingModuleEnabled(buildingModules, 'service_lock');
  const showSecurity =
    staffRolesAll.some((r) => canSeeSecurityAdmin(r)) &&
    isBuildingModuleEnabled(buildingModules, 'security');
  const cleaningModuleEnabled = isBuildingModuleEnabled(buildingModules, 'cleaning');
  const showCleaning =
    cleaningModuleEnabled && staffRolesAll.some((r) => canAccessCleaningOrders(r));
  const showInventory = shouldShowInventoryAdmin(staffRole, buildingModules);
  const showInventoryStaffRaw = shouldShowInventoryStaff(buildingModules, {
    staffActive,
    caps: inventoryStaffCaps,
    hasAssignedSessions: inventoryAssigned,
  });
  // Cleaner/gardener: no fictitious warehouse — field materials checkout/return is missing.
  const showInventoryStaff =
    showFieldInventoryWorkplace &&
    showInventoryStaffRaw &&
    !isCleanerRole &&
    !isGardenerRole;
  const showBudget =
    staffRolesAll.some((r) => canSeeBudgetAdmin(r)) &&
    isBuildingModuleEnabled(buildingModules, 'budget');
  // Platform-core: always available to complex admin (not an optional module toggle).
  const showPlatformSupport = canSeePlatformSupportAdmin(staffRole);
  const showUserActivation = canSeeUserActivationAdmin(staffRole);
  const showElectricity =
    !isAccountantRole &&
    electricityWorkplaceReady &&
    staffRolesAll.some((r) => canSeeWaterAdmin(r) || canSeeElectricityFinance(r));
  const showSupportFee = isBuildingModuleEnabled(buildingModules, 'support_fee');
  const showRequests = isBuildingModuleEnabled(buildingModules, 'requests');
  const showChat = isBuildingModuleEnabled(buildingModules, 'chat');
  const showPolls = isBuildingModuleEnabled(buildingModules, 'polls');
  const showAnnouncements = isBuildingModuleEnabled(buildingModules, 'announcements');
  const showGeneralMeeting = isBuildingModuleEnabled(buildingModules, 'general_meeting');
  const showBuildingDocuments = isBuildingModuleEnabled(buildingModules, 'building_documents');
  const showElectricityFinance =
    staffRolesAll.some((r) => canSeeElectricityFinance(r)) && electricityWorkplaceReady;
  const isAdminRole = staffRolesAll.some((r) => isUkAdminRole(r));
  const canEditStaff = isAdminRole;
  const canManageCriticalAccess = staffActive && isAdminRole;
  /** Non-admin staff: personal settings = notifications + security only (no Overview hub). */
  const isPersonalSettingsRole = !canManageCriticalAccess;
  const canReadPropertyDirectory = staffActive && (
    isAdminRole || isAccountantRole || isEngineerRole
  );
  const canReadSupportFinance =
    staffActive && staffRolesAll.some((r) => canRecordSupportPayments(r));
  const canChangeUtilityMode = staffActive && isAdminRole;
  const canChangeBuildingModules = staffActive && isAdminRole;
  const showWorkOrdersAdmin = staffRolesAll.some((r) => canSeeWorkOrdersAdmin(r, staffActive));
  const showMyTasks = staffRolesAll.some((r) =>
    canSeeMyWorkOrders(r, staffActive, workClaimProfile),
  );
  const showTariffCore =
    staffRolesAll.some((r) => canViewTariffCore(r, staffActive)) &&
    isBuildingModuleEnabled(buildingModules, 'tariffs');
  const showStaffSalary = isAdminRole;
  const isAccountantPrimary =
    isUkAccountantRole(staffRole) && !canManageCriticalAccess;
  const isGardenerPrimary = isGardenerRoleFn(staffRole) && !canManageCriticalAccess;
  const isEngineerPrimary = isEngineerRoleFn(staffRole) && !canManageCriticalAccess;
  const isCleanerPrimary = isCleanerRoleFn(staffRole) && !canManageCriticalAccess;
  const useFlatPersonalNav =
    !canManageCriticalAccess &&
    (isGardenerPrimary ||
      isEngineerPrimary ||
      isCleanerPrimary ||
      isAccountantPrimary ||
      ((isGardenerRole || isEngineerRole || isCleanerRole || isAccountantRole) &&
        !isAdminRole));
  const workplaceRoleKey =
    isGardenerPrimary || isEngineerPrimary || isCleanerPrimary || isAccountantPrimary
      ? staffRole
      : isGardenerRole
        ? 'садовник'
        : isEngineerRole
          ? 'инженер'
          : isCleanerRole
            ? 'уборщик'
            : isAccountantRole
              ? 'бухгалтер'
              : staffRole;
  const workplaceCabinetTitle = !canManageCriticalAccess
    ? labelStaffCabinet(workplaceRoleKey, t)
    : null;
  const workplaceFieldExpenseRole =
    workplaceRoleKey === 'инженер' ||
    workplaceRoleKey === 'садовник' ||
    workplaceRoleKey === 'уборщик'
      ? workplaceRoleKey
      : null;
  const primaryFieldExpenseRole =
    staffRole === 'инженер' || staffRole === 'садовник' || staffRole === 'уборщик'
      ? staffRole
      : workplaceFieldExpenseRole;
  const MENU_GROUPS: AdminMenuGroup[] = useMemo(() => {
    const built = buildRoleNavGroups({
      isComplexAdmin: canManageCriticalAccess,
      isEngineer: isEngineerRole,
      isGardener: isGardenerRole,
      isCleaner: isCleanerRole,
      isAccountant: isAccountantRole && !canManageCriticalAccess,
      isAccountantPrimary,
      isGardenerPrimary,
      isEngineerPrimary,
      isCleanerPrimary,
      showMyTasks,
      showAvailableRequests: showMyTasks && !canManageCriticalAccess,
      showInventoryStaff,
      // Engineer workplace uses «Показания» only — no «Объекты» directory.
      showApartments:
        canManageCriticalAccess || (canReadPropertyDirectory && !isEngineerRole),
      showBook: canManageCriticalAccess,
      showTransfers: canManageCriticalAccess,
      showServiceLock: canManageCriticalAccess && showServiceLock,
      showSecurity: canManageCriticalAccess && showSecurity,
      showCleaning,
      showInventory: canManageCriticalAccess && showInventory,
      showWater,
      showElectricity,
      showWaterFinance,
      showElectricityFinance,
      showSupportFee: canReadSupportFinance && showSupportFee,
      showOwnerDeposit: canReadSupportFinance || isAccountantRole,
      showCapital,
      showInternet,
      showInternetFinance,
      showExpenses: canManageCriticalAccess || isAccountantRole,
      showMyExpenses: isFieldExpenseRole,
      showReadings: isEngineerRole && (showWater || showElectricity),
      showEngineerInternet,
      showBudget,
      showTariffs: showTariffCore,
      showReporting: canReadSupportFinance,
      showRequests: canManageCriticalAccess && showRequests,
      showWorkOrders: showWorkOrdersAdmin,
      // Field/finance staff: no polls/meetings/announcement authoring.
      showAnnouncements: canManageCriticalAccess && showAnnouncements,
      showPolls: canManageCriticalAccess && showPolls,
      showChat: canManageCriticalAccess && showChat,
      showMeetings: canManageCriticalAccess && showGeneralMeeting,
      // House documents catalog: administration only (RPC also admin-or-owner).
      showDocuments: canManageCriticalAccess && showBuildingDocuments,
      showLegalDocuments: canManageCriticalAccess,
      showStaff: canManageCriticalAccess || canEditStaff,
      showSettings: true,
      showNotifications: canManageCriticalAccess,
      showInitialSetup: canManageCriticalAccess,
      showPlatform: showPlatformSupport,
      showUserActivation: canManageCriticalAccess && showUserActivation,
    });
    return built.map((g) => ({
      id: g.id,
      label: t(`admin.${g.labelKey}` as 'admin.overview'),
      items: g.items as AdminSection[],
    }));
  }, [
    t,
    staffRole,
    showWater,
    showElectricity,
    showWaterFinance,
    showElectricityFinance,
    showCapital,
    showInternet,
    showInternetFinance,
    showEngineerInternet,
    showServiceLock,
    showSecurity,
    showCleaning,
    showInventory,
    showInventoryStaff,
    showBudget,
    showSupportFee,
    showRequests,
    showWorkOrdersAdmin,
    showMyTasks,
    showAnnouncements,
    showPolls,
    showChat,
    showGeneralMeeting,
    showBuildingDocuments,
    showPlatformSupport,
    showUserActivation,
    canManageCriticalAccess,
    canEditStaff,
    canReadPropertyDirectory,
    canReadSupportFinance,
    showTariffCore,
    isEngineerRole,
    isGardenerRole,
    isCleanerRole,
    isAccountantRole,
    isAccountantPrimary,
    isGardenerPrimary,
    isEngineerPrimary,
    isCleanerPrimary,
    isFieldExpenseRole,
  ]);
  const visibleSectionSet = useMemo(() => {
    const keys = new Set<AdminSection>();
    for (const group of MENU_GROUPS) {
      for (const key of group.items) keys.add(key);
    }
    return keys;
  }, [MENU_GROUPS]);
  const financeGroup = useMemo(
    () => MENU_GROUPS.find((group) => group.id === 'finance'),
    [MENU_GROUPS],
  );
  const [hasCabinet, setHasCabinet] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [supportRate, setSupportRate] = useState<number | null>(null);
  const [electricityMode, setElectricityMode] = useState<ElectricityMode>(DEFAULT_ELECTRICITY_MODE);
  const [waterMode, setWaterMode] = useState<WaterMode>(DEFAULT_WATER_MODE);
  const [supportFeeMissing, setSupportFeeMissing] = useState(false);
  const [ledger, setLedger] = useState<SupportFeeEntry[]>([]);
  const [supportAssessments, setSupportAssessments] = useState<SupportAssessmentBalanceRow[]>([]);
  const [supportAssessmentsLoaded, setSupportAssessmentsLoaded] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Данные
  const [properties, setProperties] = useState<Property[]>([]);
  const [requests, setRequests] = useState<Request[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [ukExpenses, setUkExpenses] = useState<UkExpense[]>([]);
  const [meterReadings, setMeterReadings] = useState<MeterReading[]>([]);
  const [electricityMeters, setElectricityMeters] = useState<ElectricityMeter[]>([]);
  const [allGuests, setAllGuests] = useState<ApartmentGuest[]>([]);
  const [allPets, setAllPets] = useState<ApartmentPet[]>([]);
  const [allChatMessages, setAllChatMessages] = useState<ChatMessage[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [pollOptions, setPollOptions] = useState<PollOption[]>([]);
  const [pollVotes, setPollVotes] = useState<PollVote[]>([]);
  const [pollVoteHistory, setPollVoteHistory] = useState<PollVoteHistory[]>([]);
  const [ownerTransfers, setOwnerTransfers] = useState<OwnerTransfer[]>([]);

  // ---------- ФИЛЬТРЫ КВАРТИР ----------
  const [aptSearch, setAptSearch] = useState('');
  const [aptSectionFilter, setAptSectionFilter] = useState('');
  const [aptBlockFilter, setAptBlockFilter] = useState('');
  const [aptFloorFilter, setAptFloorFilter] = useState<string>('');
  const [aptStatusFilter, setAptStatusFilter] = useState<string>('');
  const [aptOccupancyFilter, setAptOccupancyFilter] = useState<string>('');
  const [aptOwnerTypeFilter, setAptOwnerTypeFilter] = useState<string>('');
  const [aptDebtFilter, setAptDebtFilter] = useState<string>(''); // '' | 'has_debt' | 'no_debt' | 'debt_50' | 'debt_100'
  const [aptGuestsFilter, setAptGuestsFilter] = useState<string>(''); // '' | 'has_guests' | 'no_guests'
  const [aptPetsFilter, setAptPetsFilter] = useState<string>(''); // '' | 'has_pets' | 'no_pets'
  const [aptSort, setAptSort] = useState<string>('section_apartment');
  const [aptFiltersOpen, setAptFiltersOpen] = useState(false);
  const [registryExportBusy, setRegistryExportBusy] = useState<null | 'csv' | 'pdf'>(null);

  // ---------- ФИЛЬТРЫ ЗАЯВОК ----------
  const [reqStatusFilter, setReqStatusFilter] = useState<string>('');
  const [reqCategoryFilter, setReqCategoryFilter] = useState<string>('');
  const [reqPriorityFilter, setReqPriorityFilter] = useState<string>('');
  const [reqAptFilter, setReqAptFilter] = useState<string>('');
  const [reqSearch, setReqSearch] = useState('');
  const [reqFiltersOpen, setReqFiltersOpen] = useState(false);
  const [requestDetailId, setRequestDetailId] = useState<number | null>(null);
  const [requestLinkedWos, setRequestLinkedWos] = useState<
    {
      id: string;
      title: string;
      status: string;
      assigned_staff_id: number | null;
      assignee_name: string | null;
      completed_at: string | null;
      completion_note: string | null;
      created_at: string;
    }[]
  >([]);
  const [requestLifecycleBusy, setRequestLifecycleBusy] = useState(false);

  // ---------- ФИЛЬТРЫ СЧЁТЧИКОВ ----------
  const [meterAptFilter] = useState<string>('');

  // ---------- ДЕТАЛЬНЫЙ ПРОСМОТР КВАРТИРЫ ----------
  const [detailProperty, setDetailProperty] = useState<Property | null>(null);
  /** Finance summary → journal card (no navigation into History section). */
  const [aptFinanceHistoryShell, setAptFinanceHistoryShell] = useState<{
    property: Property;
    key: ApartmentFinanceSectionKey;
  } | null>(null);
  /** Book roster by property id — SSOT for apartments list/card owners (not properties.owner_*). */
  const [bookOwnersByProperty, setBookOwnersByProperty] = useState<
    Map<number, ApartmentBookOwnerRow[]>
  >(() => new Map());
  const [bookOwnersLoadState, setBookOwnersLoadState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [bookOwnersLoadError, setBookOwnersLoadError] = useState<string | null>(null);
  /** Live URL cardTab (incl. overlay replaceState / popstate) — not Next searchParams alone. */
  const [apartmentCardUrlTab, setApartmentCardUrlTab] = useState<ApartmentCardTab>('инфо');

  // ---------- CHAT STATE ----------
  type ChatThreadItem = {
    key: string;
    property: Property;
    /** null = owner thread; uuid = specific guest access dialog */
    guestAccessId: string | null;
    guestLabel: string | null;
    lastMessage: ChatMessage | null;
    unread: number;
  };
  const [chatThreads, setChatThreads] = useState<ChatThreadItem[]>([]);
  const [selectedChatThread, setSelectedChatThread] = useState<ChatThreadItem | null>(null);
  const selectedChatProperty = selectedChatThread?.property ?? null;
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatFile, setChatFile] = useState<File | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const selectedChatRef = useRef<ChatThreadItem | null>(null);
  selectedChatRef.current = selectedChatThread;
  const [totalUnreadChats, setTotalUnreadChats] = useState(0);
  const [internetOpenTasks, setInternetOpenTasks] = useState<number | null>(null);
  const [serviceLockActiveCount, setServiceLockActiveCount] = useState<number | null>(null);
  const [pendingCleaningOrdersCount, setPendingCleaningOrdersCount] = useState(0);
  const [pendingSecurityRequestsCount, setPendingSecurityRequestsCount] = useState(0);
  const [overviewCardPrefs, setOverviewCardPrefs] = useState<OverviewCardPrefs>(() =>
    defaultOverviewCardPrefs(),
  );
  const [overviewTasks, setOverviewTasks] = useState<MyWorkOrderRow[]>([]);
  const [overviewTasksLoading, setOverviewTasksLoading] = useState(false);
  const [overviewClaimableCount, setOverviewClaimableCount] = useState(0);
  /** Active work orders assigned to the current staff (open / in_progress). */
  const [myActiveTasksCount, setMyActiveTasksCount] = useState(0);
  /** request_id → assignee display name from linked work orders (Заявки list). */
  const [requestAssigneeById, setRequestAssigneeById] = useState<Record<number, string>>({});
  const [focusWorkOrderId, setFocusWorkOrderId] = useState<string | null>(null);
  const [ukChatSeen, setUkChatSeen] = useState<Record<string, string>>({});

  // ---------- ФОРМЫ ----------
  const [showPropForm, setShowPropForm] = useState(false);
  const [editingProp, setEditingProp] = useState<Property | null>(null);
  /** Deep-link into Property Book card by stable property id (not apartment number). */
  const [bookFocusPropertyId, setBookFocusPropertyId] = useState<number | ''>('');
  const [bookFocusToken, setBookFocusToken] = useState(0);
  /**
   * Book card overlay over User Activation (same AdminPropertyBook card, no section switch).
   */
  const [uaBookOverlayPropertyId, setUaBookOverlayPropertyId] = useState<number | ''>('');
  const [uaBookOverlayToken, setUaBookOverlayToken] = useState(0);
  /** Bumps when UA Book overlay closes so Activation can refresh row gates without full reload. */
  const [uaBookClosedToken, setUaBookClosedToken] = useState(0);
  /** After Book card opened from apartments, close returns here. */
  const [bookReturn, setBookReturn] = useState<
    null | { kind: 'apartment-card' | 'apartments-list' | 'user-activation'; propertyId: number }
  >(null);
  const [propForm, setPropForm] = useState({
    apartment_number: '',
    floor: '',
    area_sqm: '',
    owner_name: '',
    owner_email: '',
    owner_phone: '',
    owner_type: 'физическое лицо',
    company_name: '',
    status: 'в собственности',
    occupancy_status: 'owner',
    occupant_kind: 'owner',
    occupant_name: '',
    occupant_phone: '',
    occupant_email: '',
    occupant_until: '',
    pet_info: '',
  });

  const [showMeterForm, setShowMeterForm] = useState(false);
  const [meterForm, setMeterForm] = useState({
    property_id: '',
    day: '',
    night: '',
    reading_date: new Date().toISOString().slice(0, 10),
  });
  const meterIdempotencyRef = useRef<string | null>(null);
  const [elReadingNotice, setElReadingNotice] = useState<string | null>(null);
  const [elReadingsShell, setElReadingsShell] = useState<'none' | 'submit' | 'detail'>(() => {
    if (typeof window === 'undefined') return 'none';
    const p = new URLSearchParams(window.location.search);
    const tab = p.get('tab') ?? '';
    const section = p.get('section') ?? '';
    if (section !== 'электроэнергия' || tab !== 'readings') return 'none';
    if (p.get('erForm') === '1') return 'submit';
    if ((p.get('property') ?? '').trim()) return 'detail';
    return 'none';
  });
  const [elRowSubmit, setElRowSubmit] = useState<ElectricityReadingRegisterRow | null>(null);
  const [elSubmitMeterId, setElSubmitMeterId] = useState('');
  const [elSubmitError, setElSubmitError] = useState<string | null>(null);
  const [elSubmitBusy, setElSubmitBusy] = useState(false);
  const [elReadingsRefreshSignal, setElReadingsRefreshSignal] = useState(0);
  const elReadingsListScrollRef = useRef<HTMLDivElement | null>(null);
  const elReadingsListScrollTopRef = useRef(0);
  const elReadingsReturnFocusRef = useRef<HTMLElement | null>(null);
  const [elMeterPropertyId, setElMeterPropertyId] = useState(() => {
    if (typeof window === 'undefined') return '';
    const p = new URLSearchParams(window.location.search);
    const section = p.get('section') ?? '';
    const tab = p.get('tab') ?? '';
    const onMeterTab = section === 'счётчики' || (section === 'электроэнергия' && tab === 'meter');
    if (!onMeterTab) return '';
    return (p.get('property') ?? '').trim();
  });
  const [elDetailMeterId, setElDetailMeterId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const p = new URLSearchParams(window.location.search);
    const section = p.get('section') ?? '';
    const tab = p.get('tab') ?? '';
    const onMeterTab = section === 'счётчики' || (section === 'электроэнергия' && tab === 'meter');
    if (!onMeterTab) return null;
    return (p.get('meter') ?? '').trim() || null;
  });
  const elMetersListScrollRef = useRef<HTMLDivElement | null>(null);
  const elMetersListScrollTopRef = useRef(0);
  const elMeterReturnFocusRef = useRef<HTMLElement | null>(null);
  const [showElAssign, setShowElAssign] = useState(false);
  const [showElReplace, setShowElReplace] = useState(false);
  const [elMeterBusy, setElMeterBusy] = useState(false);
  const [elMeterNumber, setElMeterNumber] = useState('');
  const [elInitialDay, setElInitialDay] = useState('');
  const [elInitialNight, setElInitialNight] = useState('');
  const [elInstalledAt, setElInstalledAt] = useState(todayIsoDate());
  const [elReplaceNumber, setElReplaceNumber] = useState('');
  const [elReplaceDay, setElReplaceDay] = useState('');
  const [elReplaceNight, setElReplaceNight] = useState('');
  const [elReplaceDate, setElReplaceDate] = useState(todayIsoDate());
  const [elReplaceReason, setElReplaceReason] = useState('');
  const [elCorrectPairKey, setElCorrectPairKey] = useState<string | null>(null);
  const [elCorrectDay, setElCorrectDay] = useState('');
  const [elCorrectNight, setElCorrectNight] = useState('');
  const [elCorrectReason, setElCorrectReason] = useState('');
  const [elCorrectConfirm, setElCorrectConfirm] = useState(false);
  const [elCorrectBusy, setElCorrectBusy] = useState(false);
  const [elCorrectCharge, setElCorrectCharge] = useState<ElectricityChargeCorrectionRef | null>(null);
  const elCorrectKeyRef = useRef(crypto.randomUUID());

  const [annCreateNonce, setAnnCreateNonce] = useState(0);

  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const expenseSaveBusy = useRef(false);
  const [editingExpense, setEditingExpense] = useState<UkExpense | null>(null);
  const [expenseYearFilter, setExpenseYearFilter] = useState<number | 'all'>(
    new Date().getFullYear()
  );
  const [expenseStatusFilter, setExpenseStatusFilter] = useState<'all' | 'pending' | 'published'>('all');
  const [expenseOriginFilter, setExpenseOriginFilter] = useState<
    'all' | 'opening' | 'operational' | 'client' | 'complex'
  >('all');
  const [staffSubmitting, setStaffSubmitting] = useState(false);
  const staffSaveBusy = useRef(false);
  const [staffListTab, setStaffListTab] = useState<'active' | 'archive'>('active');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>('all');
  const [expenseDetailId, setExpenseDetailId] = useState<number | null>(null);
  /** Inline per-row category assign while reviewing pending expenses. */
  const [expenseCategorySavingId, setExpenseCategorySavingId] = useState<number | null>(null);
  /** In-app note dialog for publish / return-to-engineer (not window.prompt). */
  const [expenseNoteModal, setExpenseNoteModal] = useState<null | {
    kind: 'return' | 'approve';
    expenseId: number;
    note: string;
    busy: boolean;
  }>(null);
  const [expenseForm, setExpenseForm] = useState({
    expense_date: new Date().toISOString().slice(0, 10),
    amount: '',
    title: '',
    created_by: 'УК',
    budget_category_id: '' as string,
  });
  const [expensePhotoFiles, setExpensePhotoFiles] = useState<File[]>([]);
  const [expenseExistingUrls, setExpenseExistingUrls] = useState<string[]>([]);
  const [budgetCategories, setBudgetCategories] = useState<BudgetCategory[]>([]);

  const [showStaffForm, setShowStaffForm] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [staffFormSendInvite, setStaffFormSendInvite] = useState(true);
  const [staffInviteNotice, setStaffInviteNotice] = useState<string | null>(null);
  const [staffInviteLink, setStaffInviteLink] = useState<string | null>(null);
  const [staffActivationById, setStaffActivationById] = useState<
    Record<number, { status: string; delivery?: string | null }>
  >({});
  const [staffForm, setStaffForm] = useState({
    name: '',
    role: '',
    secondary_roles: [] as string[],
    phone: '',
    email: '',
    salary_eur: '',
    active: true,
    can_self_claim_requests: false,
    can_receive_work_orders: false,
    categories: [] as string[],
    inventory: emptyStaffInventoryPermissionsForm() as StaffInventoryPermissionsForm,
  });

  const [pollCreateNonce, setPollCreateNonce] = useState(0);

  // ---------- ЗАГРУЗКА ВСЕХ ДАННЫХ ----------
  async function loadBookOwnersRoster(propertyIds?: number[]) {
    // Keep prior roster visible while refreshing — never flash empty / mirror fallback.
    setBookOwnersLoadState((prev) => (prev === 'ready' ? 'ready' : 'loading'));
    setBookOwnersLoadError(null);
    try {
      const ids =
        propertyIds && propertyIds.length > 0
          ? propertyIds
          : ((await supabase.from('properties').select('id').is('archived_at', null)).data ?? []).map(
              (r) => Number((r as { id: number }).id),
            );
      const uniqueIds = [...new Set(ids.filter((id) => Number.isFinite(id) && id > 0))];
      const partial = Boolean(propertyIds && propertyIds.length > 0);
      const allRows: ApartmentBookOwnerRow[] = [];
      // SECURITY DEFINER Book roster RPC (same SSOT as ownership transfers) — avoids RLS-empty table reads.
      const chunkSize = 25;
      for (let i = 0; i < uniqueIds.length; i += chunkSize) {
        const chunk = uniqueIds.slice(i, i + chunkSize);
        const chunkResults = await Promise.all(
          chunk.map(async (propertyId) => {
            const { data, error: rpcErr } = await supabase.rpc('ownership_change_book_owners_json', {
              p_property_id: propertyId,
            });
            if (rpcErr) throw rpcErr;
            const parsed = parseApartmentBookOwnerRows(
              Array.isArray(data)
                ? data.map((o) => ({ ...(o as object), property_id: propertyId }))
                : [],
            );
            return { propertyId, parsed };
          }),
        );
        for (const part of chunkResults) allRows.push(...part.parsed);
      }
      if (partial) {
        setBookOwnersByProperty((prev) => {
          const next = new Map(prev);
          for (const propertyId of uniqueIds) {
            next.set(
              propertyId,
              allRows.filter((r) => r.property_id === propertyId),
            );
          }
          return next;
        });
      } else {
        setBookOwnersByProperty(groupApartmentBookOwnersByProperty(allRows));
      }
      setBookOwnersLoadState('ready');
    } catch (e: unknown) {
      // On error do not invent a single mirror owner — clear roster and surface the failure.
      setBookOwnersByProperty(new Map());
      setBookOwnersLoadState('error');
      setBookOwnersLoadError(toUserFacingMessage(e, t, { fallback: t('admin.aptOwnersLoadError') }));
    }
  }

  async function loadAll() {
    setLoading(true);
    setError(null);
    try {
      const emptyList = <T,>() => Promise.resolve({ data: [] as T[], error: null });
      const [
        propsRes, reqsRes, annsRes, staffRes, expRes, metersRes, guestsRes, petsRes, chatRes,
        pollsRes, optRes, voteRes, histRes,
      ] = await Promise.all([
        canManageCriticalAccess
          ? supabase.from('properties').select('*').order('apartment_number', { ascending: true })
          : canReadPropertyDirectory
            ? supabase.rpc('list_staff_property_directory')
            : emptyList<Property>(),
        canManageCriticalAccess
          ? supabase.from('requests').select('*').order('created_at', { ascending: false })
          : emptyList<Request>(),
        canManageCriticalAccess
          ? supabase.from('announcements').select('*').order('created_at', { ascending: false })
          : emptyList<Announcement>(),
        canManageCriticalAccess || isAccountantRole
          ? supabase
              .from('staff')
              .select('id, name, role, phone, email, active')
              .order('name', { ascending: true })
          : supabase
              .from('staff')
              .select('id, name, role, phone, email, active')
              .eq('id', Number(staffId ?? 0) || -1)
              .order('name', { ascending: true }),
        canManageCriticalAccess || isAccountantRole || isEngineerRole || isGardenerRole || isCleanerRole
          ? supabase.from('uk_expenses').select('*').order('expense_date', { ascending: false })
          : emptyList<UkExpense>(),
        supabase.from('meter_readings').select('*').order('reading_date', { ascending: false }),
        canManageCriticalAccess
          ? supabase.from('apartment_guests').select('*').order('created_at', { ascending: true })
          : emptyList<ApartmentGuest>(),
        canManageCriticalAccess
          ? supabase.from('apartment_pets').select('*').order('created_at', { ascending: true })
          : emptyList<ApartmentPet>(),
        canManageCriticalAccess
          ? supabase.from('chat_messages').select('*').order('created_at', { ascending: true })
          : emptyList<ChatMessage>(),
        canManageCriticalAccess
          ? supabase.from('polls').select('*').order('created_at', { ascending: false })
          : emptyList<Poll>(),
        canManageCriticalAccess
          ? supabase.from('poll_options').select('*').order('sort_order', { ascending: true })
          : emptyList<PollOption>(),
        canManageCriticalAccess
          ? supabase.from('poll_votes').select('*')
          : emptyList<PollVote>(),
        canManageCriticalAccess
          ? supabase.from('poll_vote_history').select('*').order('created_at', { ascending: false })
          : emptyList<PollVoteHistory>(),
      ]);

      if (propsRes.error) throw propsRes.error;
      if (reqsRes.error) throw reqsRes.error;
      if (annsRes.error) throw annsRes.error;
      if (staffRes.error) throw staffRes.error;
      if (expRes.error) {
        const msg = expRes.error.message ?? '';
        if (!msg.includes('uk_expenses') && !msg.includes('schema cache')) throw expRes.error;
        setUkExpenses([]);
      } else {
        setUkExpenses((expRes.data as UkExpense[]) ?? []);
      }
      if (metersRes.error) throw metersRes.error;
      if (guestsRes.error) throw guestsRes.error;
      if (petsRes.error) {
        if (!isMissingRelation(petsRes.error, 'apartment_pets')) throw petsRes.error;
        setAllPets([]);
      } else {
        setAllPets((petsRes.data as ApartmentPet[]) ?? []);
      }
      if (chatRes.error) throw chatRes.error;
      if (pollsRes.error) {
        if (!isMissingRelation(pollsRes.error, 'polls')) throw pollsRes.error;
        setPolls([]);
      } else {
        setPolls((pollsRes.data as Poll[]) ?? []);
      }
      if (optRes.error) {
        if (!isMissingRelation(optRes.error, 'poll_options')) throw optRes.error;
        setPollOptions([]);
      } else {
        setPollOptions((optRes.data as PollOption[]) ?? []);
      }
      if (voteRes.error) {
        if (!isMissingRelation(voteRes.error, 'poll_votes')) throw voteRes.error;
        setPollVotes([]);
      } else {
        setPollVotes((voteRes.data as PollVote[]) ?? []);
      }
      if (histRes.error) {
        if (!isMissingRelation(histRes.error, 'poll_vote_history')) throw histRes.error;
        setPollVoteHistory([]);
      } else {
        setPollVoteHistory((histRes.data as PollVoteHistory[]) ?? []);
      }

      let staffRows: StaffMember[] = ((staffRes.data as Omit<StaffMember, 'salary_eur'>[]) ?? [])
        .map((member) => ({
          ...member,
          secondary_roles: Array.isArray(member.secondary_roles)
            ? member.secondary_roles.filter((r): r is string => Boolean(r))
            : [],
          active: member.active === true,
          salary_eur: null,
        }));

      if (staffRows.length > 0) {
        const secRes = await supabase
          .from('staff')
          .select('id, secondary_roles')
          .in(
            'id',
            staffRows.map((s) => s.id),
          );
        if (!secRes.error && Array.isArray(secRes.data)) {
          const byId = new Map(
            (secRes.data as Array<{ id: number; secondary_roles?: string[] | null }>).map((row) => [
              row.id,
              Array.isArray(row.secondary_roles)
                ? row.secondary_roles.filter((r): r is string => Boolean(r))
                : [],
            ]),
          );
          staffRows = staffRows.map((member) => ({
            ...member,
            secondary_roles: byId.get(member.id) ?? member.secondary_roles ?? [],
          }));
        }
      }

      if (showStaffSalary && staffActive) {
        const salaryRes = await supabase.rpc('get_staff_salaries');
        if (salaryRes.error) throw salaryRes.error;
        const salaries = new Map(
          (salaryRes.data ?? []).map((row) => [row.id, row.salary_eur] as const),
        );
        staffRows = staffRows.map((member) => ({
          ...member,
          salary_eur: salaries.get(member.id) ?? null,
        }));
      }

      const loadedProperties = (propsRes.data as Property[]) ?? [];
      setProperties(loadedProperties);
      setRequests((reqsRes.data as Request[]) ?? []);
      setAnnouncements((annsRes.data as Announcement[]) ?? []);
      setStaff(staffRows);

      if (canManageCriticalAccess) {
        const woRes = await supabase.rpc('list_work_orders_admin');
        if (woRes.error) {
          if (!isMissingRelation(woRes.error, 'list_work_orders_admin')) {
            // Non-fatal — Заявки still render without assignee column data.
          }
          setRequestAssigneeById({});
        } else {
          type WoAssigneeRow = {
            request_id?: number | null;
            status?: string | null;
            assignee_name?: string | null;
          };
          const best = new Map<number, { name: string; active: boolean }>();
          for (const raw of (woRes.data as WoAssigneeRow[] | null) ?? []) {
            const rid = Number(raw.request_id);
            if (!Number.isFinite(rid) || rid <= 0) continue;
            const name = String(raw.assignee_name ?? '').trim();
            if (!name) continue;
            const st = String(raw.status ?? '');
            const active = st === 'open' || st === 'in_progress';
            const cur = best.get(rid);
            if (!cur || (active && !cur.active)) {
              best.set(rid, { name, active });
            }
          }
          const next: Record<number, string> = {};
          for (const [rid, info] of best) next[rid] = info.name;
          setRequestAssigneeById(next);
        }
      } else {
        setRequestAssigneeById({});
      }
      if (canManageCriticalAccess) {
        const act = await supabase.rpc('list_staff_with_activation');
        if (!act.error && Array.isArray(act.data)) {
          const map: Record<number, { status: string; delivery?: string | null }> = {};
          const secondaryById = new Map<number, string[]>();
          for (const row of act.data as Array<{
            id: number;
            activation_status: string;
            pending_delivery_status?: string | null;
            secondary_roles?: string[] | null;
          }>) {
            map[row.id] = {
              status: row.activation_status,
              delivery: row.pending_delivery_status ?? null,
            };
            if (Array.isArray(row.secondary_roles)) {
              secondaryById.set(
                row.id,
                row.secondary_roles.filter((r): r is string => Boolean(r)),
              );
            }
          }
          setStaffActivationById(map);
          if (secondaryById.size > 0) {
            staffRows = staffRows.map((member) => ({
              ...member,
              secondary_roles: secondaryById.get(member.id) ?? member.secondary_roles ?? [],
            }));
            setStaff(staffRows);
          }
        }
      }
      setMeterReadings((metersRes.data as MeterReading[]) ?? []);
      if (canManageCriticalAccess || isAccountantRole) {
        await loadBookOwnersRoster(loadedProperties.map((p) => p.id));
      } else {
        setBookOwnersByProperty(new Map());
        setBookOwnersLoadState('ready');
        setBookOwnersLoadError(null);
      }
      const elMetersRes = await supabase.from('electricity_meters').select('*').order('created_at', { ascending: false });
      if (elMetersRes.error) {
        if (!isMissingRelation(elMetersRes.error, 'electricity_meters')) throw elMetersRes.error;
        setElectricityMeters([]);
      } else {
        setElectricityMeters((elMetersRes.data as ElectricityMeter[]) ?? []);
      }
      setAllGuests((guestsRes.data as ApartmentGuest[]) ?? []);
      if (!petsRes.error) setAllPets((petsRes.data as ApartmentPet[]) ?? []);
      setAllChatMessages((chatRes.data as ChatMessage[]) ?? []);

      const trRes = canManageCriticalAccess
        ? await supabase
          .from('owner_transfers')
          .select('*')
          .order('created_at', { ascending: false })
        : { data: [] as OwnerTransfer[], error: null };
      if (trRes.error) {
        if (!isMissingRelation(trRes.error, 'owner_transfers')) throw trRes.error;
        setOwnerTransfers([]);
      } else {
        setOwnerTransfers((trRes.data as OwnerTransfer[]) ?? []);
      }

      const settingsRes = await supabase.rpc('read_building_settings');
      const modulesRes = await supabase.rpc('get_building_modules_v2');
      const ledgerRes = canReadSupportFinance
        ? await supabase
          .from('support_fee_ledger')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200)
        : { data: [] as SupportFeeEntry[], error: null };
      const assessRes = canReadSupportFinance
        ? await supabase
          .from('support_fee_assessments')
          .select('property_id, remaining_due, status, billing_year')
        : { data: [] as SupportAssessmentBalanceRow[], error: null };

      const settingsRow = Array.isArray(settingsRes.data) ? settingsRes.data[0] : settingsRes.data;
      if (settingsRes.error && isMissingRelation(settingsRes.error, 'building_settings')) {
        setSupportFeeMissing(true);
        setSupportRate(null);
      } else if (settingsRes.error) {
        throw settingsRes.error;
      } else {
        setElectricityMode(parseElectricityMode(settingsRow?.electricity_mode));
        setWaterMode(parseWaterMode(settingsRow?.water_mode));
        setSupportFeeMissing(false);
      }

      const supportTariffRes = await supabase.rpc('get_applicable_support_tariff', {
        p_billing_year: sofiaCalendarYear(),
      });
      if (supportTariffRes.error) {
        setSupportRate(null);
      } else {
        const row = Array.isArray(supportTariffRes.data) ? supportTariffRes.data[0] : supportTariffRes.data;
        const rate = Number((row as { rate_eur_per_sqm_year?: number } | null)?.rate_eur_per_sqm_year);
        setSupportRate(Number.isFinite(rate) && rate > 0 ? rate : null);
      }

      // Load error / missing relation => all disabled (never enabled fallback).
      if (modulesRes.error) {
        setBuildingModules(emptyBuildingModulesState());
        setModuleCatalog([]);
      } else {
        const parsed = buildingModulesFromV2Rows(modulesRes.data as BuildingModuleV2Row[] | null);
        setBuildingModules(parsed.state);
        setModuleCatalog(parsed.catalog);
      }

      await refreshModuleLifecycleMap();

      if (ledgerRes.error) {
        if (!isMissingRelation(ledgerRes.error, 'support_fee_ledger')) throw ledgerRes.error;
        setLedger([]);
        setSupportFeeMissing(true);
      } else {
        setLedger((ledgerRes.data as SupportFeeEntry[]) ?? []);
      }
      if (assessRes.error) {
        if (!isMissingRelation(assessRes.error, 'support_fee_assessments')) throw assessRes.error;
        setSupportAssessments([]);
        setSupportAssessmentsLoaded(false);
      } else {
        setSupportAssessments((assessRes.data as SupportAssessmentBalanceRow[]) ?? []);
        setSupportAssessmentsLoaded(true);
      }
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function gate() {
      try {
        const { data } = await supabase.auth.getUser();
        const email = normalizeEmail(data.user?.email ?? '');

        if (!email) {
          router.replace('/');
          return;
        }

        const access = await resolveAccess(email, supabase);
        if (cancelled) return;
        if (!access.isStaff || access.staff?.active !== true) {
          router.replace(access.isOwner || access.isGuest ? '/account' : '/');
          return;
        }
        // Pure guard (primary охрана, no UK secondary) → /guard.
        // Any other active staff (admin/engineer/…) enters /admin — same as pre-dual-role gate.
        const ukWorkplace = canAccessUkWorkplace(access);
        if (isGuardRole(access.staff?.role) && !ukWorkplace) {
          router.replace('/guard');
          return;
        }
        setSessionEmail(email);
        setStaffRole(access.staff?.role ?? '');
        setStaffSecondaryRoles(
          Array.isArray(access.staff?.secondary_roles) ? access.staff.secondary_roles : [],
        );
        setStaffActive(access.staff?.active === true);
        setStaffId(access.staff?.id ?? null);
        setHasCabinet(access.isOwner || access.isGuest);
        setHasGuardWorkplace(canAccessGuardWorkplace(access));
        setAllowed(true);
        try {
          const { data: profileRows } = await supabase.rpc('get_my_work_claim_profile');
          if (!cancelled && profileRows?.[0]) {
            setWorkClaimProfile(profileRows[0] as MyWorkClaimProfile);
          }
        } catch {
          if (!cancelled) setWorkClaimProfile(null);
        }
      } catch (e: unknown) {
        if (!cancelled) {
          setError(ownerVisibleError(e, t('admin.errGeneric')));
          router.replace('/');
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    }
    gate();
    return () => {
      cancelled = true;
    };
  }, [router]);

  function clearAdminClientState() {
    setSessionEmail('');
    setStaffRole('');
    setStaffSecondaryRoles([]);
    setStaffActive(false);
    setStaffId(null);
    setInventoryStaffCaps(emptyInventoryStaffCapabilities());
    setInventoryAssigned(false);
    setWorkClaimProfile(null);
    setHasCabinet(false);
    setHasGuardWorkplace(false);
    setAllowed(false);
    setFirstRunState(null);
    setFirstRunChecked(false);
    setFirstRunLoadError(null);
    setBuildingModules(emptyBuildingModulesState());
  }

  useEffect(() => {
    const leaveAdminShell = () => {
      clearAdminClientState();
      if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
        redirectAfterVerifiedLogout();
      }
    };
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        leaveAdminShell();
      }
    });
    const unsubBroadcast = subscribeAuthLogoutBroadcast(leaveAdminShell);
    return () => {
      subscription.unsubscribe();
      unsubBroadcast();
    };
  }, [supabase, router]);

  useEffect(() => {
    let cancelled = false;
    async function probeInventoryStaff() {
      if (
        !staffActive ||
        staffId == null ||
        !isBuildingModuleEnabled(buildingModules, 'inventory')
      ) {
        if (!cancelled) {
          setInventoryStaffCaps(emptyInventoryStaffCapabilities());
          setInventoryAssigned(false);
        }
        return;
      }
      try {
        const [capsRes, partRes] = await Promise.all([
          inventorySelect<Record<string, unknown>>(
            supabase,
            'staff_inventory_capabilities',
            '*',
            { eq: { staff_id: staffId } },
          ),
          inventorySelect<{ id: string }>(
            supabase,
            'inventory_session_participants',
            'id',
            { eq: { staff_id: staffId, active: true } },
          ),
        ]);
        if (cancelled) return;
        const capRow = capsRes.data?.[0] ?? null;
        setInventoryStaffCaps(parseInventoryStaffCapabilities(capRow));
        setInventoryAssigned((partRes.data ?? []).length > 0);
      } catch {
        if (!cancelled) {
          setInventoryStaffCaps(emptyInventoryStaffCapabilities());
          setInventoryAssigned(false);
        }
      }
    }
    void probeInventoryStaff();
    return () => {
      cancelled = true;
    };
  }, [supabase, staffActive, staffId, buildingModules]);

  async function handleLogout() {
    if (logoutBusy) return;
    setLogoutBusy(true);
    setLogoutError(null);
    const result = await signOutFully(supabase);
    if (!result.ok) {
      setLogoutError(t('common.logoutFailed'));
      setLogoutBusy(false);
      return;
    }
    clearAdminClientState();
    redirectAfterVerifiedLogout();
  }

  // R1-RC8: gate re-evaluated on every admin entry (persists across re-login / any ?section=).
  // RPC failure ⇒ error/retry screen; never open the admin shell.
  useEffect(() => {
    if (!allowed || !authReady) return;
    if (!staffActive || !staffRolesAll.some((r) => canSeeSecurityAdmin(r))) {
      setFirstRunState(null);
      setFirstRunLoadError(null);
      setFirstRunChecked(true);
      return;
    }
    let cancelled = false;
    setFirstRunChecked(false);
    void fetchFirstRunState(supabase).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setFirstRunState(null);
        setFirstRunLoadError(result.error);
        setFirstRunChecked(true);
        return;
      }
      setFirstRunLoadError(null);
      setFirstRunState(result.state);
      setFirstRunChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, authReady, staffActive, staffRole, supabase, firstRunRetryNonce]);

  // Skip the heavy admin bootstrap while the mandatory wizard is open — it fights Kong/Auth for bandwidth.
  useEffect(() => {
    if (!allowed || !authReady || !firstRunChecked) return;
    if (firstRunLoadError) return;
    if (isFirstRunGateRequired(firstRunState)) return;
    void loadAll();
  }, [allowed, authReady, firstRunChecked, firstRunLoadError, firstRunState]);

  useEffect(() => {
    setOverviewCardPrefs(loadOverviewCardPrefs());
  }, []);

  const showInternetOverviewCard =
    internetModuleEnabled &&
    staffActive &&
    (showEngineerInternet || showInternet);

  const sectionQuery = searchParams.get('section');
  const activeMenu: AdminSection = useMemo(() => {
    if (sectionQuery === 'счётчики' && visibleSectionSet.has('электроэнергия')) return 'электроэнергия';
    if (isAdminSection(sectionQuery) && visibleSectionSet.has(sectionQuery)) return sectionQuery;
    return DEFAULT_ADMIN_SECTION;
  }, [sectionQuery, visibleSectionSet]);

  // Re-fetch Book roster when opening Apartments so Book edits are not stale (finance roles only).
  useEffect(() => {
    if (!allowed || !authReady || !firstRunChecked) return;
    if (isFirstRunGateRequired(firstRunState)) return;
    if (activeMenu !== 'квартиры') return;
    if (!(canManageCriticalAccess || isAccountantRole)) return;
    void loadBookOwnersRoster(properties.map((p) => p.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh on section enter only
  }, [allowed, authReady, firstRunChecked, firstRunState, activeMenu, canManageCriticalAccess, isAccountantRole]);

  // Keep pending ownership-change badge fresh without full loadAll.
  useEffect(() => {
    if (!allowed || !authReady || !canManageCriticalAccess) return;
    let cancelled = false;
    async function refreshPendingTransfers() {
      const { data, error } = await supabase
        .from('owner_transfers')
        .select('*')
        .in('status', ['ожидает', 'pending'])
        .order('created_at', { ascending: false });
      if (cancelled || error) return;
      const pending = (data as OwnerTransfer[] | null) ?? [];
      setOwnerTransfers((prev) => {
        const others = prev.filter((t) => t.status !== 'ожидает' && t.status !== 'pending');
        return [...pending, ...others];
      });
    }
    void refreshPendingTransfers();
    const id = window.setInterval(() => {
      void refreshPendingTransfers();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [allowed, authReady, canManageCriticalAccess, supabase]);

  // Live occupancy / guests / pets while apartments section (or open card) is visible.
  useEffect(() => {
    if (!allowed || !authReady || !canManageCriticalAccess) return;
    if (activeMenu !== 'квартиры' && !detailProperty) return;
    let cancelled = false;
    async function refreshOccupancySlice() {
      const [propsRes, guestsRes, petsRes] = await Promise.all([
        supabase.from('properties').select('*').order('apartment_number', { ascending: true }),
        supabase.from('apartment_guests').select('*').order('created_at', { ascending: true }),
        supabase.from('apartment_pets').select('*').order('created_at', { ascending: true }),
      ]);
      if (cancelled) return;
      if (!propsRes.error && Array.isArray(propsRes.data)) {
        const nextProps = propsRes.data as Property[];
        setProperties(nextProps);
        setDetailProperty((prev) => {
          if (!prev) return prev;
          if (apartmentCardDirtyRef.current) return prev;
          return nextProps.find((p) => p.id === prev.id) ?? prev;
        });
      }
      if (!guestsRes.error && Array.isArray(guestsRes.data)) {
        setAllGuests(guestsRes.data as ApartmentGuest[]);
      }
      if (!petsRes.error && Array.isArray(petsRes.data)) {
        setAllPets(petsRes.data as ApartmentPet[]);
      }
    }
    void refreshOccupancySlice();
    const id = window.setInterval(() => {
      void refreshOccupancySlice();
    }, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [allowed, authReady, canManageCriticalAccess, activeMenu, detailProperty?.id, supabase]);

  // Overview preview: assigned work orders (short list on Обзор only).
  useEffect(() => {
    if (!allowed || !showMyTasks || activeMenu !== 'обзор') {
      if (activeMenu !== 'обзор') {
        setOverviewTasks([]);
      }
      return;
    }
    let cancelled = false;
    setOverviewTasksLoading(true);
    void (async () => {
      const { data, error } = await supabase.rpc('list_my_work_orders');
      if (cancelled) return;
      if (error) {
        setOverviewTasks([]);
        setOverviewTasksLoading(false);
        return;
      }
      const rows = ((data as MyWorkOrderRow[] | null) ?? []).filter(
        (r) =>
          (r.status === 'open' || r.status === 'in_progress') &&
          !String(r.internet_action ?? '').trim(),
      );
      const priorityRank = (p: string) => (p === 'high' ? 0 : p === 'normal' ? 1 : 2);
      rows.sort((a, b) => {
        const pr = priorityRank(a.priority) - priorityRank(b.priority);
        if (pr !== 0) return pr;
        const aDue = a.scheduled_for ? new Date(a.scheduled_for).getTime() : Number.POSITIVE_INFINITY;
        const bDue = b.scheduled_for ? new Date(b.scheduled_for).getTime() : Number.POSITIVE_INFINITY;
        if (aDue !== bDue) return aDue - bDue;
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      });
      // Field staff: full active set for workplace counts; admin overview stays short.
      const fieldOverview = isEngineerRole || isCleanerRole || isGardenerRole;
      setOverviewTasks(fieldOverview ? rows : rows.slice(0, 3));
      setOverviewTasksLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    allowed,
    showMyTasks,
    activeMenu,
    supabase,
    staffRole,
    isEngineerRole,
    isCleanerRole,
    isGardenerRole,
  ]);

  // Field overview card: claimable pool size (nav badge uses active tasks only).
  useEffect(() => {
    if (!allowed || !showMyTasks || canManageCriticalAccess) {
      setOverviewClaimableCount(0);
      return;
    }
    let cancelled = false;
    const refreshClaimable = async () => {
      let claimable = 0;
      const profileRes = await supabase.rpc('get_my_work_claim_profile');
      const canClaim = !profileRes.error && profileRes.data?.[0]?.can_self_claim_requests === true;
      if (canClaim) {
        const claimRes = await supabase.rpc('list_claimable_requests');
        if (!claimRes.error && Array.isArray(claimRes.data)) claimable += claimRes.data.length;
      }
      const systemRes = await supabase.rpc('list_claimable_system_work_orders');
      if (!systemRes.error && Array.isArray(systemRes.data)) {
        claimable += systemRes.data.filter(
          (r: { internet_action?: string | null }) => !String(r.internet_action ?? '').trim(),
        ).length;
      }
      // Apartment cleaning_orders badge is pendingCleaningOrdersCount (section «уборка»).
      if (!cancelled) setOverviewClaimableCount(claimable);
    };
    void refreshClaimable();
    const id = window.setInterval(() => {
      void refreshClaimable();
    }, 30000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [allowed, showMyTasks, canManageCriticalAccess, supabase, activeMenu]);

  // Badge for assigned work: active after claim/assign (admin + field).
  useEffect(() => {
    if (!allowed || !showMyTasks) {
      setMyActiveTasksCount(0);
      return;
    }
    let cancelled = false;
    const refreshMine = async () => {
      const { data, error: rpcErr } = await supabase.rpc('list_my_work_orders');
      if (cancelled) return;
      if (rpcErr) {
        setMyActiveTasksCount(0);
        return;
      }
      const n = ((data as MyWorkOrderRow[] | null) ?? []).filter(
        (r) =>
          (r.status === 'open' || r.status === 'in_progress') &&
          !String(r.internet_action ?? '').trim(),
      ).length;
      setMyActiveTasksCount(n);
    };
    void refreshMine();
    const id = window.setInterval(() => {
      void refreshMine();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [allowed, showMyTasks, supabase, activeMenu]);

  useEffect(() => {
    if (!allowed || !showInternetOverviewCard) {
      setInternetOpenTasks(null);
      return;
    }
    let cancelled = false;
    const refreshInternetOpen = async () => {
      const { data, error: rpcErr } = await supabase.rpc('get_internet_open_task_counts');
      if (cancelled) return;
      if (rpcErr) {
        setInternetOpenTasks(null);
        return;
      }
      const row = Array.isArray(data) ? data[0] : data;
      setInternetOpenTasks(row?.open_total != null ? Number(row.open_total) : 0);
    };
    void refreshInternetOpen();
    const id = window.setInterval(() => {
      void refreshInternetOpen();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [allowed, showInternetOverviewCard, supabase, activeMenu]);

  useEffect(() => {
    if (!allowed || !showServiceLock) {
      setServiceLockActiveCount(null);
      return;
    }
    let cancelled = false;
    void supabase.rpc('list_property_service_locks').then(({ data, error: rpcErr }) => {
      if (cancelled) return;
      if (rpcErr) {
        setServiceLockActiveCount(null);
        return;
      }
      setServiceLockActiveCount(Array.isArray(data) ? data.length : 0);
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, showServiceLock, supabase, activeMenu]);

  useEffect(() => {
    if (!allowed || !showCleaning) {
      setPendingCleaningOrdersCount(0);
      return;
    }
    let cancelled = false;
    const loadPendingCleaning = async () => {
      const claimRes = await supabase.rpc('list_claimable_cleaning_orders');
      if (cancelled) return;
      if (!claimRes.error && Array.isArray(claimRes.data)) {
        setPendingCleaningOrdersCount(claimRes.data.length);
        return;
      }
      const { data, error: rpcErr } = await supabase.rpc('admin_list_cleaning_orders', {
        p_limit: 100,
      });
      if (cancelled) return;
      if (rpcErr) {
        setPendingCleaningOrdersCount(0);
        return;
      }
      const rows = Array.isArray(data) ? data : [];
      setPendingCleaningOrdersCount(
        rows.filter((r) => {
          const status = String((r as { status?: string }).status ?? '');
          const assigned = (r as { assigned_staff_id?: number | null }).assigned_staff_id;
          return (status === 'pending' || status === 'confirmed') && assigned == null;
        }).length,
      );
    };
    void loadPendingCleaning();
    const id = window.setInterval(() => {
      void loadPendingCleaning();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [allowed, showCleaning, supabase, activeMenu]);

  useEffect(() => {
    if (!allowed || !showSecurity) {
      setPendingSecurityRequestsCount(0);
      return;
    }
    let cancelled = false;
    const loadPendingSecurity = async () => {
      const { data, error: rpcErr } = await supabase.rpc('admin_list_security_requests', {
        p_limit: 100,
      });
      if (cancelled) return;
      if (rpcErr) {
        setPendingSecurityRequestsCount(0);
        return;
      }
      const rows = Array.isArray(data) ? data : [];
      setPendingSecurityRequestsCount(
        rows.filter((r) =>
          isOpenSecurityRequestStatus(String((r as { status?: string }).status ?? '')),
        ).length,
      );
    };
    void loadPendingSecurity();
    const id = window.setInterval(() => {
      void loadPendingSecurity();
    }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [allowed, showSecurity, supabase, activeMenu]);

  useEffect(() => {
    if (!allowed || !showBudget) {
      setBudgetCategories([]);
      return;
    }
    let cancelled = false;
    void supabase.rpc('list_budget_categories_for_expenses').then(({ data, error: rpcErr }) => {
      if (cancelled) return;
      if (rpcErr) {
        setBudgetCategories([]);
        return;
      }
      setBudgetCategories(
        ((data as BudgetCategory[] | null) ?? []).map((c) => ({
          ...c,
          id: String(c.id),
        })),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, showBudget, supabase]);

  const activeTabQuery = searchParams.get('tab');
  const activeNavGroup = useMemo(() => {
    const dualGroup = resolveDualEntryNavGroupId({
      section: activeMenu,
      tab: activeTabQuery,
      groups: MENU_GROUPS,
    });
    if (dualGroup) return dualGroup;
    const group = MENU_GROUPS.find((item) => item.id !== 'overview' && item.items.includes(activeMenu));
    return group?.id ?? null;
  }, [MENU_GROUPS, activeMenu, activeTabQuery]);
  const [navGroupOverride, setNavGroupOverride] = useState<{ section: AdminSection; groupId: string | null } | null>(null);
  // Expand/collapse only — never changes section/tab URL.
  const openNavGroup = navGroupOverride?.section === activeMenu ? navGroupOverride.groupId : activeNavGroup;

  function toggleNavGroup(id: string) {
    setNavGroupOverride({ section: activeMenu, groupId: openNavGroup === id ? null : id });
  }

  const closeMobileNav = useCallback(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
      setSidebarOpen(false);
    }
  }, []);

  /** Meetings create-form leave guard (sync). Null when section inactive. */
  const sectionLeaveGuardRef = useRef<((nextSection: string) => boolean) | null>(null);
  /** Guest/pet forms dirty inside the apartment card (synced from ApartmentDetailModal). */
  const apartmentCardDirtyRef = useRef(false);
  useEffect(() => {
    if (activeMenu !== 'собрания' && activeMenu !== 'уведомления') {
      sectionLeaveGuardRef.current = null;
    }
  }, [activeMenu]);

  const navigateAdminSection = useCallback(
    (key: AdminSection, opts?: { bypassLeaveGuard?: boolean }) => {
      if (!visibleSectionSet.has(key)) {
        closeMobileNav();
        return;
      }
      const currentSection = searchParams.get('section') ?? DEFAULT_ADMIN_SECTION;
      // Only meetings create-form registers a leave guard; ignore stale refs elsewhere.
      if (
        !opts?.bypassLeaveGuard &&
        currentSection === 'собрания' &&
        key !== 'собрания' &&
        sectionLeaveGuardRef.current &&
        !sectionLeaveGuardRef.current(key)
      ) {
        return;
      }

      const go = () => {
        // Drop Book deep-link / return marker when leaving Книга via nav.
        if (key !== 'книга') {
          setBookFocusPropertyId('');
          setBookReturn(null);
        }
        const params = new URLSearchParams(searchParams.toString());
        params.set('section', key);
        params.delete('tab');
        params.delete('property');
        // Fresh «Мои задачи» from nav: show assigned actives, not a stale filter/pool panel.
        if (key === 'мои_задачи') {
          params.delete('filter');
          params.delete('panel');
          params.delete('wo');
          setFocusWorkOrderId(null);
        }
        clearApartmentCardParams(params);
        const qs = params.toString();
        if (qs !== searchParams.toString()) {
          router.push(`${pathname}?${qs}`, { scroll: false });
        }
        closeMobileNav();
      };

      // Leaving with unsaved guest/pet edits on the open apartment card (incl. overlay).
      if (
        !opts?.bypassLeaveGuard &&
        apartmentCardDirtyRef.current &&
        detailProperty != null &&
        key !== currentSection
      ) {
        void (async () => {
          const ok = await confirm({
            title: t('common.discardChangesTitle'),
            description: t('common.discardChangesBody'),
            confirmLabel: t('common.leaveWithoutSaving'),
            cancelLabel: t('common.continueEditing'),
            tone: 'danger',
          });
          if (!ok) return;
          apartmentCardDirtyRef.current = false;
          setDetailProperty(null);
          go();
        })();
        return;
      }

      go();
    },
    [closeMobileNav, confirm, detailProperty, pathname, router, searchParams, t, visibleSectionSet],
  );

  const openUtilityTab = useCallback(
    (
      key: 'вода' | 'электроэнергия' | 'интернет' | 'такса' | 'капремонт',
      nextTab: AdminUtilityTab | string,
    ) => {
      if (!visibleSectionSet.has(key)) {
        closeMobileNav();
        return;
      }
      // Prefer live window search: detail shells clear property/meter via replaceState,
      // while Next searchParams can still hold the old deep-link and would resurrect it.
      const live =
        typeof window !== 'undefined' ? window.location.search.replace(/^\?/, '') : searchParams.toString();
      const params = new URLSearchParams(live);
      params.set('section', key);
      params.set('tab', nextTab);
      // Tab chrome always opens the register list — drop detail/action commands only.
      // Keep per-register filter params (wm*, wr*, wh*, uf*, ff*, em*, sf*).
      params.delete('property');
      params.delete('meter');
      params.delete('wrForm');
      params.delete('wrReading');
      params.delete('wrMeter');
      clearApartmentCardParams(params);
      params.delete('erForm');
      if (key === 'электроэнергия') {
        setElMeterPropertyId('');
        setElDetailMeterId(null);
        setShowElAssign(false);
        setShowElReplace(false);
        setElReadingsShell('none');
        setElRowSubmit(null);
        setShowMeterForm(false);
      }
      const qs = params.toString();
      const current =
        typeof window !== 'undefined'
          ? window.location.search.replace(/^\?/, '')
          : searchParams.toString();
      if (qs !== current) {
        router.push(`${pathname}?${qs}`, { scroll: false });
      }
      closeMobileNav();
    },
    [closeMobileNav, pathname, router, searchParams, visibleSectionSet],
  );

  const openSectionTab = useCallback(
    (key: AdminSection, nextTab: string) => {
      if (!visibleSectionSet.has(key)) {
        closeMobileNav();
        return;
      }
      const params = new URLSearchParams(searchParams.toString());
      params.set('section', key);
      params.set('tab', nextTab);
      clearApartmentCardParams(params);
      const qs = params.toString();
      if (qs !== searchParams.toString()) {
        router.push(`${pathname}?${qs}`, { scroll: false });
      }
      closeMobileNav();
    },
    [closeMobileNav, pathname, router, searchParams, visibleSectionSet],
  );

  // Claimable pool deep-links: admin → «Заявки»; field staff → «Доступные заявки».
  useEffect(() => {
    if (!allowed || !authReady) return;
    if (sectionQuery !== 'мои_задачи') return;
    if (searchParams.get('panel') !== 'requests') return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete('panel');
    params.delete('filter');
    params.delete('wo');
    if (canManageCriticalAccess) {
      params.set('section', 'заявки');
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
      setReqStatusFilter('новая');
      return;
    }
    params.set('section', 'доступные_заявки');
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [
    allowed,
    authReady,
    canManageCriticalAccess,
    pathname,
    router,
    searchParams,
    sectionQuery,
  ]);

  useEffect(() => {
    if (!allowed || !authReady || loading) return;
    if (sectionQuery === 'счётчики') {
      const params = new URLSearchParams(searchParams.toString());
      if (visibleSectionSet.has('электроэнергия')) {
        params.set('section', 'электроэнергия');
        params.set('tab', 'meter');
      } else {
        params.delete('section');
        params.delete('tab');
      }
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      return;
    }
    if (sectionQuery == null || sectionQuery === '') return;
    if (sectionQuery === FIRST_RUN_SECTION && !firstRunChecked) return;
    if (isAdminSection(sectionQuery) && visibleSectionSet.has(sectionQuery)) return;
    const params = new URLSearchParams(searchParams.toString());
    params.delete('section');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [
    allowed,
    authReady,
    firstRunChecked,
    loading,
    pathname,
    router,
    searchParams,
    sectionQuery,
    visibleSectionSet,
  ]);

  useEffect(() => {
    if (!allowed || !authReady || !staffRole || sectionQuery !== 'электроэнергия') return;
    const raw = searchParams.get('tab');
    if (!raw) return;
    const allowedTabs = [
      'overview',
      'meter',
      'readings',
      'payments',
      'history',
      ...(showElectricityFinance ? ['finance'] : []),
    ];
    if (allowedTabs.includes(raw)) return;
    openUtilityTab('электроэнергия', 'overview');
  }, [allowed, authReady, openUtilityTab, searchParams, sectionQuery, showElectricityFinance, staffRole]);

  // Legacy Settings → Notifications tab → dedicated admin section.
  // Personal staff cabinets keep notify + security inside «Мои настройки».
  useEffect(() => {
    if (!allowed || !authReady || loading) return;
    if (isPersonalSettingsRole) return;
    if (sectionQuery !== 'настройки') return;
    if (searchParams.get('tab') !== 'notify') return;
    if (!visibleSectionSet.has('уведомления')) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set('section', 'уведомления');
    params.set('tab', 'overview');
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [
    allowed,
    authReady,
    isPersonalSettingsRole,
    loading,
    pathname,
    router,
    searchParams,
    sectionQuery,
    visibleSectionSet,
  ]);

  // Personal settings: drop Overview hub — only notifications + security.
  useEffect(() => {
    if (!allowed || !authReady || loading) return;
    if (!isPersonalSettingsRole) return;
    if (sectionQuery !== 'настройки') return;
    const raw = searchParams.get('tab');
    const next = parsePersonalSettingsTab(raw);
    if (raw === next) return;
    openSectionTab('настройки', next);
  }, [
    allowed,
    authReady,
    isPersonalSettingsRole,
    loading,
    openSectionTab,
    searchParams,
    sectionQuery,
  ]);

  useEffect(() => {
    if (!allowed || !authReady || sectionQuery !== 'уведомления') return;
    const raw = searchParams.get('tab');
    if (!raw) return;
    if ((['overview', 'settings', 'templates', 'history'] as string[]).includes(raw)) return;
    openSectionTab('уведомления', 'overview');
  }, [allowed, authReady, openSectionTab, searchParams, sectionQuery]);

  // Deep-link apartment card:
  // - apartments: ?section=квартиры&property=<id>&cardTab=…
  // - overlay elsewhere: ?section=<current>&…&cardProperty=<id>&cardTab=…
  // Prefer live window search so replaceState closes (water shells) win over stale Next params.
  // Dirty guest/pet edits keep the open property until the user confirms leave.
  useEffect(() => {
    if (!allowed || !authReady) return;
    const syncFromLiveUrl = () => {
      const live =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search)
          : searchParams;
      const section = live.get('section') ?? activeMenu;
      const pid = parseApartmentCardPropertyId(live, section);
      setApartmentCardUrlTab(parseApartmentCardTab(live.get('cardTab')));
      if (!pid) {
        if (apartmentCardDirtyRef.current) return;
        setDetailProperty(null);
        return;
      }
      const match = properties.find((p) => p.id === pid) ?? null;
      if (!match) return;
      setDetailProperty((prev) => {
        // Keep local snapshot while dirty; otherwise refresh from registry after save/load.
        if (prev && apartmentCardDirtyRef.current) return prev;
        return match;
      });
    };
    syncFromLiveUrl();
    window.addEventListener('popstate', syncFromLiveUrl);
    return () => window.removeEventListener('popstate', syncFromLiveUrl);
  }, [allowed, authReady, activeMenu, searchParams, properties]);

  useEffect(() => {
    if (!allowed || !authReady) return;
    if (sectionQuery !== 'такса' && sectionQuery !== 'капремонт' && sectionQuery !== 'тарифы') return;
    const raw = searchParams.get('tab');
    if (!raw) return;
    const allowedTabs =
      sectionQuery === 'такса'
        ? ['overview', 'terms', 'charges', 'payments', 'history', 'finance', 'register', 'policy', 'annual_policy']
        : sectionQuery === 'тарифы'
          ? [
              'support_fee',
              'capital_repair',
              'water',
              'electricity',
              'internet',
              'history',
              'current',
              'scheduled',
              'annual_policy',
            ]
          : [...CAPITAL_ADMIN_TABS];
    if ((allowedTabs as string[]).includes(raw)) return;
    if (sectionQuery === 'такса') {
      openUtilityTab('такса', 'overview');
      return;
    }
    if (sectionQuery === 'капремонт') {
      openUtilityTab('капремонт', 'overview');
      return;
    }
    openSectionTab(sectionQuery, sectionQuery === 'тарифы' ? 'support_fee' : 'overview');
  }, [allowed, authReady, openSectionTab, openUtilityTab, searchParams, sectionQuery]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const apply = () => setSidebarOpen(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  useEffect(() => {
    setUkChatSeen(loadUkChatSeenMap());
  }, []);

  function markUkChatSeen(
    propertyId: number,
    at = new Date().toISOString(),
    guestAccessId: string | null = null,
  ) {
    const key = guestAccessId ? `${propertyId}:${guestAccessId}` : String(propertyId);
    setUkChatSeen((prev) => {
      const prevAt = prev[key];
      if (prevAt && messageTime(prevAt) >= messageTime(at)) return prev;
      const next = { ...prev, [key]: at };
      persistUkChatSeenMap(next);
      return next;
    });
    const markLocal = (prev: ChatMessage[]) => {
      let changed = false;
      const next = prev.map((m) => {
        if (m.property_id !== propertyId || m.sender === 'uk' || m.read_by_uk) return m;
        const sameGuest = guestAccessId
          ? m.guest_access_id === guestAccessId
          : m.guest_access_id == null;
        if (!sameGuest) return m;
        changed = true;
        return { ...m, read_by_uk: true };
      });
      return changed ? next : prev;
    };
    setAllChatMessages(markLocal);
    setChatMessages(markLocal);
    let q = supabase
      .from('chat_messages')
      .update({ read_by_uk: true })
      .eq('property_id', propertyId)
      .neq('sender', 'uk');
    q = guestAccessId
      ? q.eq('guest_access_id', guestAccessId)
      : q.is('guest_access_id', null);
    // Thenable must be observed or the PostgREST update never runs.
    void q.then(() => undefined);
  }

  async function loadChatList() {
    const allMsgs = allChatMessages;
    const byThread = new Map<string, ChatMessage[]>();
    for (const m of allMsgs) {
      const guestKey = m.guest_access_id ? String(m.guest_access_id) : 'owner';
      const key = `${m.property_id}:${guestKey}`;
      if (!byThread.has(key)) byThread.set(key, []);
      byThread.get(key)!.push(m);
    }

    const list: ChatThreadItem[] = [];
    for (const [key, msgs] of byThread) {
      if (msgs.length === 0) continue;
      const propertyId = Number(key.split(':')[0]);
      const prop = properties.find((p) => p.id === propertyId);
      if (!prop) continue;
      const guestAccessId = msgs.find((m) => m.guest_access_id)?.guest_access_id ?? null;
      const last = msgs[msgs.length - 1];
      const seenKey = guestAccessId ? `${prop.id}:${guestAccessId}` : String(prop.id);
      const seenAt = ukChatSeen[seenKey] ?? ukChatSeen[String(prop.id)];
      const unread = msgs.filter((m) => isNewOwnerMessage(m, msgs, seenAt)).length;
      const guestLabel =
        guestAccessId == null
          ? null
          : t('account.guestChatSender');
      list.push({
        key,
        property: prop,
        guestAccessId,
        guestLabel,
        lastMessage: last,
        unread,
      });
    }

    list.sort((a, b) => {
      if (a.unread > 0 && b.unread === 0) return -1;
      if (a.unread === 0 && b.unread > 0) return 1;
      const aTime = a.lastMessage ? new Date(a.lastMessage.created_at).getTime() : 0;
      const bTime = b.lastMessage ? new Date(b.lastMessage.created_at).getTime() : 0;
      return bTime - aTime;
    });

    setChatThreads(list);
    setTotalUnreadChats(list.reduce((sum, item) => sum + item.unread, 0));
  }

  const loadChatMessages = useCallback(async () => {
    if (!selectedChatThread) return;
    try {
      let q = supabase
        .from('chat_messages')
        .select('*')
        .eq('property_id', selectedChatThread.property.id)
        .order('created_at', { ascending: true })
        .limit(500);
      if (selectedChatThread.guestAccessId) {
        q = q.eq('guest_access_id', selectedChatThread.guestAccessId);
      } else {
        q = q.is('guest_access_id', null);
      }
      const { data, error } = await q;
      if (error) return;
      setChatMessages((data as ChatMessage[]) ?? []);
    } catch {}
  }, [selectedChatThread, supabase]);

  useEffect(() => {
    loadChatList();
  }, [properties, allChatMessages, ukChatSeen]); // eslint-disable-line

  useEffect(() => {
    if (!allowed) return;
    chatPollRef.current = setInterval(async () => {
      const { data: freshMsgs } = await supabase
        .from('chat_messages')
        .select('*')
        .order('created_at', { ascending: true });
      if (!freshMsgs) return;
      const msgs = freshMsgs as ChatMessage[];
      setAllChatMessages(msgs);
      const sel = selectedChatRef.current;
      if (sel) {
        const thread = msgs.filter(
          (m) =>
            m.property_id === sel.property.id &&
            (sel.guestAccessId
              ? m.guest_access_id === sel.guestAccessId
              : m.guest_access_id == null),
        );
        setChatMessages(thread);
        markUkChatSeen(sel.property.id, new Date().toISOString(), sel.guestAccessId);
      }
    }, 5000);
    return () => {
      if (chatPollRef.current) clearInterval(chatPollRef.current);
    };
  }, [allowed]); // eslint-disable-line

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages]);

  useEffect(() => {
    if (!selectedChatThread) return;
    setChatFile(null);
    markUkChatSeen(
      selectedChatThread.property.id,
      new Date().toISOString(),
      selectedChatThread.guestAccessId,
    );
    let cancelled = false;
    (async () => {
      await loadChatMessages();
      if (cancelled) return;
      markUkChatSeen(
        selectedChatThread.property.id,
        new Date().toISOString(),
        selectedChatThread.guestAccessId,
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedChatThread]); // eslint-disable-line

  async function sendUkChatReply(opts: {
    propertyId: number;
    guestAccessId: string | null;
    message: string;
    file?: File | null;
  }): Promise<ChatMessage> {
    if (!canManageCriticalAccess) {
      throw new Error(t('admin.errNoAccess'));
    }
    const msg = opts.message.trim();
    const file = opts.file ?? null;
    if (!msg && !file) {
      throw new Error(t('err.sendShort'));
    }
    if (file && file.size > MAX_CHAT_FILE_BYTES) {
      throw new Error(t('account.fileTooBig'));
    }
    markUkChatSeen(opts.propertyId, new Date().toISOString(), opts.guestAccessId);
    let photoUrl: string | null = null;
    if (file) {
      const filePath = chatFilePath(opts.propertyId, file.name);
      photoUrl = await uploadPrivateFile(supabase, CHAT_FILES_BUCKET, filePath, file);
    }
    const { data: inserted, error: insertErr } = await supabase.rpc('admin_reply_chat_message', {
      p_property_id: opts.propertyId,
      p_message: msg,
      p_guest_access_id: opts.guestAccessId,
      p_photo_url: photoUrl,
      p_file_name: file?.name ?? null,
    });
    if (insertErr) {
      const hint =
        insertErr.message?.includes('photo_url') || insertErr.message?.includes('file_name')
          ? t('err.chatFileSql')
          : insertErr.message;
      throw new Error(hint);
    }
    const row = inserted as ChatMessage;
    markUkChatSeen(opts.propertyId, row.created_at, opts.guestAccessId);
    setAllChatMessages((prev) => (prev.some((m) => m.id === row.id) ? prev : [...prev, row]));
    setChatMessages((prev) => {
      const sel = selectedChatRef.current;
      if (
        !sel ||
        sel.property.id !== opts.propertyId ||
        (sel.guestAccessId ?? null) !== (opts.guestAccessId ?? null)
      ) {
        return prev;
      }
      return prev.some((m) => m.id === row.id) ? prev : [...prev, row];
    });
    void import('@/lib/email/eventProducers')
      .then(async ({ notifyTicketNewMessage }) => {
        const { data: auth } = await supabase.auth.getUser();
        return notifyTicketNewMessage(supabase, {
          propertyId: opts.propertyId,
          messageId: row.id,
          sender: 'uk',
          senderEmail: auth.user?.email ?? null,
        });
      })
      .catch(() => undefined);
    return row;
  }

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageCriticalAccess) {
      setError(t('admin.errNoAccess'));
      return;
    }
    if (!selectedChatThread || !selectedChatProperty) return;
    const msg = chatInput.trim();
    if (!msg && !chatFile) return;
    if (chatSending) return;
    setChatSending(true);
    try {
      await sendUkChatReply({
        propertyId: selectedChatProperty.id,
        guestAccessId: selectedChatThread.guestAccessId,
        message: msg,
        file: chatFile,
      });
      setChatInput('');
      setChatFile(null);
    } catch (e: any) {
      setError(
        messageForUploadError(e, t('err.uploadType'), t('err.uploadSize')) ??
          toUserFacingMessage(e, t, { context: 'file', fallback: t('err.sendShort') }),
      );
    } finally {
      setChatSending(false);
    }
  }

  // ---------- РАСЧЁТЫ ДЛЯ ОБЗОРА ----------
  // D1: Support Fee outstanding = sum(remaining_due); overpayment stays portal credit.
  const sfDebtByProperty = useMemo(
    () =>
      supportAssessmentsLoaded
        ? indexCanonicalSupportOutstanding(supportAssessments)
        : null,
    [supportAssessments, supportAssessmentsLoaded]
  );
  const sfDebtOf = useCallback(
    (p: Property) =>
      displaySupportOutstanding({
        assessmentsLoaded: supportAssessmentsLoaded,
        assessments: supportAssessments,
        propertyId: p.id,
        portalDebt: p.debt,
      }),
    [supportAssessments, supportAssessmentsLoaded]
  );
  const totalDebt = useMemo(
    () => sumDisplaySupportOutstanding(properties, supportAssessments, supportAssessmentsLoaded),
    [properties, supportAssessments, supportAssessmentsLoaded]
  );
  const activeRequests = useMemo(
    () =>
      requests.filter(
        (r) => r.status !== 'выполнена' && r.status !== 'отклонена',
      ),
    [requests],
  );
  const newRequestsCount = useMemo(
    () => requests.filter((r) => r.status === 'новая').length,
    [requests],
  );
  const newCleaningRequestsCount = useMemo(
    () =>
      requests.filter((r) => r.status === 'новая' && r.category === 'уборка').length,
    [requests],
  );
  const totalSalary = useMemo(
    () => staff.filter((s) => s.active).reduce((sum, s) => sum + Number(s.salary_eur ?? 0), 0),
    [staff]
  );
  const staffForList = useMemo(() => {
    const isPending = (id: number) => staffActivationById[id]?.status === 'pending_activation';
    return staff.filter((s) => {
      const archived = !s.active && !isPending(s.id);
      return staffListTab === 'archive' ? archived : !archived;
    });
  }, [staff, staffActivationById, staffListTab]);
  const totalUkExpenses = useMemo(
    () =>
      ukExpenses
        .filter((e) => isExpensePublished(e) && isComplexBudgetUkExpense(e, budgetCategories))
        .reduce((sum, e) => sum + Number(e.amount ?? 0), 0),
    [ukExpenses, budgetCategories]
  );
  const pendingUkExpenses = useMemo(
    () => ukExpenses.filter((e) => !isExpensePublished(e)),
    [ukExpenses]
  );
  /** Field «Мои расходы»: expenses admin sent back for revision (own rows via RLS). */
  const returnedUkExpenses = useMemo(
    () => ukExpenses.filter((e) => isExpenseReturned(e)),
    [ukExpenses],
  );
  const currentCalendarYear = new Date().getFullYear();
  const expenseYears = useMemo(() => {
    const years = new Set<number>();
    years.add(currentCalendarYear);
    for (const e of ukExpenses) {
      const y = expenseYearOf(e.expense_date);
      if (y) years.add(y);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [ukExpenses, currentCalendarYear]);
  const expensesByYear = useMemo(() => {
    const map = new Map<number, { items: UkExpense[]; total: number; pendingTotal: number }>();
    for (const e of ukExpenses) {
      const y = expenseYearOf(e.expense_date);
      if (!y) continue;
      const cur = map.get(y) ?? { items: [], total: 0, pendingTotal: 0 };
      cur.items.push(e);
      const amount = Number(e.amount ?? 0);
      const inComplexBudget = isComplexBudgetUkExpense(e, budgetCategories);
      if (isExpensePublished(e) && inComplexBudget) cur.total += amount;
      else if (!isExpensePublished(e) && inComplexBudget) cur.pendingTotal += amount;
      map.set(y, cur);
    }
    for (const cur of map.values()) {
      cur.items.sort((a, b) => Number(isExpensePublished(a)) - Number(isExpensePublished(b)));
    }
    return map;
  }, [ukExpenses, budgetCategories]);
  const openPollsCount = useMemo(
    () => polls.filter((p) => isPollAcceptingVotes(p)).length,
    [polls]
  );
  const pendingTransfersCount = useMemo(
    () =>
      ownerTransfers.filter(
        (t) => t.status === 'ожидает' || t.status === 'pending',
      ).length,
    [ownerTransfers]
  );

  // ---------- ВСПОМОГАТЕЛЬНЫЕ ----------
  function propertyFullById(id: number) {
    const p = properties.find((x) => x.id === id);
    if (!p) return id ? `#${id}` : '—';
    const identity = formatPropertyIdentity(p, t);
    const bookLabel = formatApartmentOwnersInline(
      bookOwnersByProperty.get(id),
      t('admin.aptOwnerUnnamed'),
    );
    const owner = (bookLabel || p.owner_name || '').trim();
    return owner ? `${identity} — ${owner}` : identity;
  }

  async function confirmLeaveApartmentCard(): Promise<boolean> {
    if (!apartmentCardDirtyRef.current) return true;
    return confirm({
      title: t('common.discardChangesTitle'),
      description: t('common.discardChangesBody'),
      confirmLabel: t('common.leaveWithoutSaving'),
      cancelLabel: t('common.continueEditing'),
      tone: 'danger',
    });
  }

  async function openApartmentCard(property: Property, cardTab?: ApartmentCardTab | null) {
    if (detailProperty && detailProperty.id !== property.id) {
      const ok = await confirmLeaveApartmentCard();
      if (!ok) return;
      apartmentCardDirtyRef.current = false;
    }
    // Refresh this property's Book roster so returning from Книга is not stale.
    void loadBookOwnersRoster([property.id]);
    setDetailProperty(property);
    const params = new URLSearchParams(searchParams.toString());
    // Apartments register always owns the card via `property` (not overlay).
    params.set('section', APARTMENT_CARD_SECTION);
    params.set('property', String(property.id));
    params.delete(APARTMENT_CARD_PROPERTY_PARAM);
    const tab = parseApartmentCardTab(cardTab ?? null);
    if (tab !== 'инфо') params.set('cardTab', tab);
    else params.delete('cardTab');
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  async function openUtilityPaymentFromApartment(
    propertyId: number,
    section: 'вода' | 'электроэнергия' | 'интернет',
  ) {
    const ok = await confirmLeaveApartmentCard();
    if (!ok) return;
    apartmentCardDirtyRef.current = false;
    setDetailProperty(null);
    // Single navigation — avoid closeApartmentCard()'s replace racing this push.
    if (typeof window === 'undefined') return;
    const live = window.location.search.replace(/^\?/, '');
    const params = new URLSearchParams(live);
    params.set('section', section);
    params.set('tab', 'payments');
    params.set('property', String(propertyId));
    clearApartmentCardParams(params);
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  /** Finance summary row → open journal card for this apartment (stay on current section). */
  async function openFinanceHistoryFromApartment(
    propertyId: number,
    key: ApartmentFinanceSectionKey,
  ) {
    const property =
      detailProperty?.id === propertyId
        ? detailProperty
        : properties.find((p) => p.id === propertyId) ?? null;
    if (!property) return;
    const ok = await confirmLeaveApartmentCard();
    if (!ok) return;
    apartmentCardDirtyRef.current = false;
    setDetailProperty(null);
    // Drop apartment-card overlay params only — do not jump into module History.
    if (typeof window !== 'undefined') {
      const live = window.location.search.replace(/^\?/, '');
      const params = new URLSearchParams(live);
      clearApartmentCardParams(params);
      const qs = params.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      window.history.replaceState(window.history.state, '', url);
    }
    setAptFinanceHistoryShell({ property, key });
  }

  async function closeApartmentCard() {
    const ok = await confirmLeaveApartmentCard();
    if (!ok) return;
    apartmentCardDirtyRef.current = false;
    const live =
      typeof window !== 'undefined'
        ? window.location.search.replace(/^\?/, '')
        : searchParams.toString();
    const params = new URLSearchParams(live);
    const overlay = isApartmentCardOverlayOpen(params);
    if (overlay) {
      // Stay on the current module; only drop card params.
      // history.replaceState only — router.replace races and can wipe a
      // subsequent Link open (same pattern as water meter/finance shells).
      params.delete(APARTMENT_CARD_PROPERTY_PARAM);
      params.delete('cardTab');
      const qs = params.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (typeof window !== 'undefined') {
        window.history.replaceState(window.history.state, '', url);
      }
      setDetailProperty(null);
      return;
    }
    setDetailProperty(null);
    const ret = params.get('return');
    if (ret) {
      router.replace(`${pathname}?${ret}`, { scroll: false });
      return;
    }
    params.delete('property');
    clearApartmentCardParams(params);
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  function syncApartmentCardTab(tab: ApartmentCardTab) {
    if (!detailProperty) return;
    const live =
      typeof window !== 'undefined'
        ? window.location.search.replace(/^\?/, '')
        : searchParams.toString();
    const params = new URLSearchParams(live);
    const overlay = isApartmentCardOverlayOpen(params) || activeMenu !== APARTMENT_CARD_SECTION;
    if (overlay) {
      params.set(APARTMENT_CARD_PROPERTY_PARAM, String(detailProperty.id));
      if (tab !== 'инфо') params.set('cardTab', tab);
      else params.delete('cardTab');
      const qs = params.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (typeof window !== 'undefined') {
        window.history.replaceState(window.history.state, '', url);
      }
      setApartmentCardUrlTab(tab);
      return;
    }
    params.set('section', APARTMENT_CARD_SECTION);
    params.set('property', String(detailProperty.id));
    params.delete(APARTMENT_CARD_PROPERTY_PARAM);
    if (tab !== 'инфо') params.set('cardTab', tab);
    else params.delete('cardTab');
    const qs = params.toString();
    setApartmentCardUrlTab(tab);
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  // Dirty + URL property mismatch (identity link while guest/pet form dirty): confirm or revert.
  useEffect(() => {
    if (!allowed || !authReady) return;
    if (!detailProperty || !apartmentCardDirtyRef.current) return;
    const pid = parseApartmentCardPropertyId(searchParams, activeMenu);
    if (!pid || pid === detailProperty.id) return;
    const match = properties.find((p) => p.id === pid) ?? null;
    if (!match) return;
    let cancelled = false;
    void (async () => {
      const ok = await confirmLeaveApartmentCard();
      if (cancelled) return;
      if (!ok) {
        const live =
          typeof window !== 'undefined'
            ? window.location.search.replace(/^\?/, '')
            : searchParams.toString();
        const params = new URLSearchParams(live);
        if (isApartmentCardOverlayOpen(params) || activeMenu !== APARTMENT_CARD_SECTION) {
          params.set(APARTMENT_CARD_PROPERTY_PARAM, String(detailProperty.id));
        } else {
          params.set('section', APARTMENT_CARD_SECTION);
          params.set('property', String(detailProperty.id));
          params.delete(APARTMENT_CARD_PROPERTY_PARAM);
        }
        const qs = params.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        return;
      }
      apartmentCardDirtyRef.current = false;
      setDetailProperty(match);
    })();
    return () => {
      cancelled = true;
    };
  }, [
    allowed,
    authReady,
    activeMenu,
    detailProperty,
    properties,
    searchParams,
    pathname,
    router,
  ]);

  function guestsForProperty(propId: number) {
    return allGuests.filter((g) => g.property_id === propId);
  }

  function petsForProperty(propId: number) {
    return allPets.filter((p) => p.property_id === propId);
  }

  function requestsForProperty(propId: number) {
    return requests.filter((r) => r.property_id === propId);
  }

  function metersForProperty(propId: number) {
    return meterReadings.filter((m) => m.property_id === propId);
  }

  /** Owner↔UK thread only (guest threads stay in the main Chat section). */
  function chatForProperty(propId: number) {
    return allChatMessages.filter((m) => m.property_id === propId && m.guest_access_id == null);
  }

  function occupancyLabel(status: string | null) {
    switch (status) {
      case 'owner': return labelOccupancy('owner', t);
      case 'standby': return labelOccupancy('standby', t);
      case 'rented': return labelOccupancy('rented', t);
      default: return labelOccupancy('owner', t);
    }
  }

  function occupancyColor(status: string | null) {
    switch (status) {
      case 'owner': return 'text-accent';
      case 'standby': return 'text-warning';
      case 'rented': return 'text-accent';
      default: return 'text-accent';
    }
  }

  function occupancyPeriodForProperty(p: Property): string | null {
    return formatOccupancyPeriod({
      from: p.occupant_from,
      until: p.occupant_until,
      formatDate: (iso) => formatOwnerDate(iso, dateLocale),
      openEndedLabel: t('account.occUntilUnknown'),
    });
  }

  async function exportRegistry(format: 'csv' | 'pdf') {
    // Full-complex export: always re-read active Book from the server.
    // Never use UI section/block/search filters or the current table page.
    if (!canManageCriticalAccess && !canReadPropertyDirectory) {
      setError(t('admin.errNoAccess'));
      return;
    }
    if (registryExportBusy) return;
    setRegistryExportBusy(format);
    setError(null);
    try {
      const pageSize = 500;
      const loaded: Property[] = [];
      for (let from = 0; ; from += pageSize) {
        const { data, error: fetchErr } = await supabase
          .from('properties')
          .select('*')
          .is('archived_at', null)
          .order('id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (fetchErr) throw fetchErr;
        const chunk = (data as Property[]) ?? [];
        loaded.push(...chunk);
        if (chunk.length < pageSize) break;
      }
      const rows = sortRegistryExportProperties(activeRegistryExportProperties(loaded));
      if (rows.length === 0) {
        setError(t('admin.bookEmpty'));
        return;
      }
      // Owners for export: fetch roster for every apartment (do not rely on UI state).
      const ownersMap = new Map<number, ApartmentBookOwnerRow[]>();
      {
        const allRows: ApartmentBookOwnerRow[] = [];
        const ids = rows.map((p) => p.id);
        const chunkSize = 25;
        for (let i = 0; i < ids.length; i += chunkSize) {
          const chunk = ids.slice(i, i + chunkSize);
          const chunkResults = await Promise.all(
            chunk.map(async (propertyId) => {
              const { data, error: rpcErr } = await supabase.rpc('ownership_change_book_owners_json', {
                p_property_id: propertyId,
              });
              if (rpcErr) throw rpcErr;
              return parseApartmentBookOwnerRows(
                Array.isArray(data)
                  ? data.map((o) => ({ ...(o as object), property_id: propertyId }))
                  : [],
              );
            }),
          );
          for (const part of chunkResults) allRows.push(...part);
        }
        for (const propertyId of ids) {
          ownersMap.set(
            propertyId,
            allRows.filter((r) => r.property_id === propertyId),
          );
        }
      }

      const headers = [
        t('admin.bookSection'),
        t('admin.bookBlock'),
        t('form.colApt'),
        t('form.colFloor'),
        t('form.colArea'),
        t('form.colOwner'),
        t('registry.colOccupant'),
        t('registry.occupantKind'),
        t('registry.colPeople'),
        t('registry.household'),
        t('registry.colDogs'),
      ];
      const unnamed = t('admin.aptOwnerUnnamed');
      const data = rows.map((p) => {
        const guests = guestsForProperty(p.id);
        const pets = petsForProperty(p.id);
        const kind = normalizeOccupantKind(p.occupant_kind);
        const ownersLabel =
          formatApartmentOwnersForRegistryExport(ownersMap.get(p.id), unnamed, locale) ||
          p.owner_name ||
          '';
        const occupantInline =
          formatApartmentOwnersInline(ownersMap.get(p.id), unnamed) ||
          p.owner_name ||
          '';
        const occupant =
          kind === 'owner'
            ? occupantInline
            : (p.occupant_name || occupantInline || '');
        return [
          String(p.section_code ?? ''),
          String(p.block_code ?? ''),
          String(p.apartment_number ?? ''),
          String(p.floor ?? ''),
          p.area_sqm != null ? String(p.area_sqm) : '',
          ownersLabel,
          occupant,
          labelOccupantKind(kind, t),
          String(householdPeople(guests).length),
          householdNames(guests),
          dogChips(pets) || (p.pet_info ?? ''),
        ];
      });
      const stamp = new Date().toISOString().slice(0, 10);
      const sections = [...new Set(rows.map((p) => String(p.section_code ?? '').trim()).filter(Boolean))];
      if (format === 'csv') {
        downloadCsv(`kniga-zues-${stamp}.csv`, [headers, ...data]);
        return;
      }
      const logoDataUrl = await complexBranding.getLogoDataUrl();
      const pdfMeta = {
        title: t('registry.book'),
        generated: `${t('admin.pdfGenerated')}: ${formatOwnerDateTime(new Date().toISOString(), locale)}`,
        hint: t('registry.exportHint'),
        headers,
        rowCountNote: `${rows.length} · ${sections.join('/')}`,
        brand: {
          complexName: complexBranding.complexName.trim() || '—',
          logoSrc: logoDataUrl,
        },
      };
      const htmlChunks = await buildFittedRegistryPdfHtmlPages({
        rows: data,
        initialRowsPerPage: 48,
        buildPageHtml: (slice, pageIndex, pageCountHint) =>
          buildRegistryPdfPageHtml(pdfMeta, slice, pageIndex, pageCountHint),
      });
      await downloadHtmlAsPdf(`kniga-zues-${stamp}.pdf`, htmlChunks[0] ?? '', { htmlChunks });
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setRegistryExportBusy(null);
    }
  }

  // ---------- ФИЛЬТРАЦИЯ КВАРТИР ----------
  const uniqueFloors = useMemo(() => {
    const floors = new Set<number>();
    properties.forEach((p) => { if (p.floor != null) floors.add(Number(p.floor)); });
    return Array.from(floors).sort((a, b) => a - b);
  }, [properties]);

  const aptSectionOptions = useMemo(
    () => listSupportFeeSectionsFromProperties(properties),
    [properties],
  );
  const aptBlockOptions = useMemo(
    () => listBlocksFromProperties(properties, aptSectionFilter),
    [properties, aptSectionFilter],
  );

  /**
   * Apartment-row registers (finance/utilities): show ALL Book owners in the Owner cell,
   * not the single properties.owner_name mirror. Actor-specific fields stay untouched.
   */
  const propertiesForApartmentRegisters = useMemo(() => {
    if (bookOwnersLoadState !== 'ready') return properties;
    const unnamed = t('admin.aptOwnerUnnamed');
    return properties.map((p) => {
      const owners = bookOwnersByProperty.get(p.id);
      const label = formatApartmentOwnersMultiline(owners, unnamed);
      if (!label) return p;
      return { ...p, owner_name: label };
    });
  }, [properties, bookOwnersByProperty, bookOwnersLoadState, t]);

  const filteredProperties = useMemo(() => {
    let result = [...properties];

    // Поиск — № / секция / собственник сразу; проживающие (фамилия) и клички — с 4-го символа
    if (aptSearch.trim()) {
      const residentsPetsByProp = new Map<number, string>();
      if (!isEngineerRole) {
        for (const g of allGuests) {
          const parts = [g.last_name, g.first_name, `${g.first_name} ${g.last_name}`]
            .map((x) => String(x ?? '').trim())
            .filter(Boolean);
          if (parts.length === 0) continue;
          residentsPetsByProp.set(
            g.property_id,
            `${residentsPetsByProp.get(g.property_id) ?? ''} ${parts.join(' ')}`,
          );
        }
        for (const pet of allPets) {
          // Nickname first; chip/species help staff who remember those instead.
          const blob = [pet.name, pet.species, pet.chip_no].filter(Boolean).join(' ').trim();
          if (!blob) continue;
          residentsPetsByProp.set(
            pet.property_id,
            `${residentsPetsByProp.get(pet.property_id) ?? ''} ${blob}`,
          );
        }
      }
      const searchable = result.map((p) => ({
        ...p,
        book_owners_search: isEngineerRole
          ? ''
          : apartmentBookOwnersSearchBlob(bookOwnersByProperty.get(p.id)),
        residents_pets_search: isEngineerRole
          ? ''
          : [
              residentsPetsByProp.get(p.id) ?? '',
              p.occupant_name ?? '',
              p.pet_info ?? '',
            ]
              .filter(Boolean)
              .join(' '),
        ...(isEngineerRole
          ? { owner_name: null, owner_email: null, owner_phone: null }
          : {}),
      }));
      result = rankPropertySearch(searchable, aptSearch).map((hit) => {
        const {
          book_owners_search: _ownersBlob,
          residents_pets_search: _residentsBlob,
          ...rest
        } = hit.property as Property & {
          book_owners_search?: string;
          residents_pets_search?: string;
        };
        return rest as Property;
      });
    }

    if (aptSectionFilter.trim()) {
      const s = aptSectionFilter.trim();
      result = result.filter((p) => String(p.section_code ?? '').trim() === s);
    }
    if (aptBlockFilter.trim()) {
      const b = aptBlockFilter.trim();
      result = result.filter((p) => String(p.block_code ?? '').trim() === b);
    }

    // Этаж
    if (aptFloorFilter !== '') {
      result = result.filter((p) => String(p.floor) === aptFloorFilter);
    }

    // Статус
    if (aptStatusFilter !== '') {
      result = result.filter((p) => listingStatus(p.status) === aptStatusFilter);
    }

    // Режим проживания
    if (aptOccupancyFilter !== '') {
      result = result.filter((p) => (p.occupancy_status ?? 'owner') === aptOccupancyFilter);
    }

    // Тип собственника
    if (aptOwnerTypeFilter !== '') {
      result = result.filter((p) => p.owner_type === aptOwnerTypeFilter);
    }

    // Долг (D1 remaining_due when assessments loaded)
    if (aptDebtFilter !== '') {
      const debtOf = (p: Property) =>
        sfDebtByProperty
          ? (sfDebtByProperty.get(p.id) ?? 0)
          : Math.max(0, Number(p.debt ?? 0));
      switch (aptDebtFilter) {
        case 'has_debt':
          result = result.filter((p) => debtOf(p) > 0);
          break;
        case 'no_debt':
          result = result.filter((p) => debtOf(p) <= 0);
          break;
        case 'debt_50':
          result = result.filter((p) => debtOf(p) >= 50);
          break;
        case 'debt_100':
          result = result.filter((p) => debtOf(p) >= 100);
          break;
      }
    }

    // Жильцы
    if (aptGuestsFilter !== '') {
      const propsWithGuests = new Set(allGuests.map((g) => g.property_id));
      if (aptGuestsFilter === 'has_guests') {
        result = result.filter((p) => propsWithGuests.has(p.id));
      } else {
        result = result.filter((p) => !propsWithGuests.has(p.id));
      }
    }

    // Питомцы
    if (aptPetsFilter !== '') {
      const propsWithPets = new Set(allPets.map((x) => x.property_id));
      if (aptPetsFilter === 'has_pets') {
        result = result.filter((p) => (p.pet_info && p.pet_info.trim() !== '') || propsWithPets.has(p.id));
      } else {
        result = result.filter((p) => (!p.pet_info || p.pet_info.trim() === '') && !propsWithPets.has(p.id));
      }
    }

    // Сортировка
    switch (aptSort) {
      case 'section_apartment':
        result.sort((a, b) => {
          const s = compareSupportFeeSectionCodes(String(a.section_code ?? ''), String(b.section_code ?? ''));
          if (s !== 0) return s;
          const blk = compareSupportFeeSectionCodes(String(a.block_code ?? ''), String(b.block_code ?? ''));
          if (blk !== 0) return blk;
          return compareApartmentNumbers(a.apartment_number, b.apartment_number);
        });
        break;
      case 'apartment_number_asc':
        result.sort((a, b) => Number(a.apartment_number) - Number(b.apartment_number));
        break;
      case 'apartment_number_desc':
        result.sort((a, b) => Number(b.apartment_number) - Number(a.apartment_number));
        break;
      case 'debt_desc':
        result.sort((a, b) => {
          const da = sfDebtByProperty ? (sfDebtByProperty.get(a.id) ?? 0) : Number(a.debt ?? 0);
          const db = sfDebtByProperty ? (sfDebtByProperty.get(b.id) ?? 0) : Number(b.debt ?? 0);
          return db - da;
        });
        break;
      case 'debt_asc':
        result.sort((a, b) => {
          const da = sfDebtByProperty ? (sfDebtByProperty.get(a.id) ?? 0) : Number(a.debt ?? 0);
          const db = sfDebtByProperty ? (sfDebtByProperty.get(b.id) ?? 0) : Number(b.debt ?? 0);
          return da - db;
        });
        break;
      case 'area_desc':
        result.sort((a, b) => Number(b.area_sqm ?? 0) - Number(a.area_sqm ?? 0));
        break;
      case 'area_asc':
        result.sort((a, b) => Number(a.area_sqm ?? 0) - Number(b.area_sqm ?? 0));
        break;
      case 'owner_asc':
        result.sort((a, b) => {
          const an = apartmentBookOwnersSearchBlob(bookOwnersByProperty.get(a.id)) || String(a.owner_name ?? '');
          const bn = apartmentBookOwnersSearchBlob(bookOwnersByProperty.get(b.id)) || String(b.owner_name ?? '');
          return an.localeCompare(bn);
        });
        break;
      case 'pets_first': {
        const propsWithPets = new Set(allPets.map((x) => x.property_id));
        const hasPets = (p: Property) =>
          propsWithPets.has(p.id) || Boolean(p.pet_info && p.pet_info.trim());
        result.sort((a, b) => {
          const ap = hasPets(a) ? 0 : 1;
          const bp = hasPets(b) ? 0 : 1;
          if (ap !== bp) return ap - bp;
          const s = compareSupportFeeSectionCodes(String(a.section_code ?? ''), String(b.section_code ?? ''));
          if (s !== 0) return s;
          const blk = compareSupportFeeSectionCodes(String(a.block_code ?? ''), String(b.block_code ?? ''));
          if (blk !== 0) return blk;
          return compareApartmentNumbers(a.apartment_number, b.apartment_number);
        });
        break;
      }
    }

    return result;
  }, [properties, bookOwnersByProperty, aptSearch, aptSectionFilter, aptBlockFilter, aptFloorFilter, aptStatusFilter, aptOccupancyFilter,
      aptOwnerTypeFilter, aptDebtFilter, aptGuestsFilter, aptPetsFilter, aptSort, allGuests, allPets,
      sfDebtByProperty]);

  function renderApartmentOwnersListCell(p: Property, opts?: { compact?: boolean }) {
    if (bookOwnersLoadState === 'error') {
      return (
        <div className="text-xs text-danger break-words">
          {bookOwnersLoadError || t('admin.aptOwnersLoadError')}
        </div>
      );
    }
    if (bookOwnersLoadState === 'loading' || bookOwnersLoadState === 'idle') {
      return <div className="text-xs text-muted">…</div>;
    }
    const owners = bookOwnersByProperty.get(p.id) ?? [];
    const official = apartmentBookOwnersAreOfficial(
      p as Property & {
        book_card_approved_at?: string | null;
        book_card_legacy_access?: boolean | null;
      },
    );
    if (owners.length === 0) {
      return <div className="text-secondary">{t('admin.aptOwnersEmpty')}</div>;
    }
    return (
      <div className="space-y-1">
        {!official ? (
          canManageCriticalAccess ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openBookForProperty(p);
              }}
              className="block w-full text-left text-[11px] font-medium leading-snug text-warning underline decoration-warning/50 underline-offset-2 hover:text-warning/90"
            >
              {t('admin.aptOwnersDraftHint')} →
            </button>
          ) : (
            <div className="text-[11px] text-warning leading-snug">{t('admin.aptOwnersDraftHint')}</div>
          )
        ) : null}
        {owners.map((o) => {
          const name = apartmentBookOwnerDisplayName(o, t('admin.aptOwnerUnnamed'));
          const share = apartmentBookOwnerShareLabel(o, locale);
          const mail = String(o.email ?? '').trim();
          return (
            <div key={o.id} className="min-w-0">
              <div className="break-words text-foreground">
                {name}
                {share ? ` · ${share} %` : ''}
              </div>
              {!opts?.compact && mail ? (
                <div className="text-xs text-muted break-words">{mail}</div>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }

  // ---------- ФИЛЬТРАЦИЯ ЗАЯВОК ----------
  const filteredRequests = useMemo(() => {
    let result = [...requests];

    if (reqStatusFilter !== '') {
      result = result.filter((r) => r.status === reqStatusFilter);
    }
    if (reqCategoryFilter !== '') {
      result = result.filter((r) => r.category === reqCategoryFilter);
    }
    if (reqPriorityFilter !== '') {
      result = result.filter((r) => normalizePriority(r.priority) === reqPriorityFilter);
    }
    if (reqAptFilter !== '') {
      result = result.filter((r) => String(r.property_id) === reqAptFilter);
    }
    if (reqSearch.trim()) {
      const q = reqSearch.trim().toLowerCase();
      result = result.filter((r) =>
        String(r.subject ?? '').toLowerCase().includes(q) ||
        String(r.description ?? '').toLowerCase().includes(q) ||
        String(r.owner_name ?? '').toLowerCase().includes(q)
      );
    }

    return result;
  }, [requests, reqStatusFilter, reqCategoryFilter, reqPriorityFilter, reqAptFilter, reqSearch]);

  // ---------- CRUD ----------
  /** Object data is edited only in the Property Book — open that card by property id. */
  function openBookForProperty(p: Property) {
    void (async () => {
      const returnKind =
        detailProperty && detailProperty.id === p.id ? 'apartment-card' : 'apartments-list';
      if (detailProperty) {
        const ok = await confirmLeaveApartmentCard();
        if (!ok) return;
        apartmentCardDirtyRef.current = false;
        setDetailProperty(null);
      }
      setShowPropForm(false);
      setEditingProp(null);
      setBookReturn({ kind: returnKind, propertyId: p.id });
      setBookFocusPropertyId(p.id);
      setBookFocusToken((n) => n + 1);
      navigateAdminSection('книга');
    })();
  }

  function handleBookDeepLinkCardClose() {
    const ret = bookReturn;
    setBookReturn(null);
    setBookFocusPropertyId('');
    if (!ret) {
      return;
    }
    // Legacy path: UA used to navigate into Book; overlay mode no longer sets this.
    if (ret.kind === 'user-activation') {
      navigateAdminSection('активация');
      return;
    }
    if (ret.kind === 'apartment-card') {
      const prop = properties.find((x) => x.id === ret.propertyId);
      if (prop) {
        void openApartmentCard(prop, 'инфо');
        return;
      }
    }
    navigateAdminSection('квартиры');
  }

  function openUaBookOverlay(propertyId: number) {
    if (!Number.isFinite(propertyId) || propertyId <= 0) return;
    setUaBookOverlayPropertyId(propertyId);
    setUaBookOverlayToken((n) => n + 1);
  }

  function closeUaBookOverlay() {
    setUaBookOverlayPropertyId('');
    setUaBookClosedToken((n) => n + 1);
  }

  function startEditProp(p: Property) {
    // Do not open a separate apartments object form — Book is the only edit path.
    openBookForProperty(p);
  }

  function startNewProp() {
    if (!canManageCriticalAccess) {
      setError(t('err.onlyActiveAdminAptAdd'));
      return;
    }
    setEditingProp(null);
    setPropForm({
      apartment_number: '', floor: '', area_sqm: '', owner_name: '', owner_email: '',
      owner_phone: '', owner_type: 'физическое лицо', company_name: '', status: 'в собственности',
      occupancy_status: 'owner',
      occupant_kind: 'owner', occupant_name: '', occupant_phone: '', occupant_email: '', occupant_until: '',
      pet_info: '',
    });
    setShowPropForm(true);
  }

  async function handleSaveProp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!editingProp && !canManageCriticalAccess) {
      setError(t('err.onlyActiveAdminAptAdd'));
      return;
    }
    // PB-1.7: ownership fields (owner_*) are mutated only via Property Book RPCs.
    const payload = {
      apartment_number: propForm.apartment_number.trim(),
      floor: Number(propForm.floor) || null,
      area_sqm: Number(propForm.area_sqm) || null,
      status: propForm.status,
      occupancy_status: propForm.occupancy_status,
      occupant_kind: propForm.occupant_kind,
      occupant_name: propForm.occupant_name.trim() || null,
      occupant_phone: propForm.occupant_phone.trim() || null,
      occupant_email: propForm.occupant_email.trim() || null,
      occupant_until: propForm.occupant_until || null,
      pet_info: propForm.pet_info.trim() || null,
    };
    try {
      if (editingProp) {
        const { error: updErr } = await supabase.from('properties').update(payload).eq('id', editingProp.id);
        if (updErr) throw updErr;
      } else {
        const { error: insErr } = await supabase.from('properties').insert(payload);
        if (insErr) throw insErr;
      }
      setShowPropForm(false);
      await loadAll();
    } catch (e: any) {
      const msg = e?.message ?? t('err.save');
      setError(
        msg.includes('occupant_kind') || msg.includes('occupant_name')
          ? t('err.registrySql')
          : msg,
      );
    }
  }

  async function handleDeleteProp(id: number) {
    if (!canManageCriticalAccess) {
      setError(t('err.onlyActiveAdminAptDelete'));
      return;
    }
    const ok = await confirm({
      title: t('common.confirmAction'),
      description: t('confirm.retireApt'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const { data: inspect, error: inspErr } = await supabase.rpc('admin_property_lifecycle_inspect', {
        p_property_id: id,
      });
      if (inspErr) throw inspErr;
      const inspectPayload = inspect as {
        already_archived?: boolean;
        must_archive?: boolean;
        can_delete?: boolean;
        blockers?: Array<{ code?: string; count?: number }>;
      } | null;
      if (inspectPayload?.already_archived) {
        setError(t('admin.aptAlreadyArchived'));
        return;
      }
      const { data, error } = await supabase.rpc('admin_retire_property', {
        p_property_id: id,
      });
      if (error) throw error;
      const result = data as {
        action?: string;
        blockers?: Array<{ code?: string; count?: number }>;
      } | null;
      await loadAll();
      if (result?.action === 'deleted') {
        setError(null);
        setDetailProperty(null);
      } else if (result?.action === 'archived') {
        const reasons = (result.blockers ?? inspectPayload?.blockers ?? [])
          .map((b) => `${b.code ?? '?'}${b.count != null ? ` (${b.count})` : ''}`)
          .join(', ');
        setError(t('admin.aptRetiredArchived', { reasons: reasons || '—' }));
        setDetailProperty(null);
      }
    } catch (e: any) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.aptRetireFailed') }));
    }
  }

  function closeElectricityCorrection() {
    setElCorrectPairKey(null);
    setElCorrectDay('');
    setElCorrectNight('');
    setElCorrectReason('');
    setElCorrectConfirm(false);
    setElCorrectBusy(false);
    setElCorrectCharge(null);
  }

  async function openElectricityCorrection(pair: ElectricityPair) {
    if (pair.day_reading_id == null || pair.night_reading_id == null) return;
    setError(null);
    setElCorrectPairKey(pair.key);
    setElCorrectDay(pair.day != null ? String(pair.day) : '');
    setElCorrectNight(pair.night != null ? String(pair.night) : '');
    setElCorrectReason('');
    setElCorrectConfirm(false);
    setElCorrectCharge(null);
    elCorrectKeyRef.current = crypto.randomUUID();
    const { data, error: qErr } = await supabase
      .from('electricity_charges')
      .select(
        'id, day_reading_id, night_reading_id, previous_day, previous_night, day_tariff_eur_per_kwh, night_tariff_eur_per_kwh, total_amount_eur',
      )
      .eq('day_reading_id', pair.day_reading_id)
      .eq('night_reading_id', pair.night_reading_id)
      .maybeSingle();
    if (qErr && !isMissingRelation(qErr, 'electricity_charges')) {
      setError(toUserFacingMessage(qErr, t, { fallback: t('admin.errGeneric') }));
      return;
    }
    const charge = (data as ElectricityChargeCorrectionRef | null) ?? null;
    if (!canCorrectElectricityReading(staffRole, staffActive, !!charge)) {
      closeElectricityCorrection();
      setError(t('admin.errNoAccess'));
      return;
    }
    setElCorrectCharge(charge);
  }

  async function handleCorrectElectricityReading() {
    if (!elCorrectPairKey) return;
    const day = Number(String(elCorrectDay).replace(',', '.'));
    const night = Number(String(elCorrectNight).replace(',', '.'));
    if (!Number.isFinite(day) || !Number.isFinite(night) || day < 0 || night < 0) {
      setError(t('account.utilNeedNumber'));
      return;
    }
    if (!elCorrectConfirm || !elCorrectReason.trim()) {
      setError(t('admin.errCorrectionReason'));
      return;
    }
    const hasCharge = !!elCorrectCharge;
    if (!canCorrectElectricityReading(staffRole, staffActive, hasCharge)) {
      setError(t('admin.errNoAccess'));
      return;
    }
    const selectedId = elMeterPropertyId || (properties[0] ? String(properties[0].id) : '');
    const pairs = pairElectricityReadings(
      meterReadings.filter((m) => String(m.property_id) === selectedId),
      electricityMeters,
    );
    const pair = pairs.find((p) => p.key === elCorrectPairKey) ?? null;
    if (!pair?.day_reading_id || !pair.night_reading_id) {
      setError(t('admin.errCorrectionNotActive'));
      return;
    }
    setElCorrectBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('correct_electricity_reading', {
        p_day_reading_id: pair.day_reading_id,
        p_night_reading_id: pair.night_reading_id,
        p_corrected_day: Number(day.toFixed(3)),
        p_corrected_night: Number(night.toFixed(3)),
        p_reason: elCorrectReason.trim(),
        p_idempotency_key: elCorrectKeyRef.current,
      });
      if (rpcErr) {
        setError(t(mapAdminRpcError(rpcErr.message)));
        return;
      }
      elCorrectKeyRef.current = crypto.randomUUID();
      closeElectricityCorrection();
      await loadAll();
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setElCorrectBusy(false);
    }
  }

  async function handleSaveMeter(e: React.FormEvent) {
    e.preventDefault();
    setElSubmitError(null);
    if (!canSubmitElectricityStaff(staffRole, staffActive)) {
      setElSubmitError(t('admin.errNoAccess'));
      return;
    }
    if (elSubmitBusy) return;
    const propertyId = Number(meterForm.property_id);
    if (!Number.isFinite(propertyId) || propertyId <= 0) {
      setElSubmitError(t('form.pickApt'));
      return;
    }
    const activeForProp = electricityMeters.filter(
      (m) => Number(m.property_id) === propertyId && !m.retired_at,
    );
    if (activeForProp.length === 0) {
      setElSubmitError(t('admin.elReadingsNoMeterExplain'));
      return;
    }
    const resolvedMeterId =
      (elSubmitMeterId || elRowSubmit?.meterId || '').trim() ||
      (activeForProp.length === 1 ? activeForProp[0]?.id ?? '' : '');
    if (electricitySubmitMeterAmbiguous(activeForProp, resolvedMeterId)) {
      setElSubmitError(t('admin.elReadingsNeedMeter'));
      return;
    }
    const day = Number(String(meterForm.day).replace(',', '.'));
    const night = Number(String(meterForm.night).replace(',', '.'));
    if (!Number.isFinite(day) || !Number.isFinite(night)) {
      setElSubmitError(t('account.utilNeedNumber'));
      return;
    }
    if (!meterIdempotencyRef.current) {
      meterIdempotencyRef.current = crypto.randomUUID();
    }
    setElSubmitBusy(true);
    try {
      const rpcArgs: {
        p_property_id: number;
        p_day_reading: number;
        p_night_reading: number;
        p_reading_date: string;
        p_idempotency_key: string;
        p_meter_id?: string;
      } = {
        p_property_id: propertyId,
        p_day_reading: Number(day.toFixed(3)),
        p_night_reading: Number(night.toFixed(3)),
        p_reading_date: meterForm.reading_date,
        p_idempotency_key: meterIdempotencyRef.current,
      };
      if (resolvedMeterId) {
        rpcArgs.p_meter_id = resolvedMeterId;
      }
      const { data, error } = await supabase.rpc('submit_electricity_reading', rpcArgs);
      if (error) {
        const key = mapSubmitElectricityError(error.message);
        const map = {
          lower: t('account.utilErrLower'),
          datePrev: t('account.utilErrDatePrev'),
          future: t('account.utilErrFuture'),
          conflict: t('account.utilErrConflict'),
          disabled: t('account.elErrDisabled'),
          staffOnly: t('account.elStaffOnly'),
          noMeter: t('account.elErrNoMeter'),
          meterRequired: t('admin.elReadingsNeedMeter'),
          meterNotOnProperty: t('admin.elReadingsMeterNotOnProperty'),
          generic: toUserFacingMessage(error, t, { fallback: t('account.utilErrGeneric') }),
        } as const;
        throw new Error(map[key]);
      }
      const submitted = Array.isArray(data) ? data[0] : null;
      setElReadingNotice(submitted && submitted.charge_created === false ? t('admin.elPendingNotice') : null);
      setShowMeterForm(false);
      setElReadingsShell('none');
      setElRowSubmit(null);
      const submittedPropertyId = propertyId;
      const submittedReadingDate = meterForm.reading_date;
      setMeterForm({
        property_id: '',
        day: '',
        night: '',
        reading_date: todayIsoDate(),
      });
      setElSubmitMeterId('');
      meterIdempotencyRef.current = null;
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        params.delete('erForm');
        params.delete('property');
        const qs = params.toString();
        window.history.replaceState(window.history.state, '', qs ? `${pathname}?${qs}` : pathname);
      }
      if (submittedPropertyId > 0) {
        void import('@/lib/email/eventProducers')
          .then(({ notifyPropertyOwnersEvent }) =>
            notifyPropertyOwnersEvent(supabase, {
              eventKey: 'meters_reading_accepted',
              propertyId: submittedPropertyId,
              entityId: `el_read:${submittedPropertyId}:${submittedReadingDate}`,
              payload: { utility: 'electricity', reading_date: submittedReadingDate },
            })
          )
          .catch(() => undefined);
      }
      await loadAll();
      setElReadingsRefreshSignal((n) => n + 1);
    } catch (e: unknown) {
      if (process.env.NODE_ENV !== 'production') console.error(e);
      const msg = e instanceof Error ? e.message : null;
      setElSubmitError(
        msg && msg.trim()
          ? msg
          : toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }),
      );
    } finally {
      setElSubmitBusy(false);
    }
  }

  async function handleAssignElectricityMeter(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageElectricityMeter(staffRole, staffActive)) {
      setError(t('admin.errNoAccess'));
      return;
    }
    const propertyId = Number(elMeterPropertyId || meterAptFilter);
    if (!Number.isFinite(propertyId) || propertyId <= 0) {
      setError(t('form.pickApt'));
      return;
    }
    const day = Number(String(elInitialDay).replace(',', '.'));
    const night = Number(String(elInitialNight).replace(',', '.'));
    if (!elMeterNumber.trim() || !Number.isFinite(day) || !Number.isFinite(night) || day < 0 || night < 0) {
      setError(t('account.utilNeedNumber'));
      return;
    }
    setElMeterBusy(true);
    setError(null);
    try {
      const { error } = await supabase.rpc('admin_confirm_electricity_opening' as never, {
        p_property_id: propertyId,
        p_meter_number: elMeterNumber.trim(),
        p_initial_day_reading: Number(day.toFixed(3)),
        p_initial_night_reading: Number(night.toFixed(3)),
        p_installed_at: elInstalledAt,
      } as never);
      if (error) throw new Error(t(mapAdminRpcError(error.message)));
      setShowElAssign(false);
      setElMeterNumber('');
      setElInitialDay('');
      setElInitialNight('');
      await loadAll();
    } catch (err: any) {
      setError(toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setElMeterBusy(false);
    }
  }

  async function handleReplaceElectricityMeter(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageElectricityMeter(staffRole, staffActive)) {
      setError(t('admin.errNoAccess'));
      return;
    }
    const propertyId = Number(elMeterPropertyId || meterAptFilter);
    if (!Number.isFinite(propertyId) || propertyId <= 0) {
      setError(t('form.pickApt'));
      return;
    }
    const day = Number(String(elReplaceDay).replace(',', '.'));
    const night = Number(String(elReplaceNight).replace(',', '.'));
    if (!elReplaceNumber.trim() || !elReplaceReason.trim() || !Number.isFinite(day) || !Number.isFinite(night) || day < 0 || night < 0) {
      setError(t('account.utilNeedNumber'));
      return;
    }
    setElMeterBusy(true);
    setError(null);
    try {
      const { error } = await supabase.rpc('replace_electricity_meter', {
        p_property_id: propertyId,
        p_new_meter_number: elReplaceNumber.trim(),
        p_initial_day_reading: Number(day.toFixed(3)),
        p_initial_night_reading: Number(night.toFixed(3)),
        p_installed_at: elReplaceDate,
        p_replacement_reason: elReplaceReason.trim(),
      });
      if (error) throw new Error(t(mapAdminRpcError(error.message)));
      setShowElReplace(false);
      setElReplaceNumber('');
      setElReplaceDay('');
      setElReplaceNight('');
      setElReplaceReason('');
      await loadAll();
    } catch (err: any) {
      setError(toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setElMeterBusy(false);
    }
  }

  async function refreshBuildingSettings() {
    const settingsRes = await supabase.rpc('read_building_settings');
    if (settingsRes.error) throw settingsRes.error;
    const settingsRow = Array.isArray(settingsRes.data) ? settingsRes.data[0] : settingsRes.data;
    setElectricityMode(parseElectricityMode(settingsRow?.electricity_mode));
    setWaterMode(parseWaterMode(settingsRow?.water_mode));
  }

  async function refreshModuleLifecycleMap() {
    const lifeRes = await supabase.rpc('admin_list_module_lifecycle');
    if (!lifeRes.error && Array.isArray(lifeRes.data)) {
      const next: Record<string, { state: string; building_enabled: boolean; has_setup_draft: boolean }> = {};
      for (const row of lifeRes.data as Array<{
        module_key?: string;
        state?: string;
        building_enabled?: boolean;
        has_setup_draft?: boolean;
      }>) {
        const key = String(row.module_key ?? '');
        if (!key) continue;
        next[key] = {
          state: String(row.state ?? 'DISABLED'),
          building_enabled: row.building_enabled === true,
          has_setup_draft: row.has_setup_draft === true,
        };
      }
      setModuleLifecycleByKey(next);
      return;
    }

    // Staff (engineer/cleaner): read-only readiness without module_setup admin rights.
    const readyRes = await supabase.rpc('list_staff_module_workplace_ready', {
      p_module_keys: ['water', 'electricity', 'internet', 'inventory', 'building_documents'],
    });
    if (readyRes.error || !Array.isArray(readyRes.data)) {
      return;
    }
    const next: Record<string, { state: string; building_enabled: boolean; has_setup_draft: boolean }> = {};
    for (const row of readyRes.data as Array<{
      module_key?: string;
      workplace_ready?: boolean;
      building_enabled?: boolean;
    }>) {
      const key = String(row.module_key ?? '');
      if (!key) continue;
      next[key] = {
        state: row.workplace_ready === true ? 'ACTIVE' : 'DISABLED',
        building_enabled: row.building_enabled === true,
        has_setup_draft: false,
      };
    }
    setModuleLifecycleByKey(next);
  }

  async function refreshBuildingModules() {
    const modulesRes = await supabase.rpc('get_building_modules_v2');
    if (modulesRes.error) {
      setBuildingModules(emptyBuildingModulesState());
      setModuleCatalog([]);
      throw modulesRes.error;
    }
    const parsed = buildingModulesFromV2Rows(modulesRes.data as BuildingModuleV2Row[] | null);
    setBuildingModules(parsed.state);
    setModuleCatalog(parsed.catalog);
    await refreshModuleLifecycleMap();
  }

  async function handleSetBuildingModule(key: string, enabled: boolean) {
    if (!canChangeBuildingModules || !isImplementedModuleKey(key) || isPlatformCoreModuleKey(key)) {
      setError(t('admin.errNoAccess'));
      return;
    }
    setError(null);
    setModuleSavingKey(key);
    try {
      const { error } = await supabase.rpc('set_building_module_enabled', {
        p_module_key: key,
        p_enabled: enabled,
      });
      if (error) throw error;
      await refreshBuildingModules();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setModuleSavingKey(null);
    }
  }

  async function handleSaveElectricityMode(mode: ElectricityMode) {
    if (!canChangeUtilityMode) {
      setError(t('admin.errNoAccess'));
      return;
    }
    const previous = electricityMode;
    setError(null);
    try {
      const { error } = await supabase.rpc('set_utility_information_mode', {
        p_utility: 'electricity',
        p_mode: mode,
      });
      if (error) throw error;
      await refreshBuildingSettings();
    } catch (e: unknown) {
      setElectricityMode(previous);
      setError(
        toUserFacingMessage(e, t, {
          fallback: t('admin.errUtilityModeSave'),
        }),
      );
    }
  }

  async function handleSaveWaterMode(mode: WaterMode) {
    if (!canChangeUtilityMode) {
      setError(t('admin.errNoAccess'));
      return;
    }
    const previous = waterMode;
    setError(null);
    try {
      const { error } = await supabase.rpc('set_utility_information_mode', {
        p_utility: 'water',
        p_mode: mode,
      });
      if (error) throw error;
      await refreshBuildingSettings();
    } catch (e: unknown) {
      setWaterMode(previous);
      setError(
        toUserFacingMessage(e, t, {
          fallback: t('admin.errUtilityModeSave'),
        }),
      );
    }
  }

  function startNewExpense() {
    setEditingExpense(null);
    setExpenseForm({
      expense_date: new Date().toISOString().slice(0, 10),
      amount: '',
      title: '',
      created_by: sessionEmail || 'УК',
      budget_category_id: '',
    });
    setExpensePhotoFiles([]);
    setExpenseExistingUrls([]);
    setShowExpenseForm(true);
  }

  function startEditExpense(e: UkExpense) {
    setEditingExpense(e);
    const cat = e.budget_category_id
      ? budgetCategories.find((c) => c.id === e.budget_category_id) ?? null
      : null;
    const categoryReady =
      e.budget_category_id && !isComplexUnassignedCategory(cat) ? String(e.budget_category_id) : '';
    setExpenseForm({
      expense_date: e.expense_date.slice(0, 10),
      amount: String(e.amount ?? ''),
      title: e.title ?? '',
      created_by: e.created_by ?? (sessionEmail || 'УК'),
      budget_category_id: categoryReady,
    });
    setExpensePhotoFiles([]);
    setExpenseExistingUrls(expensePhotoUrls(e));
    setShowExpenseForm(true);
  }

  async function uploadExpensePhotos(expenseId: number, files: File[]) {
    const urls: string[] = [];
    for (const file of files) {
      const filePath = expenseReceiptPath(expenseId, file.name);
      urls.push(await uploadPrivateFile(supabase, EXPENSE_RECEIPTS_BUCKET, filePath, file));
    }
    return urls;
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    if (expenseSaveBusy.current) return;
    setError(null);
    const title = expenseForm.title.trim();
    const amount = Number(expenseForm.amount);
    if (!expenseForm.expense_date || !title || Number.isNaN(amount) || amount <= 0) {
      setError(t('err.expenseFields'));
      return;
    }
    if (expenseExistingUrls.length + expensePhotoFiles.length > MAX_EXPENSE_PHOTOS) {
      setError(t('admin.expReceiptTooMany', { n: String(MAX_EXPENSE_PHOTOS) }));
      return;
    }
    const storedReceipts = editingExpense ? expensePhotoUrls(editingExpense).length : 0;
    const enforceReceipt = !editingExpense || storedReceipts > 0;
    if (enforceReceipt) {
      const receiptCheck = validateOperationalExpenseSupportingFiles({
        expense: editingExpense,
        existingUrls: expenseExistingUrls,
        newFilesCount: expensePhotoFiles.length,
      });
      if (!receiptCheck.ok) {
        setError(t(receiptCheck.errorKey, { n: String(MAX_EXPENSE_PHOTOS) }));
        return;
      }
    }
    const published = editingExpense ? isExpensePublished(editingExpense) : false;
    const keepPublished = published && canApproveUkExpenses(staffRole);
    const budgetCategoryId = expenseForm.budget_category_id.trim() || null;
    const selectedBudgetCat = budgetCategoryId
      ? budgetCategories.find((c) => c.id === budgetCategoryId) ?? null
      : null;
    const reviewingPending =
      Boolean(editingExpense) &&
      !keepPublished &&
      canApproveUkExpenses(staffRole) &&
      !isExpensePublished(editingExpense!);
    if (
      showBudget &&
      (keepPublished || reviewingPending) &&
      (!budgetCategoryId || isComplexUnassignedCategory(selectedBudgetCat))
    ) {
      setError(t('admin.expBudgetCategoryRequired'));
      return;
    }
    // P1-UK: soft duplicate guard (date + title + amount). Hard DB unique = financial NEEDS_DECISION.
    const dup = findOperationalExpenseDuplicate(
      ukExpenses.map((e) => ({
        id: e.id,
        expense_date: e.expense_date,
        title: e.title ?? '',
        amount: Number(e.amount),
      })),
      {
        id: editingExpense?.id ?? null,
        expense_date: expenseForm.expense_date,
        title,
        amount,
      },
    );
    if (dup) {
      const ok = await confirm({
        title: t('common.confirmAction'),
        description: t('admin.expDuplicateWarn', {
          date: dup.expense_date,
          title: dup.title,
          amount: String(dup.amount),
        }),
        confirmLabel: t('common.yes'),
        cancelLabel: t('common.cancel'),
        tone: 'default',
      });
      if (!ok) return;
    }
    const payload = {
      expense_date: expenseForm.expense_date,
      amount,
      title,
      created_by: expenseForm.created_by.trim() || sessionEmail || 'УК',
      status: keepPublished ? EXPENSE_PUBLISHED : EXPENSE_PENDING,
      approved_by: keepPublished ? (editingExpense?.approved_by ?? sessionEmail) : null,
      approved_at: keepPublished ? (editingExpense?.approved_at ?? null) : null,
      ...(showBudget ? { budget_category_id: budgetCategoryId } : {}),
    };
    const pendingUploaded: string[] = [];
    let createdId: number | null = null;
    expenseSaveBusy.current = true;
    try {
      let expenseId = editingExpense?.id;
      if (editingExpense) {
        const { error } = await supabase.from('uk_expenses').update(payload).eq('id', editingExpense.id);
        if (error) throw error;
      } else {
        for (const file of expensePhotoFiles) {
          const filePath = expensePendingReceiptPath(file.name);
          pendingUploaded.push(await uploadPrivateFile(supabase, EXPENSE_RECEIPTS_BUCKET, filePath, file));
        }
        const { data, error } = await supabase
          .from('uk_expenses')
          .insert({ ...payload, photo_urls: pendingUploaded.slice(0, MAX_EXPENSE_PHOTOS) })
          .select('id')
          .single();
        if (error) throw error;
        expenseId = data.id as number;
        createdId = expenseId;
      }
      if (editingExpense && expenseId && expensePhotoFiles.length > 0) {
        const uploaded = await uploadExpensePhotos(expenseId, expensePhotoFiles);
        const photo_urls = [...expenseExistingUrls, ...uploaded].slice(0, MAX_EXPENSE_PHOTOS);
        const { error: photoErr } = await supabase.from('uk_expenses').update({ photo_urls }).eq('id', expenseId);
        if (photoErr) throw photoErr;
      } else if (expenseId && editingExpense) {
        const { error: photoErr } = await supabase
          .from('uk_expenses')
          .update({ photo_urls: expenseExistingUrls })
          .eq('id', expenseId);
        if (photoErr && !photoErr.message?.includes('photo_urls')) throw photoErr;
      }
      setShowExpenseForm(false);
      setEditingExpense(null);
      setExpensePhotoFiles([]);
      setExpenseExistingUrls([]);
      setExpenseYearFilter(Number(expenseForm.expense_date.slice(0, 4)) || new Date().getFullYear());
      await loadAll();
    } catch (err: any) {
      if (createdId == null && pendingUploaded.length > 0) {
        await supabase.storage.from(EXPENSE_RECEIPTS_BUCKET).remove(pendingUploaded);
      }
      if (createdId != null) {
        setShowExpenseForm(false);
        setEditingExpense(null);
        setExpensePhotoFiles([]);
        setExpenseExistingUrls([]);
      }
      const receiptKey = expenseReceiptServerErrorKey(err?.message);
      if (receiptKey) {
        setError(t(receiptKey));
        return;
      }
      const msg = String(err?.message ?? '');
      if (/permission denied|row-level security|42501/i.test(msg)) {
        setError(t('admin.errNoAccess'));
        return;
      }
      if (msg.includes('status') || msg.includes('photo_urls')) {
        setError(t('err.expenseSql'));
        return;
      }
      setError(messageForUploadError(err, t('err.uploadType'), t('err.uploadSize')) ?? toUserFacingMessage(err, t, { context: 'file', fallback: t('admin.errGeneric') }));
    } finally {
      expenseSaveBusy.current = false;
    }
  }

  /** Assign budget article on one pending expense only (does not touch other rows). */
  async function assignExpenseBudgetCategory(expId: number, categoryId: string) {
    if (!canApproveUkExpenses(staffRole) || !showBudget) return;
    const trimmed = categoryId.trim();
    const selected = trimmed
      ? budgetCategories.find((c) => c.id === trimmed) ?? null
      : null;
    if (!trimmed || isComplexUnassignedCategory(selected)) {
      setError(t('admin.expBudgetCategoryRequired'));
      return;
    }
    setExpenseCategorySavingId(expId);
    setError(null);
    try {
      const { error } = await supabase
        .from('uk_expenses')
        .update({ budget_category_id: trimmed })
        .eq('id', expId);
      if (error) throw error;
      if (editingExpense?.id === expId) {
        setExpenseForm((prev) => ({ ...prev, budget_category_id: trimmed }));
      }
      await loadAll();
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setExpenseCategorySavingId(null);
    }
  }

  function openApproveExpenseNote(exp: UkExpense) {
    if (!canApproveUkExpenses(staffRole)) {
      setError(t('err.onlyAdminPublish'));
      return;
    }
    if (showBudget && expenseNeedsAdminArticleAssignment(exp, budgetCategories)) {
      setError(t('admin.expBudgetCategoryRequired'));
      startEditExpense(exp);
      return;
    }
    setError(null);
    setExpenseNoteModal({
      kind: 'approve',
      expenseId: exp.id,
      note: exp.approval_note ?? '',
      busy: false,
    });
  }

  function openReturnExpenseNote(exp: UkExpense) {
    if (!canApproveUkExpenses(staffRole)) {
      setError(t('admin.errNoAccess'));
      return;
    }
    if (isExpensePublished(exp) || isExpenseReturned(exp)) return;
    setError(null);
    setExpenseNoteModal({
      kind: 'return',
      expenseId: exp.id,
      note: '',
      busy: false,
    });
  }

  async function submitExpenseNoteModal() {
    const modal = expenseNoteModal;
    if (!modal || modal.busy) return;
    const trimmed = modal.note.trim();
    if (!trimmed) {
      setError(
        modal.kind === 'approve'
          ? t('admin.expApprovalNoteRequired')
          : t('admin.expReturnNote'),
      );
      return;
    }
    setExpenseNoteModal({ ...modal, busy: true });
    try {
      if (modal.kind === 'approve') {
        const { error } = await supabase
          .from('uk_expenses')
          .update({
            status: EXPENSE_PUBLISHED,
            approved_by: sessionEmail,
            approved_at: new Date().toISOString(),
            approval_note: trimmed,
            resubmitted_at: null,
          })
          .eq('id', modal.expenseId);
        if (error) {
          const receiptKey = expenseReceiptServerErrorKey(error.message);
          if (receiptKey) throw new Error(t(receiptKey));
          if (error.message?.includes('status')) {
            throw new Error(t('err.expenseSql'));
          }
          throw error;
        }
        void import('@/lib/email/eventProducers')
          .then(({ notifyAdminsExpenseApproved }) =>
            notifyAdminsExpenseApproved(supabase, { expenseId: modal.expenseId }),
          )
          .catch(() => undefined);
      } else {
        const returned = ukExpenses.find((e) => e.id === modal.expenseId);
        const { error } = await supabase.rpc('admin_return_uk_expense', {
          p_expense_id: modal.expenseId,
          p_review_note: trimmed,
        });
        if (error) throw error;
        const creatorEmail = String(returned?.created_by ?? '').trim();
        if (creatorEmail) {
          void import('@/lib/email/eventProducers')
            .then(({ notifyExpenseReturnedToCreator }) =>
              notifyExpenseReturnedToCreator(supabase, {
                expenseId: modal.expenseId,
                toEmail: creatorEmail,
                reviewNote: trimmed,
              }),
            )
            .catch(() => undefined);
        }
      }
      setError(null);
      setExpenseNoteModal(null);
      await loadAll();
    } catch (err: unknown) {
      setExpenseNoteModal((prev) => (prev ? { ...prev, busy: false } : null));
      setError(toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }));
    }
  }

  async function handleDeleteExpense(id: number) {
    if (!canManageCriticalAccess) {
      setError(t('err.onlyActiveAdminExpenseDelete'));
      return;
    }
    const ok = await confirm({
      title: t('confirm.deleteExpense'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const { error } = await supabase.from('uk_expenses').delete().eq('id', id);
      if (error) throw error;
      await loadAll();
    } catch (e: any) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    }
  }

  async function startEditStaff(s: StaffMember) {
    setError(null);
    setEditingStaff(s);
    setStaffForm({
      name: s.name,
      role: s.role,
      secondary_roles: Array.isArray(s.secondary_roles)
        ? s.secondary_roles.filter((r) => r && r !== s.role)
        : [],
      phone: s.phone ?? '',
      email: s.email ?? '',
      salary_eur: String(s.salary_eur ?? ''),
      active: s.active,
      can_self_claim_requests: false,
      can_receive_work_orders: false,
      categories: [],
      inventory: emptyStaffInventoryPermissionsForm(),
    });
    setShowStaffForm(true);
    try {
      const { data, error } = await supabase.rpc('get_staff_work_profile', { p_staff_id: s.id });
      if (error) throw error;
      const profile = data?.[0];
      const preset = defaultStaffWorkProfileForRole(s.role);
      if (profile) {
        const cats = Array.isArray(profile.categories) ? [...profile.categories] : [];
        const bareFieldProfile =
          Boolean(preset) &&
          profile.can_self_claim_requests !== true &&
          profile.can_receive_work_orders !== true &&
          cats.length === 0;
        setStaffForm((prev) => ({
          ...prev,
          can_self_claim_requests: bareFieldProfile
            ? Boolean(preset?.can_self_claim_requests)
            : profile.can_self_claim_requests === true,
          can_receive_work_orders: bareFieldProfile
            ? Boolean(preset?.can_receive_work_orders)
            : profile.can_receive_work_orders === true,
          categories: bareFieldProfile ? [...(preset?.categories ?? [])] : cats,
        }));
      } else if (preset) {
        setStaffForm((prev) => ({
          ...prev,
          can_self_claim_requests: preset.can_self_claim_requests,
          can_receive_work_orders: preset.can_receive_work_orders,
          categories: [...preset.categories],
        }));
      }
    } catch {
      // Profile RPC may be missing before migration is applied.
      const preset = defaultStaffWorkProfileForRole(s.role);
      if (preset) {
        setStaffForm((prev) => ({
          ...prev,
          can_self_claim_requests: preset.can_self_claim_requests,
          can_receive_work_orders: preset.can_receive_work_orders,
          categories: [...preset.categories],
        }));
      }
    }
    try {
      const capsRes = await inventorySelect<Record<string, unknown>>(
        supabase,
        'staff_inventory_capabilities',
        '*',
        { eq: { staff_id: s.id } },
      );
      setStaffForm((prev) => ({
        ...prev,
        inventory: staffInventoryFormFromCapabilities(capsRes.data?.[0] ?? null),
      }));
    } catch {
      setStaffForm((prev) => ({
        ...prev,
        inventory: emptyStaffInventoryPermissionsForm(),
      }));
    }
  }

  function startNewStaff() {
    setError(null);
    setEditingStaff(null);
    setStaffForm({
      name: '',
      role: '',
      secondary_roles: [],
      phone: '',
      email: '',
      salary_eur: '',
      active: true,
      can_self_claim_requests: false,
      can_receive_work_orders: false,
      categories: [],
      inventory: emptyStaffInventoryPermissionsForm(),
    });
    setShowStaffForm(true);
  }

  async function deliverStaffInviteClient(args: {
    inviteId: string;
    email: string;
    staffName: string;
    role: string;
    inviteLink: string;
    expiresAt?: string | null;
  }) {
    const res = await fetch('/api/admin/staff-invite/deliver', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      delivery?: string;
      error?: string | null;
      worker_sent?: number;
    };
    return json;
  }

  async function sendStaffInviteForId(staffId: number, meta?: { name?: string; role?: string; email?: string }) {
    const { createStaffInvite } = await import('@/lib/staffInvite');
    const created = await createStaffInvite(supabase, staffId, {
      browserOrigin: typeof window !== 'undefined' ? window.location.origin : null,
    });
    const delivery = await deliverStaffInviteClient({
      inviteId: created.invite_id,
      email: created.email,
      staffName: meta?.name ?? '',
      role: meta?.role ?? created.role,
      inviteLink: created.invite_link,
      expiresAt: created.expires_at,
    });
    setStaffInviteLink(created.invite_link);
    setError(null);
    let note = t('admin.staffInviteSent');
    if (delivery.delivery === 'failed') {
      note = t('admin.staffInviteDeliveryFail');
    } else if (delivery.delivery === 'local_sink') {
      note = t('admin.staffInviteDeliveryLocal');
    } else if (delivery.delivery === 'email_queued') {
      note =
        Number(delivery.worker_sent ?? 0) >= 1
          ? t('admin.staffInviteDeliveryQueued')
          : t('admin.staffInviteDeliveryQueuedAwaitingWorker');
    } else if (delivery.delivery === 'copy_link') {
      // Public SITE_URL missing or non-public link — email was NOT enqueued.
      note = t('admin.staffInviteDeliveryCopyLinkOnly');
    } else if (delivery.ok === false) {
      note = t('admin.staffInviteDeliveryFail');
    }
    setStaffInviteNotice(note);
    return created;
  }

  async function handleSaveStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!canEditStaff || staffSubmitting || staffSaveBusy.current) return;
    setError(null);
    const role = staffForm.role.trim();
    if (!STAFF_ROLE_OPTIONS.some((r) => r.value === role)) {
      setError(t('admin.staffRoleInvalid'));
      return;
    }
    const emailNorm = staffForm.email.trim() ? normalizeEmail(staffForm.email) : null;
    const isNew = !editingStaff?.id;
    const sendInvite = Boolean(emailNorm) && (isNew ? staffFormSendInvite : false);
    staffSaveBusy.current = true;
    setStaffSubmitting(true);
    try {
      let upsertId: number | null = editingStaff?.id ?? null;
      if (isNew && emailNorm) {
        const localHit = staff.find(
          (s) => s.email != null && normalizeEmail(s.email) === emailNorm,
        );
        if (localHit) upsertId = localHit.id;
        if (upsertId == null) {
          const { data: existingRows, error: lookupErr } = await supabase
            .from('staff')
            .select('id')
            .ilike('email', escapeIlike(emailNorm))
            .limit(1);
          if (lookupErr && !isMissingRelation(lookupErr, 'staff')) throw lookupErr;
          const hit = (existingRows as Array<{ id: number }> | null)?.[0];
          if (hit?.id) upsertId = hit.id;
        }
      }
      const secondary = staffForm.secondary_roles
        .map((r) => r.trim())
        .filter((r) => r && r !== role);
      // Clear overlapping secondary before primary role change so CHECK cannot fail
      // when promoting e.g. садовник from secondary → primary (DB also normalizes).
      if (upsertId != null) {
        const { error: secondaryErr } = await supabase.rpc('admin_set_staff_secondary_roles', {
          p_staff_id: upsertId,
          p_roles: secondary,
        });
        if (secondaryErr && !isMissingRelation(secondaryErr, 'admin_set_staff_secondary_roles')) {
          throw secondaryErr;
        }
      }
      const { data: upsertedId, error: upsertErr } = await supabase.rpc('admin_upsert_staff', {
        p_id: upsertId,
        p_name: staffForm.name.trim(),
        p_role: role,
        p_email: emailNorm,
        p_phone: staffForm.phone.trim() || null,
        // New invited staff stay inactive until accept; edits keep checkbox.
        p_active: sendInvite ? false : staffForm.active,
        p_salary_eur: showStaffSalary ? Number(staffForm.salary_eur) || null : null,
      });
      if (upsertErr) throw upsertErr;
      const staffId = (upsertedId as number | null) ?? editingStaff?.id ?? null;
      if (staffId != null) {
        if (upsertId == null) {
          const { error: secondaryErr } = await supabase.rpc('admin_set_staff_secondary_roles', {
            p_staff_id: staffId,
            p_roles: secondary,
          });
          if (secondaryErr && !isMissingRelation(secondaryErr, 'admin_set_staff_secondary_roles')) {
            throw secondaryErr;
          }
        }
        const { error: profileErr } = await supabase.rpc('set_staff_work_profile', {
          p_staff_id: staffId,
          p_can_self_claim_requests: staffForm.can_self_claim_requests,
          p_can_receive_work_orders: staffForm.can_receive_work_orders,
          p_categories: staffForm.categories,
        });
        if (profileErr && !isMissingRelation(profileErr, 'set_staff_work_profile')) {
          throw profileErr;
        }
        const invPayload = staffInventoryCapabilitiesPayload(staffForm.inventory, {
          employeeActive: sendInvite ? false : staffForm.active,
        });
        const { error: invCapErr } = await inventoryRpc(
          supabase,
          'inventory_set_staff_capabilities',
          {
            p_staff_id: staffId,
            ...invPayload,
          },
        );
        if (invCapErr && !isMissingRelation(invCapErr, 'inventory_set_staff_capabilities')) {
          throw invCapErr;
        }
        if (sendInvite) {
          await sendStaffInviteForId(staffId, {
            name: staffForm.name.trim(),
            role,
            email: emailNorm ?? undefined,
          });
        }
      }
      setShowStaffForm(false);
      await loadAll();
    } catch (e: unknown) {
      const msg =
        e && typeof e === 'object' && 'message' in e
          ? String((e as { message?: unknown }).message ?? '')
          : '';
      if (/email already used|duplicate key|staff_email_unique/i.test(msg)) {
        setError(t('admin.staffEmailTaken'));
      } else if (/invalid role|staffRoleInvalid|is_allowed_staff_role/i.test(msg)) {
        setError(t('admin.staffRoleInvalid'));
      } else if (
        /staff_secondary_roles|normalize_staff_secondary|check constraint|23514/i.test(msg)
      ) {
        setError(t('admin.staffRoleConflict'));
      } else {
        setError(ownerVisibleError(e, t('admin.errGeneric')));
      }
    } finally {
      staffSaveBusy.current = false;
      setStaffSubmitting(false);
    }
  }

  async function handleArchiveStaff(id: number) {
    if (!canEditStaff) return;
    const ok = await confirm({
      title: t('admin.staffArchiveConfirm'),
      confirmLabel: t('admin.staffArchive'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const { error } = await supabase.rpc('admin_deactivate_staff', { p_staff_id: id });
      if (error) throw error;
      await loadAll();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    }
  }

  // Ownership approve/reject handled by AdminOwnershipTransfers (PKG-XFER).

  async function handleUpdateRequestStatus(reqId: number, newStatus: string) {
    if (!canManageCriticalAccess) {
      setError(t('admin.errNoAccess'));
      return;
    }
    try {
      const prior = requests.find((r) => r.id === reqId);
      const { error } = await supabase.from('requests').update({ status: newStatus }).eq('id', reqId);
      if (error) throw error;
      void import('@/lib/email/eventProducers')
        .then(({ notifyTicketStatusDecided }) =>
          notifyTicketStatusDecided(supabase, {
            requestId: reqId,
            status: newStatus,
            toEmail: prior?.created_by_email ?? null,
            propertyId: prior?.property_id ?? null,
          })
        )
        .catch(() => undefined);
      await loadAll();
    } catch (e: any) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    }
  }

  async function handleReturnRequestToWork(reqId: number) {
    if (!canManageCriticalAccess) {
      setError(t('admin.errNoAccess'));
      return;
    }
    const ok = await confirm({
      title: t('common.confirmAction'),
      description: t('admin.reqReturnAsk'),
      confirmLabel: t('common.yes'),
      cancelLabel: t('common.cancel'),
      tone: 'default',
    });
    if (!ok) return;
    setRequestLifecycleBusy(true);
    setError(null);
    try {
      const { error } = await supabase.rpc('return_request_to_work', { p_request_id: reqId });
      if (error) throw error;
      await loadAll();
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('admin.errGeneric')));
    } finally {
      setRequestLifecycleBusy(false);
    }
  }

  useEffect(() => {
    if (requestDetailId == null) {
      setRequestLinkedWos([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.rpc('list_request_work_orders', {
          p_request_id: requestDetailId,
        });
        if (cancelled) return;
        if (error) {
          if (!isMissingRelation(error, 'list_request_work_orders')) {
            // Non-fatal for modal if migration not applied yet.
          }
          setRequestLinkedWos([]);
          return;
        }
        setRequestLinkedWos((data as typeof requestLinkedWos) ?? []);
      } catch {
        if (!cancelled) setRequestLinkedWos([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [requestDetailId, supabase, requests]);

  async function handleDeleteRequest(id: number) {
    if (!canManageCriticalAccess) {
      setError(t('admin.errNoAccess'));
      return;
    }
    const ok = await confirm({
      title: t('confirm.deleteRequest'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return false;
    try {
      const { error } = await supabase.from('requests').delete().eq('id', id);
      if (error) throw error;
      setRequestDetailId((current) => (current === id ? null : current));
      await loadAll();
      return true;
    } catch (e: any) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
      return false;
    }
  }

  // ---------- ОЧИСТКА ФИЛЬТРОВ ----------
  function clearAptFilters() {
    setAptSearch('');
    setAptSectionFilter('');
    setAptBlockFilter('');
    setAptFloorFilter('');
    setAptStatusFilter('');
    setAptOccupancyFilter('');
    setAptOwnerTypeFilter('');
    setAptDebtFilter('');
    setAptGuestsFilter('');
    setAptPetsFilter('');
    setAptSort('section_apartment');
  }

  const aptMoreFiltersCount = [
    aptStatusFilter, aptOwnerTypeFilter, aptGuestsFilter, aptPetsFilter,
  ].filter((v) => v !== '').length;

  const aptFiltersActive =
    Boolean(aptSearch.trim())
    || Boolean(aptSectionFilter.trim())
    || Boolean(aptBlockFilter.trim())
    || aptFloorFilter !== ''
    || aptDebtFilter !== ''
    || aptOccupancyFilter !== ''
    || aptMoreFiltersCount > 0
    || aptSort !== 'section_apartment';

  function clearReqFilters() {
    setReqStatusFilter('');
    setReqCategoryFilter('');
    setReqPriorityFilter('');
    setReqAptFilter('');
    setReqSearch('');
  }

  const reqActiveFiltersCount = [
    reqStatusFilter, reqCategoryFilter, reqPriorityFilter, reqAptFilter, reqSearch,
  ].filter((v) => v !== '').length;

  // ===================================================================
  // РЕНДЕР СЕКЦИЙ
  // ===================================================================
  function renderApartmentDetailModal() {
    if (!detailProperty) return null;
    return (
      <ApartmentDetailModal
        property={detailProperty}
        bookOwners={bookOwnersByProperty.get(detailProperty.id) ?? []}
        bookOwnersLoadState={bookOwnersLoadState}
        bookOwnersLoadError={bookOwnersLoadError}
        requests={requestsForProperty(detailProperty.id)}
        meterReadings={metersForProperty(detailProperty.id)}
        guests={guestsForProperty(detailProperty.id)}
        pets={petsForProperty(detailProperty.id)}
        chatMessages={chatForProperty(detailProperty.id)}
        chatSeenAt={ukChatSeen[String(detailProperty.id)]}
        supportOutstanding={sfDebtOf(detailProperty)}
        supportOver={supportOverpayment(detailProperty.overpayment)}
        initialTab={apartmentCardUrlTab}
        onTabChange={syncApartmentCardTab}
        onClose={() => { void closeApartmentCard(); }}
        onDirtyChange={(dirty) => {
          apartmentCardDirtyRef.current = dirty;
        }}
        onOpenBook={() => {
          openBookForProperty(detailProperty);
        }}
        onOpenChat={() => {
          void (async () => {
            const ok = await confirmLeaveApartmentCard();
            if (!ok) return;
            apartmentCardDirtyRef.current = false;
            if (detailProperty) {
              setSelectedChatThread({
                key: `${detailProperty.id}:owner`,
                property: detailProperty,
                guestAccessId: null,
                guestLabel: null,
                lastMessage: null,
                unread: 0,
              });
            }
            setDetailProperty(null);
            navigateAdminSection('чат');
          })();
        }}
        onOpenRequest={(requestId) => {
          void (async () => {
            const ok = await confirmLeaveApartmentCard();
            if (!ok) return;
            apartmentCardDirtyRef.current = false;
            setRequestDetailId(requestId);
            setDetailProperty(null);
            // Navigate after React applies requestDetailId so the detail modal mounts.
            window.setTimeout(() => {
              navigateAdminSection('заявки');
            }, 0);
          })();
        }}
        canSendChat={canManageCriticalAccess}
        onMarkChatSeen={() => {
          markUkChatSeen(detailProperty.id, new Date().toISOString(), null);
        }}
        onSendChatReply={async (message, file) =>
          sendUkChatReply({
            propertyId: detailProperty.id,
            guestAccessId: null,
            message,
            file,
          })
        }
        onChanged={loadAll}
        onDelete={
          canManageCriticalAccess && !detailProperty.archived_at
            ? () => { void handleDeleteProp(detailProperty.id); }
            : undefined
        }
        onOpenTransfer={() => {
          void (async () => {
            const ok = await confirmLeaveApartmentCard();
            if (!ok) return;
            apartmentCardDirtyRef.current = false;
            setDetailProperty(null);
            // Single navigation — avoid closeApartmentCard()'s replace racing this push.
            navigateAdminSection('смены');
          })();
        }}
        canRegisterInternetPayment={showInternet}
        onRegisterInternetPayment={() => {
          void openUtilityPaymentFromApartment(detailProperty.id, 'интернет');
        }}
        canRegisterWaterPayment={showWater}
        onRegisterWaterPayment={() => {
          void openUtilityPaymentFromApartment(detailProperty.id, 'вода');
        }}
        canRegisterElectricityPayment={showElectricityFinance}
        onRegisterElectricityPayment={() => {
          void openUtilityPaymentFromApartment(detailProperty.id, 'электроэнергия');
        }}
        onOpenFinanceHistory={(key) => {
          void openFinanceHistoryFromApartment(detailProperty.id, key);
        }}
        enabledModules={{
          support_fee: isBuildingModuleEnabled(buildingModules, 'support_fee'),
          capital_repair: isBuildingModuleEnabled(buildingModules, 'capital_repair'),
          water: isBuildingModuleEnabled(buildingModules, 'water'),
          electricity: isBuildingModuleEnabled(buildingModules, 'electricity'),
          internet: isBuildingModuleEnabled(buildingModules, 'internet'),
        }}
      />
    );
  }

  function renderContent() {
    switch (activeMenu) {
      // =============================================================
      // ОБЗОР
      // =============================================================
      case 'обзор': {
        const showCard = (key: OverviewCardKey) => isOverviewCardEnabled(overviewCardPrefs, key);
        const canQuickExpense = canManageCriticalAccess || isAccountantRole;
        const unreadThreads = showChat ? chatThreads.filter((th) => th.unread > 0) : [];

        type AttentionRow = {
          id: string;
          title: string;
          tone: 'danger' | 'warning' | 'info';
          icon:
            | 'chat'
            | 'transfer'
            | 'expense'
            | 'internet'
            | 'lock'
            | 'request'
            | 'cleaning'
            | 'security';
          onOpen: () => void;
        };
        const attention: AttentionRow[] = [];

        for (const thread of unreadThreads) {
          const who = [formatPropertyIdentity(thread.property, t), thread.guestLabel]
            .filter(Boolean)
            .join(' · ');
          attention.push({
            id: `chat:${thread.key}`,
            title:
              unreadThreads.length === 1
                ? t('admin.attnUnreadMessages', { n: thread.unread })
                : t('admin.attnUnreadChatNamed', { name: who, n: thread.unread }),
            tone: 'info',
            icon: 'chat',
            onOpen: () => {
              setSelectedChatThread(thread);
              navigateAdminSection('чат');
            },
          });
        }
        if (canManageCriticalAccess && showRequests && newRequestsCount > 0) {
          const onlyCleaning =
            newCleaningRequestsCount > 0 && newCleaningRequestsCount === newRequestsCount;
          if (onlyCleaning) {
            attention.push({
              id: 'cleaning_requests',
              title: t('admin.attnCleaningRequests', { n: newCleaningRequestsCount }),
              tone: 'warning',
              icon: 'cleaning',
              onOpen: () => {
                setReqStatusFilter('новая');
                setReqCategoryFilter('уборка');
                navigateAdminSection('заявки');
              },
            });
          } else {
            attention.push({
              id: 'new_requests',
              title: t('admin.attnNewRequests', { n: newRequestsCount }),
              tone: 'warning',
              icon: 'request',
              onOpen: () => {
                setReqStatusFilter('новая');
                setReqCategoryFilter('');
                navigateAdminSection('заявки');
              },
            });
            if (newCleaningRequestsCount > 0) {
              attention.push({
                id: 'cleaning_requests',
                title: t('admin.attnCleaningRequests', { n: newCleaningRequestsCount }),
                tone: 'warning',
                icon: 'cleaning',
                onOpen: () => {
                  setReqStatusFilter('новая');
                  setReqCategoryFilter('уборка');
                  navigateAdminSection('заявки');
                },
              });
            }
          }
        }
        if (showCleaning && pendingCleaningOrdersCount > 0) {
          attention.push({
            id: 'cleaning_orders',
            title: t('admin.attnCleaningOrders', { n: pendingCleaningOrdersCount }),
            tone: 'warning',
            icon: 'cleaning',
            onOpen: () => navigateAdminSection('уборка'),
          });
        }
        if (showSecurity && pendingSecurityRequestsCount > 0) {
          attention.push({
            id: 'security_requests',
            title: t('admin.attnSecurityRequests', { n: pendingSecurityRequestsCount }),
            tone: 'warning',
            icon: 'security',
            onOpen: () => navigateAdminSection('охрана'),
          });
        }
        if (canManageCriticalAccess && pendingTransfersCount > 0) {
          attention.push({
            id: 'transfers',
            title: `${t('admin.transfers')} · ${pendingTransfersCount}`,
            tone: 'warning',
            icon: 'transfer',
            onOpen: () => {
              const params = new URLSearchParams(searchParams.toString());
              params.set('section', 'смены');
              params.set('filter', 'pending');
              router.push(`${pathname}?${params.toString()}`, { scroll: false });
            },
          });
        }
        if (canQuickExpense && pendingUkExpenses.length > 0) {
          attention.push({
            id: 'expenses',
            title: `${t('admin.expenses')} · ${pendingUkExpenses.length}`,
            tone: 'warning',
            icon: 'expense',
            onOpen: () => navigateAdminSection('расходы'),
          });
        }
        if (
          (isEngineerRole || isGardenerRole || isCleanerRole) &&
          !canQuickExpense &&
          returnedUkExpenses.length > 0
        ) {
          attention.push({
            id: 'returned_expenses',
            title: t('admin.attnReturnedExpenses', { n: returnedUkExpenses.length }),
            tone: 'warning',
            icon: 'expense',
            onOpen: () => navigateAdminSection('мои_расходы'),
          });
        }
        if (
          showCard('internet_open_tasks') &&
          showInternetOverviewCard &&
          (internetOpenTasks ?? 0) > 0
        ) {
          attention.push({
            id: 'internet',
            title: `${t('admin.internetOverviewCard')} · ${internetOpenTasks}`,
            tone: 'warning',
            icon: 'internet',
            onOpen: () => {
              if (showEngineerInternet) {
                navigateAdminSection('интернет');
                return;
              }
              if (showInternet) {
                openUtilityTab('интернет', 'tasks');
                return;
              }
              navigateAdminSection('обзор');
            },
          });
        }
        if (showCard('service_lock') && showServiceLock && (serviceLockActiveCount ?? 0) > 0) {
          attention.push({
            id: 'service_lock',
            title: `${t('admin.serviceLockOverviewCard')} · ${serviceLockActiveCount}`,
            tone: 'danger',
            icon: 'lock',
            onOpen: () => navigateAdminSection('блокировка'),
          });
        }

        const startOfLocalDay = (d: Date) =>
          new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const formatOverviewDue = (iso: string | null) => {
          if (!iso) return { label: t('admin.woNoDue'), tone: 'info' as const };
          const due = new Date(iso);
          if (Number.isNaN(due.getTime())) return { label: t('admin.woNoDue'), tone: 'info' as const };
          const today = startOfLocalDay(new Date());
          const dueDay = startOfLocalDay(due);
          const dayMs = 24 * 60 * 60 * 1000;
          if (dueDay === today) return { label: t('common.today'), tone: 'success' as const };
          if (dueDay === today + dayMs) return { label: t('common.tomorrow'), tone: 'warning' as const };
          return { label: formatOwnerDate(iso, locale), tone: 'info' as const };
        };
        const overviewTaskStatusIcon = (status: string) => {
          if (status === 'in_progress') {
            return (
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-warning-bg text-warning">
                <Clock className="h-4 w-4" aria-hidden strokeWidth={1.75} />
              </span>
            );
          }
          if (status === 'open') {
            return (
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-bg text-accent">
                <MoreHorizontal className="h-4 w-4" aria-hidden strokeWidth={1.75} />
              </span>
            );
          }
          return (
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success-bg text-success">
              <CheckCircle2 className="h-4 w-4" aria-hidden strokeWidth={1.75} />
            </span>
          );
        };
        const attentionIcon = (kind: AttentionRow['icon']) => {
          const wrap = (node: ReactNode, toneClass: string) => (
            <span
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${toneClass}`}
            >
              {node}
            </span>
          );
          if (kind === 'chat') {
            return wrap(
              <MessageSquare className="h-4 w-4" aria-hidden strokeWidth={1.75} />,
              'bg-accent-bg text-accent',
            );
          }
          if (kind === 'transfer') {
            return wrap(
              <ClipboardList className="h-4 w-4" aria-hidden strokeWidth={1.75} />,
              'bg-warning-bg text-warning',
            );
          }
          if (kind === 'expense') {
            return wrap(
              <Receipt className="h-4 w-4" aria-hidden strokeWidth={1.75} />,
              'bg-warning-bg text-warning',
            );
          }
          if (kind === 'internet') {
            return wrap(
              <CircleDot className="h-4 w-4" aria-hidden strokeWidth={1.75} />,
              'bg-warning-bg text-warning',
            );
          }
          if (kind === 'request') {
            return wrap(
              <ClipboardList className="h-4 w-4" aria-hidden strokeWidth={1.75} />,
              'bg-warning-bg text-warning',
            );
          }
          if (kind === 'cleaning') {
            return wrap(
              <ClipboardList className="h-4 w-4" aria-hidden strokeWidth={1.75} />,
              'bg-accent-bg text-accent',
            );
          }
          if (kind === 'security') {
            return wrap(
              <Shield className="h-4 w-4" aria-hidden strokeWidth={1.75} />,
              'bg-warning-bg text-warning',
            );
          }
          return wrap(
            <CircleDot className="h-4 w-4" aria-hidden strokeWidth={1.75} />,
            'bg-danger-bg text-danger',
          );
        };
        const quickIconBtnClass =
          'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-accent shadow-card transition-colors hover:border-accent/30 hover:bg-accent hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2';

        const engineerInProgressCount = overviewTasks.filter((task) => task.status === 'in_progress').length;
        const engineerAttentionCount = overviewTasks.filter((task) => {
          if (task.status !== 'open' && task.status !== 'in_progress') return false;
          if (task.priority === 'high') return true;
          // Unscheduled active tasks count as attention (same rule as AdminMyTasks filter).
          if (!task.scheduled_for) return true;
          const due = new Date(task.scheduled_for).getTime();
          if (Number.isNaN(due)) return true;
          const startToday = new Date();
          startToday.setHours(0, 0, 0, 0);
          return due < startToday.getTime() + 2 * 24 * 60 * 60 * 1000;
        }).length;
        // Accountant workplace: finance registers and expenses first.
        if (isAccountantPrimary || (isAccountantRole && !isEngineerRole)) {
          return (
            <div className="space-y-3">
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-foreground">{t('admin.menuFinance')}</h2>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {canReadSupportFinance && showSupportFee ? (
                    <AdminMetricCard
                      icon={Coins}
                      showChevron
                      label={t('admin.kpiDebtTitle')}
                      value={money(totalDebt)}
                      alert={totalDebt > 0}
                      onClick={() => navigateAdminSection('такса')}
                    />
                  ) : null}
                  {visibleSectionSet.has('расходы') ? (
                    <AdminMetricCard
                      icon={Receipt}
                      showChevron
                      label={t('admin.expenses')}
                      value={String(pendingUkExpenses.length)}
                      alert={pendingUkExpenses.length > 0}
                      onClick={() => navigateAdminSection('расходы')}
                    />
                  ) : null}
                  {visibleSectionSet.has('бюджет') ? (
                    <AdminMetricCard
                      icon={Wallet}
                      showChevron
                      label={t('admin.budget')}
                      value="→"
                      onClick={() => navigateAdminSection('бюджет')}
                    />
                  ) : null}
                  {visibleSectionSet.has('отчётность') ? (
                    <AdminMetricCard
                      icon={BarChart3}
                      showChevron
                      label={t('admin.reports')}
                      value="→"
                      onClick={() => navigateAdminSection('отчётность')}
                    />
                  ) : null}
                  {visibleSectionSet.has('квартиры') ? (
                    <AdminMetricCard
                      icon={Building2}
                      showChevron
                      label={t('admin.apartments')}
                      value={String(properties.length)}
                      onClick={() => navigateAdminSection('квартиры')}
                    />
                  ) : null}
                </div>
              </section>
              <AdminCard pad className="!p-3 md:!p-4">
                <h2 className="text-sm font-semibold text-foreground">{t('admin.quickActions')}</h2>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {canQuickExpense ? (
                    <button
                      type="button"
                      title={t('admin.quickExpenseAria')}
                      aria-label={t('admin.quickExpenseAria')}
                      onClick={() => {
                        navigateAdminSection('расходы');
                        setShowExpenseForm(true);
                      }}
                      className={quickIconBtnClass}
                    >
                      <span className="relative inline-flex">
                        <Receipt className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                        <Plus
                          className="absolute -right-1.5 -top-1.5 h-3 w-3"
                          strokeWidth={2.5}
                          aria-hidden
                        />
                      </span>
                    </button>
                  ) : null}
                  {canReadSupportFinance && showSupportFee ? (
                    <button
                      type="button"
                      className={adminBtnSecondaryClass}
                      onClick={() => navigateAdminSection('такса')}
                    >
                      {t('admin.supportFee')}
                    </button>
                  ) : null}
                  {visibleSectionSet.has('тарифы') ? (
                    <button
                      type="button"
                      className={adminBtnSecondaryClass}
                      onClick={() => navigateAdminSection('тарифы')}
                    >
                      {t('admin.tariffsCore')}
                    </button>
                  ) : null}
                </div>
              </AdminCard>
            </div>
          );
        }

        // Field cabinets (engineer / cleaner / gardener): tasks + claimable requests.
        if ((isEngineerRole || isCleanerRole || isGardenerRole) && !isAccountantPrimary) {
          const openMyTasks = (filter?: string) => {
            setFocusWorkOrderId(null);
            const params = new URLSearchParams(searchParams.toString());
            params.set('section', 'мои_задачи');
            if (filter) params.set('filter', filter);
            else params.delete('filter');
            params.delete('panel');
            router.push(`${pathname}?${params.toString()}`, { scroll: false });
          };
          const openAvailableRequests = () => {
            setFocusWorkOrderId(null);
            const params = new URLSearchParams(searchParams.toString());
            params.set('section', 'доступные_заявки');
            params.delete('filter');
            params.delete('panel');
            params.delete('wo');
            router.push(`${pathname}?${params.toString()}`, { scroll: false });
          };
          return (
            <AdminFieldOverview
              loading={overviewTasksLoading}
              tasks={overviewTasks}
              inProgressCount={engineerInProgressCount}
              attentionCount={engineerAttentionCount}
              claimableCount={overviewClaimableCount}
              internetOpenCount={internetOpenTasks}
              showInternet={Boolean(showEngineerInternet)}
              showReadings={Boolean(visibleSectionSet.has('показания'))}
              showWater={showWater}
              showElectricity={showElectricity}
              showMyExpenses={Boolean(visibleSectionSet.has('мои_расходы'))}
              returnedExpenseCount={returnedUkExpenses.length}
              ownExpenseCount={ukExpenses.length}
              formatDue={formatOverviewDue}
              statusInProgressLabel={t('admin.woStatusInProgress')}
              statusOpenLabel={t('admin.woStatusOpen')}
              labels={{
                lead: t('admin.overviewEngineerLead'),
                myTasks: t('admin.myTasks'),
                available: t('admin.availableRequests'),
                internet: t('admin.internet'),
                readings: t('admin.readingsNav'),
                expenses: t('admin.myExpenses'),
                inProgress: t('admin.overviewInProgress'),
                needAttention: t('admin.overviewNeedAttention'),
                noClaimable: t('admin.overviewNoClaimable'),
                claimableHint: t('admin.overviewClaimableHint'),
                internetOpen: t('admin.overviewInternetOpen'),
                internetClear: t('admin.overviewInternetClear'),
                readingsWater: t('admin.overviewReadingsWater'),
                readingsElectricity: t('admin.overviewReadingsElectricity'),
                readingsBoth: t('admin.overviewReadingsBoth'),
                readingsOpen: t('admin.overviewReadingsOpen'),
                expensesReturned: t('admin.overviewExpensesReturned'),
                expensesClear: t('admin.overviewExpensesClear'),
                expensesTotal: t('admin.overviewExpensesTotal'),
                openSection: t('admin.overviewOpenSection'),
                loading: t('common.loading'),
                tasksEmpty: t('admin.overviewTasksEmpty'),
              }}
              onOpenMyTasks={openMyTasks}
              onOpenAvailable={openAvailableRequests}
              onOpenInternet={() => navigateAdminSection('интернет')}
              onOpenReadings={() => navigateAdminSection('показания')}
              onOpenExpenses={() => navigateAdminSection('мои_расходы')}
              onOpenTask={(id) => {
                setFocusWorkOrderId(id);
                navigateAdminSection('мои_задачи');
              }}
            />
          );
        }

        return (
          <div className="space-y-3">
            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-foreground">{t('admin.occComplex')}</h2>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {showCard('apartments') && canReadPropertyDirectory ? (
                  <AdminMetricCard
                    icon={Building2}
                    showChevron
                    label={t('admin.apartments')}
                    value={String(properties.length)}
                    onClick={() => navigateAdminSection('квартиры')}
                  />
                ) : null}
                {showCard('support_debt') && canReadSupportFinance && showSupportFee ? (
                  <AdminMetricCard
                    icon={Coins}
                    showChevron
                    label={t('admin.kpiDebtTitle')}
                    value={money(totalDebt)}
                    alert={totalDebt > 0}
                    onClick={() => navigateAdminSection('такса')}
                  />
                ) : null}
                {showCard('active_requests') && canManageCriticalAccess && showRequests ? (
                  <AdminMetricCard
                    icon={ClipboardList}
                    showChevron
                    label={t('admin.activeReq')}
                    value={String(activeRequests.length)}
                    alert={activeRequests.length > 0}
                    onClick={() => navigateAdminSection('заявки')}
                  />
                ) : null}
                {showCard('open_polls') && canManageCriticalAccess && showPolls ? (
                  <AdminMetricCard
                    icon={BarChart3}
                    showChevron
                    label={t('admin.openPolls')}
                    value={String(openPollsCount)}
                    onClick={() => navigateAdminSection('опросы')}
                  />
                ) : null}
              </div>
            </section>

            <div className="grid gap-3 lg:grid-cols-2">
              <AdminCard pad className="!p-3 md:!p-4">
                <h2 className="text-sm font-semibold text-foreground">{t('admin.attentionTitle')}</h2>
                {attention.length === 0 ? (
                  <p className="mt-2 text-sm text-secondary">{t('admin.attentionNone')}</p>
                ) : (
                  <div className="mt-1 divide-y divide-border">
                    {attention.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={item.onOpen}
                        className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-hover/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        {attentionIcon(item.icon)}
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                          {item.title}
                        </span>
                        <span className="text-sm text-muted" aria-hidden>
                          →
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </AdminCard>

              <AdminCard pad className="!p-3 md:!p-4">
                <h2 className="text-sm font-semibold text-foreground">{t('admin.quickActions')}</h2>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {canManageCriticalAccess && showAnnouncements ? (
                    <button
                      type="button"
                      title={t('admin.quickAnnounceAria')}
                      aria-label={t('admin.quickAnnounceAria')}
                      onClick={() => {
                        setAnnCreateNonce((n) => n + 1);
                        navigateAdminSection('объявления');
                      }}
                      className={quickIconBtnClass}
                    >
                      <span className="relative inline-flex">
                        <Megaphone className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                        <Plus className="absolute -right-1.5 -top-1 h-3 w-3" strokeWidth={2.75} aria-hidden />
                      </span>
                    </button>
                  ) : null}
                  {canManageCriticalAccess && showPolls ? (
                    <button
                      type="button"
                      title={t('admin.quickPollAria')}
                      aria-label={t('admin.quickPollAria')}
                      onClick={() => {
                        setPollCreateNonce((n) => n + 1);
                        navigateAdminSection('опросы');
                      }}
                      className={quickIconBtnClass}
                    >
                      <span className="relative inline-flex">
                        <BarChart3 className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                        <Plus
                          className="absolute -right-1.5 -top-1.5 h-3 w-3"
                          strokeWidth={2.5}
                          aria-hidden
                        />
                      </span>
                    </button>
                  ) : null}
                  {canQuickExpense ? (
                    <button
                      type="button"
                      title={t('admin.quickExpenseAria')}
                      aria-label={t('admin.quickExpenseAria')}
                      onClick={() => {
                        navigateAdminSection('расходы');
                        setShowExpenseForm(true);
                      }}
                      className={quickIconBtnClass}
                    >
                      <span className="relative inline-flex">
                        <Receipt className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                        <Plus
                          className="absolute -right-1.5 -top-1.5 h-3 w-3"
                          strokeWidth={2.5}
                          aria-hidden
                        />
                      </span>
                    </button>
                  ) : null}
                  {!canManageCriticalAccess && !canQuickExpense ? (
                    <p className="text-sm text-secondary">{t('admin.attentionNone')}</p>
                  ) : null}
                </div>
              </AdminCard>
            </div>

            {showMyTasks ? (
              <AdminCard pad className="!p-3 md:!p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold text-foreground">{t('admin.myTasks')}</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setFocusWorkOrderId(null);
                      navigateAdminSection('мои_задачи');
                    }}
                    className={adminBtnTertiaryClass}
                  >
                    {t('admin.allTasksLink')}
                  </button>
                </div>
                {overviewTasksLoading ? (
                  <p className="text-sm text-secondary">{t('common.loading')}</p>
                ) : overviewTasks.length === 0 ? (
                  <p className="text-sm text-secondary">{t('admin.overviewTasksEmpty')}</p>
                ) : (
                  <div className="divide-y divide-border">
                    {overviewTasks.map((task) => {
                      const due = formatOverviewDue(task.scheduled_for);
                      const statusLabel =
                        task.status === 'in_progress'
                          ? t('admin.woStatusInProgress')
                          : t('admin.woStatusOpen');
                      return (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => {
                            setFocusWorkOrderId(task.id);
                            navigateAdminSection('мои_задачи');
                          }}
                          className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-hover/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                          aria-label={`${task.title}. ${statusLabel}. ${due.label}`}
                        >
                          {overviewTaskStatusIcon(task.status)}
                          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                            {task.title}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                              due.tone === 'success'
                                ? 'bg-success-bg text-success'
                                : due.tone === 'warning'
                                  ? 'bg-warning-bg text-warning'
                                  : 'bg-accent-bg text-accent'
                            }`}
                          >
                            <CalendarDays className="h-3 w-3" aria-hidden strokeWidth={1.75} />
                            {due.label}
                          </span>
                          <span className="text-sm text-muted" aria-hidden>
                            →
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </AdminCard>
            ) : null}
          </div>
        );
      }

      // =============================================================
      // КВАРТИРЫ
      // =============================================================
      case 'квартиры': {
        const aptRegistryIconBtnClass =
          'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2';
        const aptRegistryActions = (
          <>
            {canManageCriticalAccess ? (
              <button
                type="button"
                onClick={startNewProp}
                title={t('admin.addApartment')}
                aria-label={t('admin.addApartment')}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent text-white hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2"
              >
                <Plus className="h-5 w-5" strokeWidth={2} aria-hidden />
              </button>
            ) : null}
            {!isEngineerRole ? (
              <>
                <button
                  type="button"
                  onClick={() => exportRegistry('csv')}
                  title={t('registry.exportCsv')}
                  aria-label={t('registry.exportCsv')}
                  aria-busy={registryExportBusy === 'csv'}
                  disabled={Boolean(registryExportBusy)}
                  className={`${aptRegistryIconBtnClass} disabled:cursor-wait disabled:opacity-60`}
                >
                  {registryExportBusy === 'csv' ? (
                    <Loader2 className="h-5 w-5 animate-spin text-emerald-600" strokeWidth={1.75} aria-hidden />
                  ) : (
                    <FileSpreadsheet className="h-5 w-5 text-emerald-600" strokeWidth={1.75} aria-hidden />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => exportRegistry('pdf')}
                  title={t('registry.exportPdf')}
                  aria-label={t('registry.exportPdf')}
                  aria-busy={registryExportBusy === 'pdf'}
                  disabled={Boolean(registryExportBusy)}
                  className={`${aptRegistryIconBtnClass} disabled:cursor-wait disabled:opacity-60`}
                >
                  {registryExportBusy === 'pdf' ? (
                    <Loader2 className="h-5 w-5 animate-spin text-red-600" strokeWidth={1.75} aria-hidden />
                  ) : (
                    <FileText className="h-5 w-5 text-red-600" strokeWidth={1.75} aria-hidden />
                  )}
                </button>
              </>
            ) : null}
          </>
        );
        return (
          <div className="space-y-3">
            {isEngineerRole ? (
              <p className="text-sm text-secondary">{t('admin.engineerApartmentsLead')}</p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2 md:hidden">
              <input
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2.5 text-base text-foreground placeholder:text-placeholder"
                placeholder={isEngineerRole ? t('admin.engineerSearchApts') : t('common.search')}
                value={aptSearch}
                onChange={(e) => setAptSearch(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setAptFiltersOpen((v) => !v)}
                className={`min-h-11 shrink-0 rounded-lg border px-3 py-2 text-sm ${
                  aptFiltersOpen || aptFiltersActive
                    ? 'border-accent/30 bg-accent-bg text-accent'
                    : 'border-border bg-surface text-secondary'
                }`}
              >
                {t('common.filters')}
                {aptFiltersActive ? ' •' : ''}
              </button>
              <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:ml-auto sm:w-auto">
                {aptRegistryActions}
              </div>
            </div>

            {/* ФОРМА ДОБАВЛЕНИЯ/РЕДАКТИРОВАНИЯ */}
            {showPropForm && (
              <form onSubmit={handleSaveProp} className={`mb-4 ${adminFormPanelClass}`}>
                <h3 className="text-sm font-semibold text-foreground">
                  {editingProp ? t('admin.editApt') : t('admin.newApt')}
                </h3>
                <p className="text-xs font-medium text-muted">{t('admin.aptGroupObject')}</p>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.phAptNo')}
                    <input className={adminFieldClass}
                      value={propForm.apartment_number}
                      onChange={(e) => setPropForm({ ...propForm, apartment_number: e.target.value })} required />
                  </label>
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.phFloor')}
                    <input className={adminFieldClass}
                      type="number" value={propForm.floor}
                      onChange={(e) => setPropForm({ ...propForm, floor: e.target.value })} />
                  </label>
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.phArea')}
                    <input className={adminFieldClass}
                      type="number" value={propForm.area_sqm}
                      onChange={(e) => setPropForm({ ...propForm, area_sqm: e.target.value })} />
                  </label>
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.aptApartmentStatus')}
                    <select className={adminFieldClass}
                      value={propForm.status}
                      onChange={(e) => setPropForm({ ...propForm, status: e.target.value })}>
                      <option value="в собственности">{t('account.owned')}</option>
                      <option value="на продаже">{t('account.forSale')}</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-secondary">
                    {t('admin.aptOccupancyMode')}
                    <select className={adminFieldClass}
                      value={propForm.occupancy_status}
                      onChange={(e) => setPropForm({ ...propForm, occupancy_status: e.target.value })}>
                      <option value="owner">{t('status.occOwner')}</option>
                      <option value="standby">{t('status.occStandby')}</option>
                      <option value="rented">{t('status.occRented')}</option>
                    </select>
                  </label>
                </div>
                <p className="text-xs font-medium text-muted">{t('admin.aptGroupOwner')}</p>
                <div className="rounded-lg border border-border bg-background/60 px-3 py-3 text-sm text-secondary">
                  <p className="text-xs text-muted">{t('admin.aptOwnerBookOnly')}</p>
                  <p className="mt-2 font-medium text-foreground">
                    {(propForm.owner_name || '').trim() || '—'}
                  </p>
                  <p className="text-xs">
                    {(propForm.owner_email || '').trim() || '—'}
                    {propForm.owner_phone?.trim() ? ` · ${propForm.owner_phone.trim()}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {propForm.owner_type}
                    {propForm.company_name?.trim() ? ` · ${propForm.company_name.trim()}` : ''}
                  </p>
                  {canManageCriticalAccess ? (
                    <button
                      type="button"
                      className="mt-2 text-xs font-medium text-accent hover:underline"
                      onClick={() => navigateAdminSection('книга')}
                    >
                      {t('admin.aptOpenBook')}
                    </button>
                  ) : null}
                </div>
                {editingProp ? (
                  <p className="text-xs text-secondary">
                    {t('admin.debt')}: {money(sfDebtOf(editingProp))} · {t('admin.overpay')}:{' '}
                    {money(supportOverpayment(editingProp.overpayment))}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={adminBtnPrimaryClass}>{t('common.save')}</button>
                  <button type="button" onClick={() => setShowPropForm(false)} className={adminBtnSecondaryClass}>
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            )}

            <div className={`space-y-2 ${aptFiltersOpen ? 'block' : 'hidden'} md:block`}>
              <AdminUtilityRegisterFiltersBar
                search={{
                  value: aptSearch,
                  onChange: setAptSearch,
                  placeholder: isEngineerRole ? t('admin.engineerSearchApts') : t('admin.searchApts'),
                  label: t('admin.utilRegFilterSearch'),
                }}
                section={{
                  value: aptSectionFilter,
                  onChange: (section) => {
                    setAptSectionFilter(section);
                    if (section && aptBlockFilter && !listBlocksFromProperties(properties, section).includes(aptBlockFilter)) {
                      setAptBlockFilter('');
                    }
                  },
                  options: aptSectionOptions.map((s) => ({ value: s, label: s })),
                }}
                block={{
                  value: aptBlockFilter,
                  onChange: setAptBlockFilter,
                  options: aptBlockOptions.map((b) => ({ value: b, label: b })),
                }}
                extras={
                  <>
                    <label className={utilityRegisterFilterLabelClass}>
                      {t('form.colFloor')}
                      <select
                        value={aptFloorFilter}
                        onChange={(e) => setAptFloorFilter(e.target.value)}
                        className={utilityRegisterFilterSelectClass}
                      >
                        <option value="">{t('form.allFloors')}</option>
                        {uniqueFloors.map((f) => (
                          <option key={f} value={String(f)}>
                            {t('form.floorN', { n: f })}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!isEngineerRole ? (
                      <label className={utilityRegisterFilterLabelClass}>
                        {t('account.debt')}
                        <select
                          value={aptDebtFilter}
                          onChange={(e) => setAptDebtFilter(e.target.value)}
                          className={utilityRegisterFilterSelectClass}
                        >
                          <option value="">{t('form.anyDebt')}</option>
                          <option value="has_debt">{t('form.hasDebt')}</option>
                          <option value="no_debt">{t('form.noDebt')}</option>
                          <option value="debt_50">{t('form.debt50')}</option>
                          <option value="debt_100">{t('form.debt100')}</option>
                        </select>
                      </label>
                    ) : null}
                    <label className={utilityRegisterFilterLabelClass}>
                      {t('admin.aptColLiving')}
                      <select
                        value={aptOccupancyFilter}
                        onChange={(e) => setAptOccupancyFilter(e.target.value)}
                        className={utilityRegisterFilterSelectClass}
                      >
                        <option value="">{t('form.anyMode')}</option>
                        <option value="owner">{t('status.occOwner')}</option>
                        <option value="standby">{t('status.occStandby')}</option>
                        <option value="rented">{t('status.occRented')}</option>
                      </select>
                    </label>
                    <label className={utilityRegisterFilterLabelClass}>
                      {t('admin.utilRegFilterSort')}
                      <select
                        value={aptSort}
                        onChange={(e) => setAptSort(e.target.value)}
                        className={utilityRegisterFilterSelectWideClass}
                      >
                        <option value="section_apartment">{t('admin.utilRegSortSectionApt')}</option>
                        <option value="apartment_number_asc">{t('form.sortAptAsc')}</option>
                        <option value="apartment_number_desc">{t('form.sortAptDesc')}</option>
                        {!isEngineerRole ? (
                          <>
                            <option value="debt_desc">{t('form.sortDebtDesc')}</option>
                            <option value="debt_asc">{t('form.sortDebtAsc')}</option>
                          </>
                        ) : null}
                        <option value="area_desc">{t('form.sortAreaDesc')}</option>
                        <option value="area_asc">{t('form.sortAreaAsc')}</option>
                        {!isEngineerRole ? (
                          <>
                            <option value="owner_asc">{t('form.sortOwner')}</option>
                            <option value="pets_first">{t('form.sortPetsFirst')}</option>
                          </>
                        ) : null}
                      </select>
                    </label>
                  </>
                }
                reset={{
                  disabled: !aptFiltersActive,
                  onClick: clearAptFilters,
                }}
                trailingActions={<div className="hidden md:flex flex-wrap items-center gap-2">{aptRegistryActions}</div>}
              />
            </div>

            <details
              className="rounded-[14px] border border-border bg-surface-secondary/40 px-3 py-2"
              open={aptMoreFiltersCount > 0}
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-secondary marker:content-none [&::-webkit-details-marker]:hidden">
                <span className="inline-flex min-w-0 items-center">
                  {t('admin.aptMoreFilters')}
                  {aptMoreFiltersCount > 0 ? (
                    <span className="ml-2 rounded-full bg-accent-bg px-2 py-0.5 text-xs text-accent">
                      {aptMoreFiltersCount}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-xs font-normal tabular-nums text-muted">
                  {t('admin.shownOf', { n: filteredProperties.length, total: properties.length })}
                </span>
              </summary>
              <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-2">
                <label className={utilityRegisterFilterLabelClass}>
                  {t('admin.status')}
                  <select
                    value={aptStatusFilter}
                    onChange={(e) => setAptStatusFilter(e.target.value)}
                    className={utilityRegisterFilterSelectClass}
                  >
                    <option value="">{t('form.anyStatus')}</option>
                    <option value="в собственности">{t('account.owned')}</option>
                    <option value="на продаже">{t('account.forSale')}</option>
                  </select>
                </label>
                <label className={utilityRegisterFilterLabelClass}>
                  {t('account.colType')}
                  <select
                    value={aptOwnerTypeFilter}
                    onChange={(e) => setAptOwnerTypeFilter(e.target.value)}
                    className={utilityRegisterFilterSelectClass}
                  >
                    <option value="">{t('form.anyOwnerType')}</option>
                    <option value="физическое лицо">{t('ownerType.personShort')}</option>
                    <option value="юридическое лицо">{t('ownerType.companyShort')}</option>
                  </select>
                </label>
                <label className={utilityRegisterFilterLabelClass}>
                  {t('form.allGuests')}
                  <select
                    value={aptGuestsFilter}
                    onChange={(e) => setAptGuestsFilter(e.target.value)}
                    className={utilityRegisterFilterSelectClass}
                  >
                    <option value="">{t('form.allGuests')}</option>
                    <option value="has_guests">{t('form.withGuests')}</option>
                    <option value="no_guests">{t('form.noGuests')}</option>
                  </select>
                </label>
                <label className={utilityRegisterFilterLabelClass}>
                  {t('form.allPets')}
                  <select
                    value={aptPetsFilter}
                    onChange={(e) => setAptPetsFilter(e.target.value)}
                    className={utilityRegisterFilterSelectClass}
                  >
                    <option value="">{t('form.allPets')}</option>
                    <option value="has_pets">{t('form.withPets')}</option>
                    <option value="no_pets">{t('form.noPets')}</option>
                  </select>
                </label>
              </div>
            </details>

            <div className="space-y-1.5 md:hidden">
              {filteredProperties.map((p) => {
                const debtN = sfDebtOf(p);
                const identityFull = formatPropertyIdentity(p, t);
                return (
                  <div
                    key={p.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openApartmentCard(p)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openApartmentCard(p);
                      }
                    }}
                    className={`${adminCardClass} w-full cursor-pointer px-3 py-2.5 text-left`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className="whitespace-normal break-words text-sm font-semibold text-foreground"
                          title={identityFull}
                        >
                          {identityFull}
                        </div>
                        {!isEngineerRole ? (
                          <div className="mt-0.5 text-xs text-secondary">
                            {renderApartmentOwnersListCell(p, { compact: true })}
                          </div>
                        ) : null}
                        {!isEngineerRole ? (
                          <div
                            className={`mt-0.5 text-[11px] tabular-nums whitespace-nowrap ${
                              debtN > 0 ? 'font-medium text-danger' : 'text-muted'
                            }`}
                          >
                            {money(debtN)}
                          </div>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {p.archived_at ? (
                          <StatusBadge label={t('admin.aptArchivedBadge')} tone="warning" />
                        ) : null}
                        <StatusBadge
                          label={occupancyLabel(p.occupancy_status)}
                          tone={p.occupancy_status === 'standby' ? 'warning' : 'info'}
                        />
                        {occupancyPeriodForProperty(p) ? (
                          <p className="max-w-[9rem] text-right text-[10px] text-muted">
                            {occupancyPeriodForProperty(p)}
                          </p>
                        ) : null}
                        {canManageCriticalAccess ? (
                          <div className="flex gap-1 pt-0.5">
                            <button
                              type="button"
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-accent hover:bg-hover"
                              aria-label={t('admin.aptEditInBook')}
                              title={t('admin.aptEditInBook')}
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditProp(p);
                              }}
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                            </button>
                            {!p.archived_at ? (
                              <button
                                type="button"
                                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-danger hover:bg-hover"
                                aria-label={t('admin.aptDelete')}
                                title={t('admin.aptDelete')}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteProp(p.id);
                                }}
                              >
                                <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <AdminTableShell className="hidden md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className={adminTableHeadRowClass}>
                    <th className={`${adminTableCellClass} text-left`}>{t('admin.aptColApt')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.aptColSectionBlock')}</th>
                    {!isEngineerRole ? (
                      <th className={`${adminTableCellClass} text-left`}>{t('form.colOwner')}</th>
                    ) : null}
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.aptColArea')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('form.colFloor')}</th>
                    <th className={`${adminTableCellClass} text-center`}>{t('admin.aptColLiving')}</th>
                    {!isEngineerRole ? (
                      <th className={`${adminTableCellClass} text-center`}>{t('admin.aptColDebt')}</th>
                    ) : null}
                    {canManageCriticalAccess ? (
                      <th className={`${adminTableCellClass} text-center`}>{t('admin.uaColActions')}</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {filteredProperties.map((p) => {
                    const debtN = sfDebtOf(p);
                    const identityFull = formatPropertyIdentity(p, t);
                    const sectionBlock = formatSupportFeeSectionBlock(
                      String(p.section_code ?? ''),
                      String(p.block_code ?? ''),
                    );
                    const areaLabel = formatAreaSqm(p.area_sqm, locale);
                    return (
                      <tr
                        key={p.id}
                        className={`${adminTableRowClass} cursor-pointer`}
                        onClick={() => openApartmentCard(p)}
                      >
                        <td className={`${adminTableCellClass} min-w-0 max-w-[18rem] text-left font-semibold text-foreground`}>
                          <span className="whitespace-normal break-words" title={identityFull} aria-label={identityFull}>
                            {identityFull}
                          </span>
                          {p.archived_at ? (
                            <span className="ml-2 text-xs font-medium text-warning">{t('admin.aptArchivedBadge')}</span>
                          ) : null}
                        </td>
                        <td className={`${adminTableCellClass} text-center tabular-nums text-secondary`}>
                          {sectionBlock}
                        </td>
                        {!isEngineerRole ? (
                          <td className={`${adminTableCellClass} text-left`}>
                            {renderApartmentOwnersListCell(p)}
                          </td>
                        ) : null}
                        <td className={`${adminTableCellClass} text-center tabular-nums text-secondary whitespace-nowrap`}>
                          {areaLabel != null ? `${areaLabel} ${t('common.sqm')}` : '—'}
                        </td>
                        <td className={`${adminTableCellClass} text-center tabular-nums text-secondary`}>
                          {p.floor ?? '—'}
                        </td>
                        <td className={`${adminTableCellClass} text-center`}>
                          <StatusBadge
                            label={occupancyLabel(p.occupancy_status)}
                            tone={p.occupancy_status === 'standby' ? 'warning' : 'info'}
                          />
                          {occupancyPeriodForProperty(p) ? (
                            <p className="mt-1 text-[11px] text-muted">{occupancyPeriodForProperty(p)}</p>
                          ) : null}
                        </td>
                        {!isEngineerRole ? (
                          <td
                            className={`${adminTableCellClass} text-center tabular-nums whitespace-nowrap ${
                              debtN > 0 ? 'font-medium text-danger' : 'text-secondary'
                            }`}
                          >
                            {money(debtN)}
                          </td>
                        ) : null}
                        {canManageCriticalAccess ? (
                          <td className={adminTableCellClass}>
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-accent hover:bg-hover"
                                aria-label={t('admin.aptEditInBook')}
                                title={t('admin.aptEditInBook')}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startEditProp(p);
                                }}
                              >
                                <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                              </button>
                              {!p.archived_at ? (
                                <button
                                  type="button"
                                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-danger hover:bg-hover"
                                  aria-label={t('admin.aptDelete')}
                                  title={t('admin.aptDelete')}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleDeleteProp(p.id);
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </AdminTableShell>

            {filteredProperties.length > 0 ? (
              <p className="text-xs text-muted">{t('admin.aptShownFooter', { n: filteredProperties.length })}</p>
            ) : null}

            {properties.length === 0 ? (
              <AdminEmptyState
                title={t('admin.aptNone')}
                action={canManageCriticalAccess
                  ? <button type="button" onClick={startNewProp} className={adminBtnPrimaryClass}>{t('admin.addPlus')}</button>
                  : undefined}
              />
            ) : filteredProperties.length === 0 ? (
              <AdminEmptyState title={t('admin.noAptsFilter')} />
            ) : null}

          </div>
        );
      }

      // =============================================================
      // ЗАЯВКИ
      // =============================================================
      case 'смены':
        return (
          <>
            <AdminOwnershipTransfers
              supabase={supabase}
              properties={properties.map((p) => ({
                id: p.id,
                apartment_number: p.apartment_number,
                ideal_parts_percent: p.ideal_parts_percent,
                section_code: p.section_code,
                block_code: p.block_code,
                owner_name: p.owner_name,
              }))}
              canManage={canManageCriticalAccess}
              propertyLabel={propertyFullById}
              sessionEmail={sessionEmail}
              onChanged={loadAll}
              onError={setError}
              initialStatusFilter={
                searchParams.get('filter') === 'pending' ? 'pending' : 'all'
              }
              onOpenBook={openUaBookOverlay}
            />
            {uaBookOverlayPropertyId !== '' ? (
              <AdminPropertyBook
                presentation="cardOverlay"
                supabase={supabase}
                properties={properties}
                staffRole={staffRole}
                focusPropertyId={uaBookOverlayPropertyId}
                focusToken={uaBookOverlayToken}
                onDeepLinkCardClose={closeUaBookOverlay}
              />
            ) : null}
          </>
        );

      case 'заявки': {
        const requestDetail = requests.find((r) => r.id === requestDetailId) ?? null;
        const requestStatusTone = (status: string | null): 'warning' | 'info' | 'success' | 'danger' => {
          if (status === 'в работе') return 'info';
          if (status === 'выполнена') return 'success';
          if (status === 'отклонена') return 'danger';
          return 'warning';
        };
        const woStatusLabel = (status: string) => {
          if (status === 'completed') return t('admin.woStatusCompletedShort');
          if (status === 'in_progress') return t('admin.woStatusProgressShort');
          if (status === 'cancelled') return t('admin.woStatusCancelledShort');
          return t('admin.woStatusOpenShort');
        };
        const requestListPreview = (subject: string | null | undefined, description: string | null | undefined) => {
          const preview = String(description ?? '').replace(/\s+/g, ' ').trim();
          if (!preview) return null;
          const subj = String(subject ?? '').replace(/\s+/g, ' ').trim();
          if (subj && preview.toLowerCase() === subj.toLowerCase()) return null;
          return preview;
        };
        return (
          <div className="space-y-4">
            <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {reqActiveFiltersCount > 0 ? (
                  <AdminSecondaryButton type="button" onClick={clearReqFilters}>
                    {t('admin.resetN', { n: reqActiveFiltersCount })}
                  </AdminSecondaryButton>
                ) : null}
                <p className="text-sm text-secondary">
                  {t('admin.shownOf', { n: filteredRequests.length, total: requests.length })}
                </p>
              </div>

              <div className="flex gap-2 md:hidden">
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                    aria-hidden
                    strokeWidth={1.75}
                  />
                  <input
                    className={`${adminFieldClass} pl-9`}
                    placeholder={t('common.search')}
                    value={reqSearch}
                    onChange={(e) => setReqSearch(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setReqFiltersOpen((v) => !v)}
                  className={`shrink-0 rounded-lg border px-3 py-2 text-sm ${
                    reqFiltersOpen || reqActiveFiltersCount > 0
                      ? 'border-accent/30 bg-accent-bg text-accent'
                      : 'border-border bg-surface text-secondary'
                  }`}
                >
                  {t('common.filters')}
                  {reqActiveFiltersCount > 0 ? ` ${reqActiveFiltersCount}` : ''}
                </button>
              </div>

              <div className="relative hidden md:block">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                  aria-hidden
                  strokeWidth={1.75}
                />
                <input
                  className={`${adminFieldClass} pl-9`}
                  placeholder={t('common.search')}
                  value={reqSearch}
                  onChange={(e) => setReqSearch(e.target.value)}
                />
              </div>

              <div
                className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-4 ${
                  reqFiltersOpen ? 'grid' : 'hidden md:grid'
                }`}
              >
                <select
                  value={reqStatusFilter}
                  onChange={(e) => setReqStatusFilter(e.target.value)}
                  className={adminFieldClass}
                >
                  <option value="">{t('form.allStatuses')}</option>
                  <option value="новая">{t('status.reqNew')}</option>
                  <option value="в работе">{t('status.reqWork')}</option>
                  <option value="выполнена">{t('status.reqDone')}</option>
                  <option value="отклонена">{t('status.reqReject')}</option>
                </select>
                <select
                  value={reqCategoryFilter}
                  onChange={(e) => setReqCategoryFilter(e.target.value)}
                  className={adminFieldClass}
                >
                  <option value="">{t('form.allCategories')}</option>
                  {REQUEST_WORK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {labelCategory(cat, t)}
                    </option>
                  ))}
                </select>
                <select
                  value={reqPriorityFilter}
                  onChange={(e) => setReqPriorityFilter(e.target.value)}
                  className={adminFieldClass}
                >
                  <option value="">{t('form.anyPriority')}</option>
                  <option value="низкий">{t('status.prioLow')}</option>
                  <option value="средний">{t('status.prioMid')}</option>
                  <option value="высокий">{t('status.prioHigh')}</option>
                </select>
                <ApartmentCombobox
                  properties={properties}
                  value={reqAptFilter ? Number(reqAptFilter) : ''}
                  onChange={(id) => setReqAptFilter(id === '' ? '' : String(id))}
                />
              </div>

              {requests.length === 0 ? (
                <AdminEmptyState title={t('account.noRequestsYet')} />
              ) : filteredRequests.length === 0 ? (
                <AdminEmptyState title={t('admin.noAptsFilter')} />
              ) : (
                <>
                  <div className="space-y-2 md:hidden">
                    {filteredRequests.map((r) => {
                      const preview = requestListPreview(r.subject, r.description);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setRequestDetailId(r.id)}
                          className="w-full rounded-[14px] border border-border bg-surface p-3 text-left"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs text-muted">
                              {formatOwnerDateTime(r.created_at, locale)}
                            </span>
                            <StatusBadge
                              label={labelRequestStatus(r.status, t)}
                              tone={requestStatusTone(r.status)}
                            />
                          </div>
                          <div className="mt-1 truncate text-sm font-medium text-foreground">
                            {r.subject || '—'}
                          </div>
                          {preview ? (
                            <div className="truncate text-xs text-secondary">{preview}</div>
                          ) : null}
                          <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                            {(() => {
                              const prop = properties.find((p) => p.id === r.property_id);
                              return prop ? (
                                <PropertyIdentityLink
                                  property={prop}
                                  module="requests"
                                  compact
                                  className="truncate text-xs"
                                />
                              ) : (
                                <span className="truncate">{propertyFullById(r.property_id ?? 0)}</span>
                              );
                            })()}
                            {r.photo_url ? (
                              <span className="shrink-0">{t('admin.reqPhoto')}</span>
                            ) : null}
                          </div>
                          <div className="mt-1 truncate text-xs text-secondary">
                            {t('admin.woAssignee')}:{' '}
                            {requestAssigneeById[r.id] || t('admin.woUnassigned')}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[840px] text-sm">
                      <thead>
                        <tr className={adminTableHeadRowClass}>
                          <th className={adminTableCellClass}>{t('admin.date')}</th>
                          <th className={adminTableCellClass}>{t('admin.aptLabel')}</th>
                          <th className={adminTableCellClass}>{t('account.subject')}</th>
                          <th className={adminTableCellClass}>{t('admin.woAssignee')}</th>
                          <th className={adminTableCellClass}>{t('admin.status')}</th>
                          <th className={adminTableCellClass}>{t('admin.reqPhoto')}</th>
                          <th className={adminTableCellClass}>{t('admin.reqActionCol')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRequests.map((r) => {
                          const preview = requestListPreview(r.subject, r.description);
                          return (
                            <tr key={r.id} className={adminTableRowClass}>
                              <td
                                className={`${adminTableCellClass} whitespace-nowrap text-xs text-muted`}
                              >
                                {formatOwnerDateTime(r.created_at, locale)}
                              </td>
                              <td className={`${adminTableCellClass} max-w-[14rem]`}>
                                <div className="truncate">
                                  {(() => {
                                    const prop = properties.find((p) => p.id === r.property_id);
                                    return prop ? (
                                      <PropertyIdentityLink property={prop} module="requests" />
                                    ) : (
                                      propertyFullById(r.property_id ?? 0)
                                    );
                                  })()}
                                </div>
                              </td>
                              <td className={adminTableCellClass}>
                                <div className="max-w-md truncate font-medium text-foreground">
                                  {r.subject || '—'}
                                </div>
                                {preview ? (
                                  <div className="max-w-md truncate text-xs text-secondary">
                                    {preview}
                                  </div>
                                ) : null}
                              </td>
                              <td className={`${adminTableCellClass} max-w-[10rem] text-xs text-secondary`}>
                                <span className="truncate block">
                                  {requestAssigneeById[r.id] || t('admin.woUnassigned')}
                                </span>
                              </td>
                              <td className={adminTableCellClass}>
                                <StatusBadge
                                  label={labelRequestStatus(r.status, t)}
                                  tone={requestStatusTone(r.status)}
                                />
                              </td>
                              <td className={`${adminTableCellClass} text-xs text-muted`}>
                                {r.photo_url ? t('admin.reqPhoto') : '—'}
                              </td>
                              <td className={adminTableCellClass}>
                                <button
                                  type="button"
                                  onClick={() => setRequestDetailId(r.id)}
                                  className={adminBtnTertiaryClass}
                                >
                                  {t('admin.reqDetails')}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
            {requestDetail ? (
              <div className={adminModalOverlayClass} onClick={() => setRequestDetailId(null)}>
                <div className={`${adminModalPanelClass} max-w-lg`} onClick={(e) => e.stopPropagation()}>
                  <div className={adminModalHeaderClass}>
                    <div className="min-w-0">
                      <h3 className="truncate text-lg font-semibold text-foreground">{requestDetail.subject || '—'}</h3>
                      <p className="mt-0.5 text-sm text-secondary">
                        {(() => {
                          const prop = properties.find((p) => p.id === requestDetail.property_id);
                          return prop ? (
                            <PropertyIdentityLink property={prop} module="requests" showOpenAction />
                          ) : (
                            propertyFullById(requestDetail.property_id ?? 0)
                          );
                        })()}
                      </p>
                    </div>
                    <button type="button" onClick={() => setRequestDetailId(null)} className={adminBtnSecondaryClass}>
                      {t('common.close')}
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge label={labelRequestStatus(requestDetail.status, t)} tone={requestStatusTone(requestDetail.status)} />
                      <span className="text-xs text-muted">{labelCategory(requestDetail.category, t)}</span>
                      <span className={`text-xs rounded-full border px-2 py-0.5 ${priorityClass(requestDetail.priority)}`}>
                        {labelPriority(requestDetail.priority, t)}
                      </span>
                    </div>
                    <p className="text-sm text-secondary">
                      {t('admin.woAssignee')}:{' '}
                      <span className="font-medium text-foreground">
                        {requestAssigneeById[requestDetail.id] ||
                          requestLinkedWos.find((wo) => wo.assignee_name)?.assignee_name ||
                          t('admin.woUnassigned')}
                      </span>
                    </p>
                    <div className="text-sm text-foreground">
                      <div>{requestDetail.owner_name || '—'}</div>
                      {requestDetail.owner_phone ? (
                        <div className="text-secondary">{t('form.tel', { n: requestDetail.owner_phone })}</div>
                      ) : null}
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-secondary">{requestDetail.description || '—'}</p>
                    {requestDetail.photo_url ? (
                      <SignedStorageLink stored={requestDetail.photo_url} className="text-sm text-accent hover:underline">
                        {t('form.photo')}
                      </SignedStorageLink>
                    ) : null}
                    <div className="text-xs text-muted">{formatOwnerDateTime(requestDetail.created_at, locale)}</div>
                    <div>
                      <p className="mb-2 text-xs font-medium text-secondary">{t('admin.reqLinkedWorkOrders')}</p>
                      {requestLinkedWos.length === 0 ? (
                        <p className="text-sm text-muted">{t('admin.reqNoLinkedWo')}</p>
                      ) : (
                        <div className="space-y-2">
                          {requestLinkedWos.map((wo) => (
                            <div
                              key={wo.id}
                              className="rounded-[12px] border border-border bg-surface-secondary/80 p-3 text-sm text-secondary"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-foreground">{wo.title}</span>
                                <StatusBadge label={woStatusLabel(wo.status)} tone={wo.status === 'completed' ? 'success' : 'info'} />
                              </div>
                              <p className="mt-1 text-xs text-muted">
                                {t('admin.woAssignee')}: {wo.assignee_name || t('admin.woUnassigned')}
                                {wo.completed_at
                                  ? ` · ${formatOwnerDateTime(wo.completed_at, locale)}`
                                  : ''}
                              </p>
                              {wo.completion_note ? (
                                <p className="mt-1 whitespace-pre-wrap text-sm">{wo.completion_note}</p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    {requestDetail.status === 'выполнена' &&
                    canManageCriticalAccess &&
                    requestLinkedWos.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        <AdminSecondaryButton
                          type="button"
                          disabled={requestLifecycleBusy}
                          onClick={() => void handleReturnRequestToWork(requestDetail.id)}
                        >
                          {t('admin.reqReturnToWork')}
                        </AdminSecondaryButton>
                      </div>
                    ) : null}
                    <div>
                      <label className="mb-1 block text-xs text-secondary">{t('admin.status')}</label>
                      <select
                        value={requestDetail.status ?? 'новая'}
                        onChange={(e) => handleUpdateRequestStatus(requestDetail.id, e.target.value)}
                        className={adminFieldClass}
                      >
                        <option value="новая">{t('status.reqNew')}</option>
                        <option value="в работе">{t('status.reqWork')}</option>
                        <option value="выполнена">{t('status.reqDone')}</option>
                        <option value="отклонена">{t('status.reqReject')}</option>
                      </select>
                    </div>
                    <div className="border-t border-border pt-4 space-y-3">
                      {showWorkOrdersAdmin &&
                      requestDetail.status !== 'выполнена' &&
                      requestDetail.status !== 'отклонена' ? (
                        <AdminSecondaryButton
                          type="button"
                          onClick={() => {
                            const id = requestDetail.id;
                            setRequestDetailId(null);
                            const params = new URLSearchParams(searchParams.toString());
                            params.set('section', 'рабочие_задачи');
                            params.set('fromRequest', String(id));
                            router.replace(`${pathname}?${params.toString()}`);
                          }}
                        >
                          {t('admin.woCreateFromRequest')}
                        </AdminSecondaryButton>
                      ) : null}
                      <button type="button" onClick={() => handleDeleteRequest(requestDetail.id)} className="text-sm text-danger hover:underline">
                        {t('common.delete')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        );
      }

      case 'рабочие_задачи': {
        const fromRequestRaw = searchParams.get('fromRequest');
        const fromRequestId = fromRequestRaw && /^\d+$/.test(fromRequestRaw) ? Number(fromRequestRaw) : null;
        return (
          <AdminWorkOrders
            supabase={supabase}
            properties={properties}
            staff={staff}
            locale={locale}
            fromRequestId={fromRequestId}
            onClearFromRequest={() => {
              const params = new URLSearchParams(searchParams.toString());
              params.delete('fromRequest');
              const qs = params.toString();
              router.replace(qs ? `${pathname}?${qs}` : pathname);
            }}
          />
        );
      }

      case 'мои_задачи':
        return (
          <AdminMyTasks
            supabase={supabase}
            locale={locale}
            properties={properties}
            // Claimable pool lives in «Доступные заявки»; complex admin uses «Заявки».
            showAvailablePool={false}
            selfAssigneeName={
              staff.find((s) => String(s.id) === String(staffId))?.name?.trim() ||
              sessionEmail ||
              null
            }
            initialExpandedId={searchParams.get('wo') || focusWorkOrderId}
            initialPanel="tasks"
            initialFilter={searchParams.get('filter')}
            onAddExpense={(workOrderId) => {
              const params = new URLSearchParams(searchParams.toString());
              params.set('section', 'мои_расходы');
              params.set('wo', workOrderId);
              params.set('form', '1');
              params.set('from', 'мои_задачи');
              router.push(`${pathname}?${params.toString()}`, { scroll: false });
            }}
          />
        );

      case 'доступные_заявки':
        return (
          <AdminMyTasks
            supabase={supabase}
            locale={locale}
            properties={properties}
            showAvailablePool
            poolOnly
            selfAssigneeName={
              staff.find((s) => String(s.id) === String(staffId))?.name?.trim() ||
              sessionEmail ||
              null
            }
            onClaimedNavigateToTasks={() => {
              const params = new URLSearchParams(searchParams.toString());
              params.set('section', 'мои_задачи');
              params.delete('panel');
              params.delete('filter');
              params.delete('wo');
              router.push(`${pathname}?${params.toString()}`, { scroll: false });
            }}
          />
        );

      case 'мои_расходы':
        return (
          <AdminEngineerExpenses
            supabase={supabase}
            properties={properties}
            locale={locale}
            sessionEmail={sessionEmail}
            cabinetRole={workplaceFieldExpenseRole}
            primaryFieldRole={primaryFieldExpenseRole}
            initialWorkOrderId={searchParams.get('wo')}
            openFormOnMount={searchParams.get('form') === '1' || Boolean(searchParams.get('wo'))}
            onReturnToTask={(workOrderId) => {
              const params = new URLSearchParams(searchParams.toString());
              const from = searchParams.get('from');
              // Prefer the origin section when it can reopen the same WO card.
              if (from === 'интернет' && visibleSectionSet.has('интернет')) {
                params.set('section', 'интернет');
              } else {
                params.set('section', 'мои_задачи');
              }
              params.set('wo', workOrderId);
              params.delete('form');
              params.delete('from');
              router.push(`${pathname}?${params.toString()}`, { scroll: false });
            }}
          />
        );

      case 'показания': {
        const util =
          searchParams.get('u') === 'electricity' ? 'electricity' : 'water';
        const waterPropertyRaw = Number(searchParams.get('property') ?? '');
        const waterFocusProperty =
          Number.isFinite(waterPropertyRaw) && waterPropertyRaw > 0 ? waterPropertyRaw : '';
        const readingTab = searchParams.get('tab') || 'readings';
        return (
          <AdminEngineerReadings
            utility={util}
            onUtilityChange={(next) => {
              const params = new URLSearchParams(searchParams.toString());
              params.set('section', 'показания');
              params.set('u', next);
              params.set('tab', 'readings');
              params.delete('property');
              router.push(`${pathname}?${params.toString()}`, { scroll: false });
            }}
            waterPanel={
              <AdminWater
                supabase={supabase}
                properties={propertiesForApartmentRegisters}
                staffRole={staffRole}
                staffRoles={staffRolesAll}
                staffActive={staffActive}
                waterMode={waterMode}
                canChangeWaterMode={false}
                tab={readingTab}
                fieldOnly
                onTabChange={(next) => {
                  const params = new URLSearchParams(searchParams.toString());
                  params.set('section', 'показания');
                  params.set('u', 'water');
                  params.set('tab', next);
                  router.push(`${pathname}?${params.toString()}`, { scroll: false });
                }}
                focusPropertyId={waterFocusProperty}
                onPropertyChange={(id) => {
                  if (typeof window === 'undefined') return;
                  const params = new URLSearchParams(window.location.search);
                  params.set('section', 'показания');
                  params.set('u', 'water');
                  if (id === '' || id == null) params.delete('property');
                  else params.set('property', String(id));
                  const qs = params.toString();
                  window.history.replaceState(window.history.state, '', qs ? `${pathname}?${qs}` : pathname);
                }}
              />
            }
            electricityPanel={
              <AdminEngineerElectricityField
                supabase={supabase}
                properties={propertiesForApartmentRegisters}
                canOperate={staffRolesAll.some((r) => canSubmitElectricityStaff(r, staffActive))}
                canSubmit={staffRolesAll.some((r) => canSubmitElectricityStaff(r, staffActive))}
                canAssignMeter={staffRolesAll.some((r) => canManageElectricityMeter(r, staffActive))}
                tab={readingTab}
                onTabChange={(next) => {
                  const params = new URLSearchParams(searchParams.toString());
                  params.set('section', 'показания');
                  params.set('u', 'electricity');
                  params.set('tab', next);
                  router.push(`${pathname}?${params.toString()}`, { scroll: false });
                }}
              />
            }
          />
        );
      }

      // =============================================================
      // СЧЁТЧИКИ
      // =============================================================
      case 'вода': {
        const waterPropertyRaw = Number(searchParams.get('property') ?? '');
        const waterFocusProperty =
          Number.isFinite(waterPropertyRaw) && waterPropertyRaw > 0 ? waterPropertyRaw : '';
        return (
          <AdminWater
            supabase={supabase}
            properties={propertiesForApartmentRegisters}
            staffRole={staffRole}
            staffRoles={staffRolesAll}
            staffActive={staffActive}
            waterMode={waterMode}
            canChangeWaterMode={canChangeUtilityMode && !isEngineerRole}
            onSaveWaterMode={handleSaveWaterMode}
            tab={isEngineerRole ? searchParams.get('tab') || 'readings' : searchParams.get('tab')}
            fieldOnly={isEngineerRole}
            onTabChange={(next) => openUtilityTab('вода', next)}
            focusPropertyId={waterFocusProperty}
            onPropertyChange={(id) => {
              // history.replaceState only — router.replace races and can resurrect `property` after «К реестру».
              if (typeof window === 'undefined') return;
              const params = new URLSearchParams(window.location.search);
              params.set('section', 'вода');
              if (id === '' || id == null) params.delete('property');
              else params.set('property', String(id));
              const qs = params.toString();
              const url = qs ? `${pathname}?${qs}` : pathname;
              window.history.replaceState(window.history.state, '', url);
            }}
          />
        );
      }

      case 'капремонт': {
        const capitalTabRaw = searchParams.get('tab');
        const capitalPanel = capitalTabRaw === 'finance' ? 'finance' : 'all';
        const capitalPropertyRaw = Number(searchParams.get('property') ?? '');
        const capitalFocusProperty =
          Number.isFinite(capitalPropertyRaw) && capitalPropertyRaw > 0 ? capitalPropertyRaw : '';
        return (
          <AdminCapital
            supabase={supabase}
            properties={propertiesForApartmentRegisters}
            staffRole={staffRole}
            panel={capitalPanel}
            tab={capitalTabRaw}
            onTabChange={(next) => openUtilityTab('капремонт', next)}
            focusPropertyId={capitalFocusProperty}
            onPropertyChange={(id) => {
              // history.replaceState only — router.replace races and can resurrect `property` after «К реестру».
              if (typeof window === 'undefined') return;
              const params = new URLSearchParams(window.location.search);
              params.set('section', 'капремонт');
              if (id === '' || id == null) params.delete('property');
              else params.set('property', String(id));
              const qs = params.toString();
              const url = qs ? `${pathname}?${qs}` : pathname;
              window.history.replaceState(window.history.state, '', url);
            }}
            onOpenTariffs={(opts) => {
              // Capital rate is edited under Тарифы → capital_repair; never invent SF policy terms.
              const params = new URLSearchParams(searchParams.toString());
              params.set('section', 'тарифы');
              params.set('tab', 'capital_repair');
              params.set('tariff', 'capital_repair');
              params.delete('property');
              if (opts?.year != null && Number.isFinite(opts.year)) {
                params.set('year', String(Math.floor(opts.year)));
              } else {
                params.delete('year');
              }
              if (opts?.focus) params.set('focus', opts.focus);
              else params.delete('focus');
              router.push(`${pathname}?${params.toString()}`, { scroll: false });
            }}
          />
        );
      }

      case 'интернет': {
        // Field engineer workplace only — admin/accountant keep Connections status column.
        if (isEngineerPrimary || (isEngineerRole && !isAdminRole && !isAccountantRole)) {
          return (
            <AdminEngineerInternet
              supabase={supabase}
              locale={locale}
              properties={properties}
              initialExpandedId={searchParams.get('wo')}
              onOpenCountChange={setInternetOpenTasks}
              onAddExpense={(workOrderId) => {
                const params = new URLSearchParams(searchParams.toString());
                params.set('section', 'мои_расходы');
                params.set('wo', workOrderId);
                params.set('form', '1');
                params.set('from', 'интернет');
                router.push(`${pathname}?${params.toString()}`, { scroll: false });
              }}
              onOpenClaimPool={() => {
                const params = new URLSearchParams(searchParams.toString());
                params.set('section', 'доступные_заявки');
                params.delete('panel');
                params.delete('wo');
                params.delete('filter');
                router.push(`${pathname}?${params.toString()}`, { scroll: false });
              }}
            />
          );
        }
        const internetTab = searchParams.get('tab');
        // Финансы → Интернет uses tab=finance (payments only, ff* filters).
        // Legacy tab=operations maps to connections inside AdminInternet.
        const internetPanel =
          internetTab === 'finance'
            ? 'finance'
            : internetTab === 'operations'
              ? 'operations'
              : 'all';
        const internetPropertyRaw = Number(searchParams.get('property') ?? '');
        const internetFocusProperty =
          Number.isFinite(internetPropertyRaw) && internetPropertyRaw > 0
            ? internetPropertyRaw
            : '';
        return (
          <AdminInternet
            supabase={supabase}
            properties={propertiesForApartmentRegisters}
            staffRole={staffRole}
            staffActive={staffActive}
            panel={internetPanel}
            tab={internetTab}
            onTabChange={(next) => openUtilityTab('интернет', next)}
            focusPropertyId={internetFocusProperty}
            onPropertyChange={(id) => {
              if (typeof window === 'undefined') return;
              const params = new URLSearchParams(window.location.search);
              params.set('section', 'интернет');
              if (id === '' || id == null) params.delete('property');
              else params.set('property', String(id));
              const qs = params.toString();
              const url = qs ? `${pathname}?${qs}` : pathname;
              window.history.replaceState(window.history.state, '', url);
            }}
            onOpenTasksCountChange={setInternetOpenTasks}
          />
        );
      }

      case 'блокировка':
        return (
          <AdminServiceLock
            supabase={supabase}
            properties={propertiesForApartmentRegisters}
            staffRole={staffRole}
          />
        );

      case 'книга':
        return (
          <AdminPropertyBook
            supabase={supabase}
            properties={properties}
            staffRole={staffRole}
            focusPropertyId={bookFocusPropertyId}
            focusToken={bookFocusToken}
            onDeepLinkCardClose={handleBookDeepLinkCardClose}
          />
        );

      case 'охрана':
        return (
          <AdminSecurity
            supabase={supabase}
            properties={properties}
            staffRole={staffRole}
          />
        );

      case 'уборка':
        return (
          <AdminCleaning
            supabase={supabase}
            properties={properties}
            staffRole={staffRole}
          />
        );

      case 'инвентарь':
        return <AdminInventory supabase={supabase} staffRole={staffRole} />;

      case 'моя_инвентаризация':
        return (
          <StaffInventory
            supabase={supabase}
            staffId={staffId}
            staffRole={staffRole}
            caps={inventoryStaffCaps}
          />
        );

      case 'бюджет':
        return <AdminBudget supabase={supabase} staffRole={staffRole} />;

      case 'собрания':
        return (
          <AdminDocumentsDecisions
            supabase={supabase}
            properties={properties}
            staffRole={staffRole}
            staffActive={staffActive}
            meetingsEnabled={showGeneralMeeting}
            documentsEnabled={false}
            mode="meetings"
            onRegisterLeaveGuard={(guard) => {
              sectionLeaveGuardRef.current = guard;
            }}
            onLeaveConfirmed={(nextSection) => {
              if (isAdminSection(nextSection)) {
                navigateAdminSection(nextSection, { bypassLeaveGuard: true });
              }
            }}
          />
        );

      case 'решения':
        return (
          <AdminDocumentsDecisions
            supabase={supabase}
            properties={properties}
            staffRole={staffRole}
            staffActive={staffActive}
            meetingsEnabled={showGeneralMeeting}
            documentsEnabled={false}
            mode="decisions"
          />
        );

      case 'правни':
        return <AdminLegalDocuments supabase={supabase} />;

      case 'документы':
        if (isEngineerRole) {
          return (
            <AdminEmptyState
              title={t('admin.errNoAccess')}
              text={t('admin.engineerDocumentsDenied')}
            />
          );
        }
        return (
          <AdminDocumentsDecisions
            supabase={supabase}
            properties={properties}
            staffRole={staffRole}
            staffActive={staffActive}
            meetingsEnabled={false}
            documentsEnabled={showBuildingDocuments}
            mode="documents"
          />
        );

      case 'счётчики':
      case 'электроэнергия': {
        const canElSubmit = canSubmitElectricityStaff(staffRole, staffActive);
        const canChangeElMode = canChangeUtilityMode;
        const selectedElId = elMeterPropertyId;
        const selectedElMeters = selectedElId
          ? electricityMeters.filter((m) => String(m.property_id) === selectedElId)
          : [];
        const activeEl = activeElectricityMeter(selectedElMeters);
        const elPairs = selectedElId
          ? pairElectricityReadings(
              meterReadings.filter((m) => String(m.property_id) === selectedElId),
              electricityMeters,
            )
          : [];
        const visibleElPairs = elPairs;
        // All meters for the apartment: replaced devices keep separate history rows.
        const elHistoryEntries = buildElectricityHistoryEntries(visibleElPairs);
        const retiredEl = selectedElMeters.filter((m) => m.retired_at);
        const elCorrectable = latestCorrectableElectricityPair(elPairs, activeEl);
        const elCorrectTarget =
          elCorrectPairKey != null
            ? elPairs.find((p) => p.key === elCorrectPairKey) ?? null
            : null;
        const elCorrectDayNum = Number(String(elCorrectDay).replace(',', '.'));
        const elCorrectNightNum = Number(String(elCorrectNight).replace(',', '.'));
        const elCorrectHasCharge = !!elCorrectCharge;
        const elCorrectDelta =
          elCorrectCharge &&
          Number.isFinite(elCorrectDayNum) &&
          Number.isFinite(elCorrectNightNum)
            ? estimateElectricityCorrectionDeltaEur(
                elCorrectCharge,
                elCorrectDayNum,
                elCorrectNightNum,
              )
            : null;
        const canShowElCorrectPanel =
          !!elCorrectTarget &&
          canCorrectElectricityReading(staffRole, staffActive, elCorrectHasCharge);
        const elAptPicker = (
          <div className="rounded-[14px] border border-border bg-background px-4 py-3">
            <label className="block text-xs text-muted">{t('admin.pickProperty')}</label>
            <ApartmentCombobox
              className="mt-1 max-w-xl"
              properties={properties}
              value={selectedElId ? Number(selectedElId) : ''}
              onChange={(id) => {
                setElMeterPropertyId(id === '' ? '' : String(id));
                setShowElAssign(false);
                setShowElReplace(false);
                closeElectricityCorrection();
              }}
            />
          </div>
        );

        const detailElMeter = (() => {
          if (!selectedElId) return null;
          if (elDetailMeterId) {
            return (
              selectedElMeters.find((m) => m.id === elDetailMeterId && !m.retired_at) ??
              selectedElMeters.find((m) => m.id === elDetailMeterId) ??
              activeEl
            );
          }
          return activeEl;
        })();
        const elShellReadings = electricityActiveMeterReadings(elPairs, detailElMeter);
        const elDetailProperty = selectedElId
          ? properties.find((p) => String(p.id) === selectedElId) ?? null
          : null;
        const elDetailTitle = elDetailProperty
          ? formatPropertyIdentity(
              {
                apartment_number: elDetailProperty.apartment_number,
                section_code: elDetailProperty.section_code,
                block_code: elDetailProperty.block_code,
              },
              t,
            )
          : t('account.elMeter');
        const elDetailTitleMeta = detailElMeter
          ? displayElectricityMeterNumber(detailElMeter.meter_number) || detailElMeter.meter_number
          : undefined;

        const writeElMeterDetailToUrl = (meterId: string | null, property: number | '') => {
          if (typeof window === 'undefined') return;
          const params = new URLSearchParams(window.location.search);
          params.set('section', 'электроэнергия');
          params.set('tab', 'meter');
          if (meterId) params.set('meter', meterId);
          else params.delete('meter');
          if (property === '' || property == null) params.delete('property');
          else params.set('property', String(property));
          const qs = params.toString();
          const url = qs ? `${pathname}?${qs}` : pathname;
          window.history.replaceState(window.history.state, '', url);
        };

        const openElMeterDetail = (row: ElectricityMeterRegisterRow, rowEl: HTMLElement | null) => {
          elMetersListScrollTopRef.current =
            elMetersListScrollRef.current?.scrollTop ?? window.scrollY;
          elMeterReturnFocusRef.current = rowEl;
          setShowElAssign(false);
          setShowElReplace(false);
          setElMeterPropertyId(String(row.propertyId));
          setElDetailMeterId(row.meterId);
          writeElMeterDetailToUrl(row.meterId, row.propertyId);
        };

        const closeElMeterDetail = (opts?: { keepScroll?: boolean }) => {
          setElDetailMeterId(null);
          setElMeterPropertyId('');
          setShowElAssign(false);
          setShowElReplace(false);
          writeElMeterDetailToUrl(null, '');
          const keepScroll = opts?.keepScroll !== false;
          if (keepScroll) {
            requestAnimationFrame(() => {
              if (elMetersListScrollRef.current) {
                elMetersListScrollRef.current.scrollTop = elMetersListScrollTopRef.current;
              } else {
                window.scrollTo({ top: elMetersListScrollTopRef.current });
              }
            });
          }
        };

        const canElMeter = canManageElectricityMeter(staffRole, staffActive);
        const fieldClass = adminFieldClass;
        const elNeedsInitial =
          !!detailElMeter &&
          (detailElMeter as { opening_confirmed_at?: string | null }).opening_confirmed_at == null;
        const elMeterDetailOpen = Boolean(selectedElId);

        const meterPanel = (
          <>
            <AdminElectricityMetersRegister
              supabase={supabase}
              properties={propertiesForApartmentRegisters}
              canOperate
              focusMeterId={elDetailMeterId}
              listScrollRef={elMetersListScrollRef}
              onOpenMeter={openElMeterDetail}
            />
            <WorkplaceCardShell
              open={elMeterDetailOpen}
              entityKey={elDetailMeterId ?? `apt-${selectedElId || 'meter'}`}
              title={elDetailTitle}
              titleMeta={elDetailTitleMeta}
              closeLabel={t('admin.waterMetersDetailClose')}
              onClose={() => closeElMeterDetail()}
              onRequestClose={() => closeElMeterDetail()}
              returnFocusRef={elMeterReturnFocusRef}
            >
              <div className="space-y-4">
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
                  {t('account.elMeter')}
                </p>
                {elNeedsInitial ? (
                  <AdminInlineAlert tone="warning">
                    {t('admin.openingStatus_needs_initial_readings')}
                  </AdminInlineAlert>
                ) : null}
                {!detailElMeter ? (
                  <AdminEmptyState title={t('admin.noElectricityMeter')} />
                ) : (
                  <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <div className="text-[11px] text-muted">{t('account.elMeterNumber')}</div>
                      <div className="mt-0.5 font-semibold tabular-nums">
                        {displayElectricityMeterNumber(detailElMeter.meter_number) || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">{t('account.elInstalledAt')}</div>
                      <div className="mt-0.5 tabular-nums">
                        {formatOwnerDate(detailElMeter.installed_at)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">{t('account.elInitialDay')}</div>
                      <div className="mt-0.5 tabular-nums">
                        {formatKwh(Number(detailElMeter.initial_day_reading), locale)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">{t('account.elInitialNight')}</div>
                      <div className="mt-0.5 tabular-nums">
                        {formatKwh(Number(detailElMeter.initial_night_reading), locale)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">{t('admin.elLastDay')}</div>
                      <div className="mt-0.5 tabular-nums">
                        {elShellReadings.currentDay == null
                          ? '—'
                          : formatKwh(elShellReadings.currentDay, locale)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-muted">{t('admin.elLastNight')}</div>
                      <div className="mt-0.5 tabular-nums">
                        {elShellReadings.currentNight == null
                          ? '—'
                          : formatKwh(elShellReadings.currentNight, locale)}
                      </div>
                    </div>
                  </div>
                )}
                {detailElMeter && !detailElMeter.retired_at ? (
                  <ElectricityMeterBillingSubjectPanel
                    supabase={supabase}
                    meterId={detailElMeter.id}
                    billingSubject={detailElMeter.billing_subject}
                    billingSubjectConfirmed={Boolean(detailElMeter.billing_subject_confirmed_at)}
                    canEdit={canElMeter}
                    onChanged={(next, confirmed) => {
                      setElectricityMeters((prev) =>
                        prev.map((m) =>
                          m.id === detailElMeter.id
                            ? {
                                ...m,
                                billing_subject: next,
                                billing_subject_confirmed_at: confirmed
                                  ? m.billing_subject_confirmed_at ?? new Date().toISOString()
                                  : null,
                              }
                            : m,
                        ),
                      );
                    }}
                  />
                ) : null}
                {canElMeter ? (
                  <div className="flex flex-wrap gap-2">
                    {!detailElMeter || detailElMeter.retired_at ? (
                      <button
                        type="button"
                        onClick={() => {
                          setShowElAssign((v) => !v);
                          setShowElReplace(false);
                        }}
                        className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
                      >
                        {t('account.elAssignMeter')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setShowElReplace((v) => !v);
                          setShowElAssign(false);
                        }}
                        className="rounded-xl border border-border px-4 py-2 text-sm text-secondary hover:bg-hover"
                      >
                        {t('account.elReplaceMeter')}
                      </button>
                    )}
                  </div>
                ) : null}
                {canElMeter && showElAssign ? (
                  <form
                    onSubmit={handleAssignElectricityMeter}
                    className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                  >
                    <input
                      className={fieldClass}
                      placeholder={t('account.elMeterNumber')}
                      value={elMeterNumber}
                      onChange={(e) => setElMeterNumber(e.target.value)}
                      required
                    />
                    <input
                      className={fieldClass}
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder={t('account.elInitialDay')}
                      value={elInitialDay}
                      onChange={(e) => setElInitialDay(e.target.value)}
                      required
                    />
                    <input
                      className={fieldClass}
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder={t('account.elInitialNight')}
                      value={elInitialNight}
                      onChange={(e) => setElInitialNight(e.target.value)}
                      required
                    />
                    <input
                      className={fieldClass}
                      type="date"
                      max={todayIsoDate()}
                      value={elInstalledAt}
                      onChange={(e) => setElInstalledAt(e.target.value)}
                      required
                    />
                    <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
                      <button
                        type="submit"
                        disabled={elMeterBusy}
                        className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                      >
                        {elMeterBusy ? t('common.saving') : t('common.save')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowElAssign(false)}
                        className="rounded-lg border border-border px-4 py-2 text-sm text-secondary hover:bg-hover"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  </form>
                ) : null}
                {canElMeter && showElReplace && detailElMeter && !detailElMeter.retired_at ? (
                  <form onSubmit={handleReplaceElectricityMeter} className="grid gap-3 sm:grid-cols-2">
                    <input
                      className={fieldClass}
                      placeholder={t('admin.newMeterNumber')}
                      value={elReplaceNumber}
                      onChange={(e) => setElReplaceNumber(e.target.value)}
                      required
                    />
                    <input
                      className={fieldClass}
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder={t('account.elInitialDay')}
                      value={elReplaceDay}
                      onChange={(e) => setElReplaceDay(e.target.value)}
                      required
                    />
                    <input
                      className={fieldClass}
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder={t('account.elInitialNight')}
                      value={elReplaceNight}
                      onChange={(e) => setElReplaceNight(e.target.value)}
                      required
                    />
                    <input
                      className={fieldClass}
                      type="date"
                      max={todayIsoDate()}
                      value={elReplaceDate}
                      onChange={(e) => setElReplaceDate(e.target.value)}
                      required
                    />
                    <input
                      className={fieldClass}
                      placeholder={t('account.elReplaceReason')}
                      value={elReplaceReason}
                      onChange={(e) => setElReplaceReason(e.target.value)}
                      required
                    />
                    <div className="flex gap-2 sm:col-span-2">
                      <button
                        type="submit"
                        disabled={elMeterBusy}
                        className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                      >
                        {elMeterBusy ? t('common.saving') : t('common.save')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowElReplace(false)}
                        className="rounded-lg border border-border px-4 py-2 text-sm text-secondary hover:bg-hover"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>
                  </form>
                ) : null}
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
                  {t('admin.utilMeterHistory')}
                </p>
                {retiredEl.length === 0 ? (
                  <AdminEmptyState title={t('admin.utilNoMeterHistory')} />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[28rem] text-sm">
                      <thead>
                        <tr className="text-left text-xs text-muted">
                          <th className="py-2 pr-3">{t('account.elMeterNumber')}</th>
                          <th className="py-2 pr-3">{t('account.elInstalledAt')}</th>
                          <th className="py-2 pr-3">{t('account.elInitialDay')}</th>
                          <th className="py-2 pr-3">{t('account.elInitialNight')}</th>
                          <th className="py-2 pr-3">{t('admin.date')}</th>
                          <th className="py-2 pr-3">{t('admin.note')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {retiredEl.map((row) => (
                          <tr key={row.id} className="border-t border-border">
                            <td className="py-2 pr-3 tabular-nums">
                              {displayElectricityMeterNumber(row.meter_number)}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {formatOwnerDate(row.installed_at)}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {formatKwh(Number(row.initial_day_reading), locale)}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {formatKwh(Number(row.initial_night_reading), locale)}
                            </td>
                            <td className="py-2 pr-3 tabular-nums">
                              {formatOwnerDate(row.retired_at)}
                            </td>
                            <td className="py-2 pr-3 text-secondary">
                              {row.replacement_reason ?? '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </WorkplaceCardShell>
          </>
        );

        const readingsHistoryBlock = (
          <div className="space-y-3">
            {canShowElCorrectPanel && elCorrectTarget ? (
              <AdminMeterCorrectionPanel
                originalSummary={
                  <p>
                    {t('admin.meterCorrectionOriginalEl', {
                      day: `${formatKwh(Number(elCorrectTarget.day), locale)} ${t('account.kwh')}`,
                      night: `${formatKwh(Number(elCorrectTarget.night), locale)} ${t('account.kwh')}`,
                      consDay:
                        elCorrectTarget.consumptionDay != null
                          ? `${formatKwh(elCorrectTarget.consumptionDay, locale)} ${t('account.kwh')}`
                          : '—',
                      consNight:
                        elCorrectTarget.consumptionNight != null
                          ? `${formatKwh(elCorrectTarget.consumptionNight, locale)} ${t('account.kwh')}`
                          : '—',
                    })}
                  </p>
                }
                valueFields={
                  <>
                    <label className="block text-secondary">
                      {t('admin.meterCorrectionNewDay')}
                      <input
                        className={`mt-1 block w-full ${adminFieldClass}`}
                        type="number"
                        min="0"
                        step="0.001"
                        value={elCorrectDay}
                        onChange={(e) => setElCorrectDay(e.target.value)}
                        disabled={elCorrectBusy}
                        required
                      />
                    </label>
                    <label className="block text-secondary">
                      {t('admin.meterCorrectionNewNight')}
                      <input
                        className={`mt-1 block w-full ${adminFieldClass}`}
                        type="number"
                        min="0"
                        step="0.001"
                        value={elCorrectNight}
                        onChange={(e) => setElCorrectNight(e.target.value)}
                        disabled={elCorrectBusy}
                        required
                      />
                    </label>
                  </>
                }
                reason={elCorrectReason}
                onReasonChange={setElCorrectReason}
                confirmed={elCorrectConfirm}
                onConfirmedChange={setElCorrectConfirm}
                hasCharge={elCorrectHasCharge}
                estimatedDeltaEur={elCorrectDelta}
                busy={elCorrectBusy}
                onSubmit={() => void handleCorrectElectricityReading()}
                onCancel={closeElectricityCorrection}
              />
            ) : null}
            <MeterReadingHistory
              utility="electricity"
              entries={elHistoryEntries}
              title={t('admin.readingHistory')}
              emptyTitle={t('admin.noReadings')}
              supabase={supabase}
              rowActions={(entry) => {
                const row = visibleElPairs.find((p) => p.key === entry.actionKey);
                if (!row) return null;
                const showCorrect =
                  elCorrectable?.key === row.key &&
                  electricityPairIsActive(row) &&
                  canCorrectElectricityReading(staffRole, staffActive, false);
                if (!showCorrect) return null;
                return (
                  <button
                    type="button"
                    className="text-sm text-accent hover:underline"
                    onClick={() => void openElectricityCorrection(row)}
                  >
                    {t('admin.meterCorrectionAction')}
                  </button>
                );
              }}
            />
          </div>
        );

        const writeElReadingsShellToUrl = (opts: {
          shell: 'none' | 'submit' | 'detail';
          property?: number | '';
        }) => {
          if (typeof window === 'undefined') return;
          const params = new URLSearchParams(window.location.search);
          params.set('section', 'электроэнергия');
          params.set('tab', 'readings');
          if (opts.shell === 'submit') params.set('erForm', '1');
          else params.delete('erForm');
          if (opts.shell === 'detail' && opts.property) params.set('property', String(opts.property));
          else if (opts.shell !== 'submit') params.delete('property');
          const qs = params.toString();
          window.history.replaceState(window.history.state, '', qs ? `${pathname}?${qs}` : pathname);
        };

        const elReadingsFormDirty = () => {
          if (elRowSubmit) {
            return (
              meterForm.day.trim() !== '' ||
              meterForm.night.trim() !== '' ||
              meterForm.reading_date !== todayIsoDate()
            );
          }
          if (elReadingsShell === 'submit') {
            return (
              meterForm.day.trim() !== '' ||
              meterForm.night.trim() !== '' ||
              Boolean(meterForm.property_id) ||
              Boolean(elSubmitMeterId) ||
              meterForm.reading_date !== todayIsoDate()
            );
          }
          if (elReadingsShell === 'detail' && elCorrectPairKey) {
            return (
              elCorrectReason.trim() !== '' ||
              elCorrectConfirm ||
              elCorrectDay.trim() !== '' ||
              elCorrectNight.trim() !== ''
            );
          }
          return false;
        };

        const closeElReadingsShell = async (opts?: { keepScroll?: boolean; force?: boolean }) => {
          if (!opts?.force && elReadingsFormDirty()) {
            const ok = await confirm({
              title: t('common.discardChangesTitle'),
              description: t('common.discardChangesBody'),
              confirmLabel: t('common.leaveWithoutSaving'),
              cancelLabel: t('common.continueEditing'),
              tone: 'danger',
            });
            if (!ok) return false;
          }
          setElReadingsShell('none');
          setElRowSubmit(null);
          setShowMeterForm(false);
          setElSubmitMeterId('');
          setElSubmitError(null);
          closeElectricityCorrection();
          writeElReadingsShellToUrl({ shell: 'none' });
          setElMeterPropertyId('');
          const keepScroll = opts?.keepScroll !== false;
          if (keepScroll) {
            requestAnimationFrame(() => {
              if (elReadingsListScrollRef.current) {
                elReadingsListScrollRef.current.scrollTop = elReadingsListScrollTopRef.current;
              } else {
                window.scrollTo({ top: elReadingsListScrollTopRef.current });
              }
            });
          }
          return true;
        };

        const openElReadingsSubmit = () => {
          elReadingsListScrollTopRef.current =
            elReadingsListScrollRef.current?.scrollTop ?? window.scrollY;
          elReadingsReturnFocusRef.current = null;
          closeElectricityCorrection();
          setElRowSubmit(null);
          setMeterForm({
            property_id: '',
            day: '',
            night: '',
            reading_date: todayIsoDate(),
          });
          setElSubmitMeterId('');
          setElSubmitError(null);
          setElReadingNotice(null);
          meterIdempotencyRef.current = null;
          setElMeterPropertyId('');
          setElReadingsShell('submit');
          writeElReadingsShellToUrl({ shell: 'submit' });
        };

        const openElReadingsSubmitFromRow = (
          row: ElectricityReadingRegisterRow,
          rowEl: HTMLElement | null,
        ) => {
          elReadingsListScrollTopRef.current =
            elReadingsListScrollRef.current?.scrollTop ?? window.scrollY;
          elReadingsReturnFocusRef.current = rowEl;
          closeElectricityCorrection();
          setElReadingsShell('none');
          writeElReadingsShellToUrl({ shell: 'none', property: row.propertyId });
          setMeterForm({
            property_id: String(row.propertyId),
            day: '',
            night: '',
            reading_date: todayIsoDate(),
          });
          setElSubmitMeterId(row.meterId ?? '');
          setElMeterPropertyId(String(row.propertyId));
          setError(null);
          setElReadingNotice(null);
          meterIdempotencyRef.current = null;
          setElRowSubmit(row);
        };

        const openElReadingDetail = (
          row: ElectricityReadingRegisterRow,
          rowEl: HTMLElement | null,
        ) => {
          elReadingsListScrollTopRef.current =
            elReadingsListScrollRef.current?.scrollTop ?? window.scrollY;
          elReadingsReturnFocusRef.current = rowEl;
          setElRowSubmit(null);
          setShowMeterForm(false);
          closeElectricityCorrection();
          setElMeterPropertyId(String(row.propertyId));
          setElReadingsShell('detail');
          writeElReadingsShellToUrl({ shell: 'detail', property: row.propertyId });
        };

        const goToElMetersForSubmit = () => {
          const pid = meterForm.property_id || (elRowSubmit ? String(elRowSubmit.propertyId) : '');
          void closeElReadingsShell({ force: true, keepScroll: false });
          openUtilityTab('электроэнергия', 'meter');
          if (pid) {
            requestAnimationFrame(() => {
              const params = new URLSearchParams(window.location.search);
              params.set('property', pid);
              window.history.replaceState(
                window.history.state,
                '',
                `${pathname}?${params.toString()}`,
              );
              setElMeterPropertyId(pid);
            });
          }
        };

        const submitPropertyId = meterForm.property_id
          ? Number(meterForm.property_id)
          : elRowSubmit?.propertyId ?? '';
        const submitPropertyMeters = electricityMeters.filter(
          (m) =>
            submitPropertyId !== '' &&
            Number(m.property_id) === Number(submitPropertyId) &&
            !m.retired_at,
        );
        const submitLastKnown = (() => {
          const mid =
            elSubmitMeterId ||
            elRowSubmit?.meterId ||
            (submitPropertyMeters.length === 1 ? submitPropertyMeters[0]?.id ?? '' : '');
          if (!mid) {
            return { day: elRowSubmit?.currentDay ?? null, night: elRowSubmit?.currentNight ?? null };
          }
          if (elRowSubmit?.meterId === mid) {
            return { day: elRowSubmit.currentDay, night: elRowSubmit.currentNight };
          }
          const pairs = pairElectricityReadings(
            meterReadings.filter((r) => String(r.property_id) === String(submitPropertyId)),
            electricityMeters,
          ).filter((p) => p.electricity_meter_id === mid);
          const latest = pairs[0] ?? null;
          return { day: latest?.day ?? null, night: latest?.night ?? null };
        })();

        const readingsPanel = (
          <div className="space-y-4">
            {elReadingNotice ? <p className="text-sm text-accent">{elReadingNotice}</p> : null}
            <AdminElectricityReadingsRegister
              supabase={supabase}
              properties={propertiesForApartmentRegisters}
              canOperate
              canSubmit={canElSubmit}
              refreshSignal={elReadingsRefreshSignal}
              focusMeterId={elRowSubmit?.meterId ?? null}
              listScrollRef={elReadingsListScrollRef}
              onOpenReading={openElReadingDetail}
              onOpenSubmit={openElReadingsSubmit}
              onSubmitReading={openElReadingsSubmitFromRow}
            />
            <WorkplaceCardShell
              open={elReadingsShell === 'submit'}
              entityKey="el-reading-submit"
              title={t('admin.waterReadingsFormTitle')}
              closeLabel={t('admin.waterMetersDetailClose')}
              onClose={() => void closeElReadingsShell()}
              onRequestClose={() => void closeElReadingsShell()}
              returnFocusRef={elReadingsReturnFocusRef}
            >
              {canElSubmit ? (
                <AdminElectricityReadingSubmitForm
                  mode="picker"
                  properties={propertiesForApartmentRegisters}
                  propertyId={
                    meterForm.property_id ? Number(meterForm.property_id) : ''
                  }
                  onPropertyChange={(id) => {
                    meterIdempotencyRef.current = null;
                    setElSubmitMeterId('');
                    setElSubmitError(null);
                    setMeterForm((f) => ({
                      ...f,
                      property_id: id === '' ? '' : String(id),
                    }));
                  }}
                  meters={submitPropertyMeters.map((m) => ({
                    id: m.id,
                    meter_number: m.meter_number,
                  }))}
                  selectedMeterId={elSubmitMeterId}
                  onMeterChange={(id) => {
                    setElSubmitError(null);
                    setElSubmitMeterId(id);
                  }}
                  lastKnownDay={submitLastKnown.day}
                  lastKnownNight={submitLastKnown.night}
                  submitDay={meterForm.day}
                  onSubmitDayChange={(day) => {
                    meterIdempotencyRef.current = null;
                    setMeterForm((f) => ({ ...f, day }));
                  }}
                  submitNight={meterForm.night}
                  onSubmitNightChange={(night) => {
                    meterIdempotencyRef.current = null;
                    setMeterForm((f) => ({ ...f, night }));
                  }}
                  submitDate={meterForm.reading_date}
                  onSubmitDateChange={(reading_date) => {
                    meterIdempotencyRef.current = null;
                    setMeterForm((f) => ({ ...f, reading_date }));
                  }}
                  busy={elSubmitBusy}
                  canSubmit={canElSubmit}
                  onSubmit={(e) => void handleSaveMeter(e)}
                  onCancel={() => void closeElReadingsShell()}
                  onGoToMeters={goToElMetersForSubmit}
                  supabase={supabase}
                  formError={elSubmitError}
                />
              ) : (
                <AdminInlineAlert tone="warning">{t('admin.errNoAccess')}</AdminInlineAlert>
              )}
            </WorkplaceCardShell>

            <AdminModal
              open={elRowSubmit != null}
              size="lg"
              title={t('admin.waterReadingsFormTitle')}
              titleMeta={
                elRowSubmit
                  ? formatPropertyIdentity(
                      {
                        apartment_number: elRowSubmit.apartmentNumber || null,
                        section_code: elRowSubmit.sectionCode || null,
                        block_code: elRowSubmit.blockCode || null,
                      },
                      t,
                    )
                  : null
              }
              closeLabel={t('common.close')}
              onClose={() => void closeElReadingsShell()}
              onRequestClose={() => void closeElReadingsShell()}
              returnFocusRef={elReadingsReturnFocusRef}
              entityKey={
                elRowSubmit
                  ? `el-row-submit-${elRowSubmit.propertyId}-${elRowSubmit.meterId ?? 'none'}`
                  : 'el-row-submit'
              }
            >
              {canElSubmit && elRowSubmit ? (
                <AdminElectricityReadingSubmitForm
                  mode="locked"
                  properties={propertiesForApartmentRegisters}
                  propertyId={elRowSubmit.propertyId}
                  onPropertyChange={() => undefined}
                  meters={
                    elRowSubmit.meterId
                      ? [{ id: elRowSubmit.meterId, meter_number: elRowSubmit.meterNumber || null }]
                      : submitPropertyMeters.map((m) => ({
                          id: m.id,
                          meter_number: m.meter_number,
                        }))
                  }
                  selectedMeterId={elSubmitMeterId || elRowSubmit.meterId || ''}
                  onMeterChange={setElSubmitMeterId}
                  lastKnownDay={elRowSubmit.currentDay}
                  lastKnownNight={elRowSubmit.currentNight}
                  submitDay={meterForm.day}
                  onSubmitDayChange={(day) => {
                    meterIdempotencyRef.current = null;
                    setMeterForm((f) => ({ ...f, day }));
                  }}
                  submitNight={meterForm.night}
                  onSubmitNightChange={(night) => {
                    meterIdempotencyRef.current = null;
                    setMeterForm((f) => ({ ...f, night }));
                  }}
                  submitDate={meterForm.reading_date}
                  onSubmitDateChange={(reading_date) => {
                    meterIdempotencyRef.current = null;
                    setMeterForm((f) => ({ ...f, reading_date }));
                  }}
                  busy={elSubmitBusy}
                  canSubmit={canElSubmit}
                  onSubmit={(e) => void handleSaveMeter(e)}
                  onCancel={() => void closeElReadingsShell()}
                  onGoToMeters={goToElMetersForSubmit}
                  supabase={supabase}
                  formError={elSubmitError}
                />
              ) : null}
            </AdminModal>

            <WorkplaceCardShell
              open={elReadingsShell === 'detail' && Boolean(selectedElId)}
              entityKey={`el-reading-detail-${selectedElId || 'none'}`}
              title={
                elDetailProperty
                  ? formatPropertyIdentity(
                      {
                        apartment_number: elDetailProperty.apartment_number,
                        section_code: elDetailProperty.section_code,
                        block_code: elDetailProperty.block_code,
                      },
                      t,
                    )
                  : t('admin.readingHistory')
              }
              closeLabel={t('admin.waterMetersDetailClose')}
              onClose={() => void closeElReadingsShell()}
              onRequestClose={() => void closeElReadingsShell()}
              returnFocusRef={elReadingsReturnFocusRef}
            >
              {readingsHistoryBlock}
            </WorkplaceCardShell>
          </div>
        );

        const historyPanel = (
          <AdminElectricityHistoryWorkplace
            supabase={supabase}
            properties={propertiesForApartmentRegisters}
            canOperate={showElectricity}
            staffRole={staffRole}
            staffActive={staffActive}
            onFillUk={() => {
              if (typeof window === 'undefined') return;
              window.location.assign(
                '/admin?section=%D0%BD%D0%B0%D1%81%D1%82%D1%80%D0%BE%D0%B9%D0%BA%D0%B8',
              );
            }}
          />
        );

        const elPropertyRaw = Number(searchParams.get('property') ?? elMeterPropertyId ?? '');
        const elFocusProperty =
          Number.isFinite(elPropertyRaw) && elPropertyRaw > 0
            ? elPropertyRaw
            : elMeterPropertyId && Number.isFinite(Number(elMeterPropertyId)) && Number(elMeterPropertyId) > 0
              ? Number(elMeterPropertyId)
              : '';

        return (
          <AdminElectricity
            supabase={supabase}
            properties={propertiesForApartmentRegisters}
            canFinance={showElectricityFinance}
            electricityMode={electricityMode}
            canChangeElectricityMode={canChangeElMode}
            onSaveElectricityMode={(mode) => void handleSaveElectricityMode(mode)}
            tab={sectionQuery === 'счётчики' ? 'meter' : searchParams.get('tab')}
            onTabChange={(next) => openUtilityTab('электроэнергия', next)}
            focusPropertyId={elFocusProperty}
            onPropertyChange={(id) => {
              if (typeof window === 'undefined') return;
              const params = new URLSearchParams(window.location.search);
              params.set('section', 'электроэнергия');
              if (id === '' || id == null) {
                params.delete('property');
                params.delete('meter');
                setElDetailMeterId(null);
              } else {
                params.set('property', String(id));
              }
              const qs = params.toString();
              const url = qs ? `${pathname}?${qs}` : pathname;
              window.history.replaceState(window.history.state, '', url);
              setElMeterPropertyId(id === '' || id == null ? '' : String(id));
            }}
            meterPanel={meterPanel}
            readingsPanel={readingsPanel}
            historyPanel={historyPanel}
          />
        );
      }

      // =============================================================
      // РАСХОДЫ УК
      // =============================================================
      case 'расходы': {
        const yearsToShow =
          expenseYearFilter === 'all' ? expenseYears : [expenseYearFilter];
        const visibleTotal =
          expenseYearFilter === 'all'
            ? totalUkExpenses
            : expensesByYear.get(expenseYearFilter)?.total ?? 0;
        const pendingCountVisible =
          expenseYearFilter === 'all'
            ? pendingUkExpenses.length
            : (expensesByYear.get(expenseYearFilter)?.items ?? []).filter(
                (e) => !isExpensePublished(e),
              ).length;
        const summaryYearLabel =
          expenseYearFilter === 'all'
            ? t('admin.expenseAllYears')
            : String(expenseYearFilter);
        const resetExpenseFilters = () => {
          setExpenseYearFilter(currentCalendarYear);
          setExpenseStatusFilter('all');
          setExpenseOriginFilter('all');
          setExpenseCategoryFilter('all');
        };
        const filterExpenseItems = (items: UkExpense[]) =>
          items.filter((exp) => {
            if (expenseOriginFilter === 'opening' && !isOpeningExpense(exp)) return false;
            if (expenseOriginFilter === 'operational' && isOpeningExpense(exp)) return false;
            if (expenseOriginFilter === 'client') {
              const cat = exp.budget_category_id
                ? budgetCategories.find((c) => c.id === exp.budget_category_id) ?? null
                : null;
              if (!isClientExpenseCategory(cat)) return false;
            }
            if (
              expenseOriginFilter === 'complex' &&
              (!isComplexBudgetUkExpense(exp, budgetCategories) || isOpeningExpense(exp))
            ) {
              return false;
            }
            if (showBudget && expenseCategoryFilter !== 'all') {
              if (expenseCategoryFilter === 'none') {
                if (exp.budget_category_id) return false;
              } else if (String(exp.budget_category_id ?? '') !== expenseCategoryFilter) {
                return false;
              }
            }
            if (expenseStatusFilter === 'all') return true;
            const published = isExpensePublished(exp);
            return expenseStatusFilter === 'published' ? published : !published;
          });
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className={`${adminCardClass} flex items-center gap-3 px-4 py-3`}>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 text-emerald-700">
                  <CheckCircle2 className="h-5 w-5" aria-hidden strokeWidth={2} />
                </span>
                <div className="min-w-0">
                  <div className="text-xs text-muted">
                    {t('admin.expenseConfirmedForYear', { year: summaryYearLabel })}
                  </div>
                  <div className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                    {money(visibleTotal)}
                  </div>
                </div>
              </div>
              <div className={`${adminCardClass} flex items-center gap-3 px-4 py-3`}>
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
                  <Clock className="h-5 w-5" aria-hidden strokeWidth={2} />
                </span>
                <div className="min-w-0">
                  <div className="text-xs text-muted">{t('admin.expensePending')}</div>
                  <div
                    className={`mt-1 text-xl font-semibold tabular-nums ${
                      pendingCountVisible > 0 ? 'text-foreground' : 'text-foreground'
                    }`}
                  >
                    {pendingCountVisible}
                  </div>
                </div>
              </div>
            </div>

            <AdminCard pad className="!p-3 md:!p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-foreground">{t('admin.expenseRegistry')}</h2>
                <button
                  type="button"
                  onClick={startNewExpense}
                  title={t('admin.expenseAdd')}
                  aria-label={t('admin.expenseAdd')}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-white shadow-sm hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-1"
                >
                  <Plus className="h-4 w-4" aria-hidden strokeWidth={2.25} />
                </button>
              </div>

              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
                <label className="min-w-[7.5rem] flex-1 text-xs text-secondary">
                  {t('admin.reportsYear')}
                  <select
                    className={`${adminFieldClass} mt-1`}
                    value={expenseYearFilter === 'all' ? 'all' : String(expenseYearFilter)}
                    onChange={(e) =>
                      setExpenseYearFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                    }
                  >
                    <option value="all">{t('admin.expenseAllYears')}</option>
                    {expenseYears.map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-[7.5rem] flex-1 text-xs text-secondary">
                  {t('admin.status')}
                  <select
                    className={`${adminFieldClass} mt-1`}
                    value={expenseStatusFilter}
                    onChange={(e) =>
                      setExpenseStatusFilter(e.target.value as 'all' | 'pending' | 'published')
                    }
                  >
                    <option value="all">{t('admin.expAllStatuses')}</option>
                    <option value="pending">{t('status.expPending')}</option>
                    <option value="published">{t('status.expPublished')}</option>
                  </select>
                </label>
                <label className="min-w-[7.5rem] flex-1 text-xs text-secondary">
                  {t('admin.expOriginFilter')}
                  <select
                    className={`${adminFieldClass} mt-1`}
                    value={expenseOriginFilter}
                    onChange={(e) =>
                      setExpenseOriginFilter(
                        e.target.value as 'all' | 'opening' | 'operational' | 'client' | 'complex',
                      )
                    }
                  >
                    <option value="all">{t('admin.expOriginAll')}</option>
                    <option value="opening">{t('admin.expOriginOpening')}</option>
                    <option value="operational">{t('admin.expOriginOperational')}</option>
                    <option value="complex">{t('admin.expOriginComplex')}</option>
                    <option value="client">{t('admin.expOriginClient')}</option>
                  </select>
                </label>
                {showBudget ? (
                  <label className="min-w-[9rem] flex-1 text-xs text-secondary">
                    {t('admin.expBudgetCategory')}
                    <select
                      className={`${adminFieldClass} mt-1`}
                      value={expenseCategoryFilter}
                      onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                    >
                      <option value="all">{t('admin.expCategoryAll')}</option>
                      <option value="none">{t('admin.expBudgetCategoryNone')}</option>
                      {budgetCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {categoryLabel(c, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <button
                  type="button"
                  onClick={resetExpenseFilters}
                  className="shrink-0 self-end pb-2 text-sm font-medium text-accent hover:underline"
                >
                  {t('admin.expenseFilterReset')}
                </button>
              </div>

            {showExpenseForm && (
              <form
                key={editingExpense?.id ?? 'new-expense'}
                onSubmit={handleSaveExpense}
                className="mb-6 rounded-[14px] border border-accent/20 bg-surface shadow-card p-4 space-y-3"
              >
                <h3 className="text-sm font-semibold text-accent">
                  {editingExpense ? t('admin.expEdit') : t('admin.expNew')}
                </h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <input type="date" required
                    className={adminFieldClass}
                    value={expenseForm.expense_date}
                    onChange={(e) => setExpenseForm({ ...expenseForm, expense_date: e.target.value })} />
                  <input type="number" step="0.01" min="0.01" required
                    className={adminFieldClass}
                    placeholder={t('admin.expAmountPh')} value={expenseForm.amount}
                    onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} />
                  <input
                    className={`${adminFieldClass} sm:col-span-2`}
                    placeholder={t('admin.expTitlePh')}
                    value={expenseForm.title}
                    onChange={(e) => setExpenseForm({ ...expenseForm, title: e.target.value })}
                    required
                  />
                  {showBudget ? (
                    <label className="grid gap-1 text-xs text-secondary sm:col-span-2 lg:col-span-4">
                      {t('admin.expBudgetCategory')}
                      <select
                        className={adminFieldClass}
                        value={expenseForm.budget_category_id}
                        onChange={(e) =>
                          setExpenseForm({ ...expenseForm, budget_category_id: e.target.value })
                        }
                        required={
                          !!(
                            editingExpense &&
                            canApproveUkExpenses(staffRole) &&
                            (isExpensePublished(editingExpense) ||
                              expenseNeedsAdminArticleAssignment(editingExpense, budgetCategories))
                          )
                        }
                      >
                        <option value="">{t('admin.expBudgetCategoryNone')}</option>
                        {adminAssignableBudgetCategories(budgetCategories).map((c) => (
                          <option key={c.id} value={c.id}>
                            {categoryLabel(c, locale)}
                          </option>
                        ))}
                      </select>
                      {editingExpense &&
                      canApproveUkExpenses(staffRole) &&
                      expenseNeedsAdminArticleAssignment(editingExpense, budgetCategories) ? (
                        <span className="text-xs text-warning">{t('admin.expBudgetCategoryAssignHint')}</span>
                      ) : null}
                    </label>
                  ) : null}
                </div>
                <div>
                  <p className="mb-1 text-xs text-secondary">
                    {!editingExpense
                      ? t('admin.expReceiptRequiredHint', { n: String(MAX_EXPENSE_PHOTOS) })
                      : t('admin.expPhotos', { n: MAX_EXPENSE_PHOTOS })}
                  </p>
                  {expenseExistingUrls.length + expensePhotoFiles.length > 0 ? (
                    <p className="mb-1 text-xs text-muted">
                      {t('admin.expReceiptCount', {
                        n: String(expenseExistingUrls.length + expensePhotoFiles.length),
                      })}
                    </p>
                  ) : null}
                  {(expenseExistingUrls.length > 0 || expensePhotoFiles.length > 0) && (
                    <div className="mb-2 flex flex-wrap gap-2">
                      <ExpensePhotoStrip
                        urls={expenseExistingUrls}
                        size="md"
                        onRemoveUrl={(url) =>
                          setExpenseExistingUrls((prev) => prev.filter((u) => u !== url))
                        }
                      />
                      {expensePhotoFiles.map((file, i) => (
                        <div key={`${file.name}-${i}`} className="relative flex w-16 flex-col items-center gap-1 sm:w-[4.5rem]">
                          {file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? (
                            <div className="flex h-16 w-16 items-center justify-center rounded-lg border border-border bg-hover px-1 text-center text-[10px] font-semibold leading-tight text-accent">
                              PDF
                            </div>
                          ) : (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={URL.createObjectURL(file)} alt="" className="h-16 w-16 rounded-lg border border-border object-cover" />
                          )}
                          <span className="max-w-full truncate text-center text-[10px] leading-tight text-muted" title={file.name}>
                            {file.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpensePhotoFiles((prev) => prev.filter((_, idx) => idx !== i))}
                            className="absolute -right-1 -top-1 rounded-full bg-black/70 px-1.5 text-xs text-foreground"
                            aria-label={t('common.delete')}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {expenseExistingUrls.length + expensePhotoFiles.length < MAX_EXPENSE_PHOTOS && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                      <AppFilePicker
                        className="min-w-0 flex-1"
                        accept={EXPENSE_RECEIPT_ACCEPT}
                        multiple
                        resetInputAfterChange
                        hint={t('common.fileHintFormats', {
                          formats: formatAcceptHint(EXPENSE_RECEIPT_ACCEPT),
                        })}
                        onChange={(picked) => {
                          const room =
                            MAX_EXPENSE_PHOTOS - expenseExistingUrls.length - expensePhotoFiles.length;
                          const added = picked.slice(0, room);
                          if (added.length) setExpensePhotoFiles((prev) => [...prev, ...added]);
                        }}
                      />
                      <AppFilePicker
                        className="min-w-0 flex-1 sm:max-w-[14rem]"
                        accept={EXPENSE_RECEIPT_CAMERA_ACCEPT}
                        capture="environment"
                        resetInputAfterChange
                        aria-label={t('admin.expReceiptCamera')}
                        onChange={(picked) => {
                          const room =
                            MAX_EXPENSE_PHOTOS - expenseExistingUrls.length - expensePhotoFiles.length;
                          const added = picked.slice(0, room);
                          if (added.length) setExpensePhotoFiles((prev) => [...prev, ...added]);
                        }}
                      />
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="submit"
                    className="rounded-xl bg-accent hover:bg-accent-hover px-4 py-2 text-sm font-semibold text-white hover:opacity-95">
                    {editingExpense && isExpensePublished(editingExpense) && canApproveUkExpenses(staffRole)
                      ? t('admin.expSavePublished')
                      : t('admin.expSubmitReview')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExpenseForm(false);
                      setEditingExpense(null);
                      setExpensePhotoFiles([]);
                      setExpenseExistingUrls([]);
                      setExpenseForm({
                        expense_date: new Date().toISOString().slice(0, 10),
                        amount: '',
                        title: '',
                        created_by: 'УК',
                        budget_category_id: '',
                      });
                    }}
                    className="rounded-lg border border-border bg-surface px-4 py-2 text-sm text-secondary hover:bg-hover"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </form>
            )}
            {ukExpenses.length === 0 && !showExpenseForm ? (
              <AdminEmptyState title={t('admin.expNone')} />
            ) : (
              <div className="space-y-4">
                {yearsToShow.map((year) => {
                  const group = expensesByYear.get(year);
                  const items = filterExpenseItems(group?.items ?? []);
                  const expenseArticleValue = (exp: UkExpense) => {
                    const cat = exp.budget_category_id
                      ? budgetCategories.find((c) => c.id === exp.budget_category_id) ?? null
                      : null;
                    if (!cat || isComplexUnassignedCategory(cat)) return '';
                    return String(exp.budget_category_id);
                  };
                  const expenseOriginLabel = (exp: UkExpense) => {
                    if (isOpeningExpense(exp)) return t('admin.expOriginOpening');
                    const cat = exp.budget_category_id
                      ? budgetCategories.find((c) => c.id === exp.budget_category_id) ?? null
                      : null;
                    if (isClientExpenseCategory(cat)) return t('admin.expOriginClient');
                    if (
                      isComplexUnassignedCategory(cat) ||
                      isComplexBudgetUkExpense(exp, budgetCategories)
                    ) {
                      return t('admin.expOriginComplex');
                    }
                    return t('admin.expOriginOperational');
                  };
                  const renderExpenseCategoryCell = (exp: UkExpense, published: boolean) => {
                    if (!showBudget) return null;
                    const canAssign =
                      !published && canApproveUkExpenses(staffRole) && !isOpeningExpense(exp);
                    const value = expenseArticleValue(exp);
                    if (canAssign) {
                      return (
                        <label className="grid min-w-[10rem] gap-1 text-xs text-secondary">
                          <span className="sr-only">{t('admin.expBudgetCategory')}</span>
                          <select
                            className={adminFieldClass}
                            value={value}
                            disabled={expenseCategorySavingId === exp.id}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              void assignExpenseBudgetCategory(exp.id, e.target.value);
                            }}
                          >
                            <option value="">{t('admin.expBudgetCategoryNone')}</option>
                            {adminAssignableBudgetCategories(budgetCategories).map((c) => (
                              <option key={c.id} value={c.id}>
                                {categoryLabel(c, locale)}
                              </option>
                            ))}
                          </select>
                          {!value ? (
                            <span className="text-warning">{t('admin.expBudgetCategoryNeedsAssign')}</span>
                          ) : null}
                        </label>
                      );
                    }
                    if (!value) {
                      return (
                        <span className="text-xs text-muted">{t('admin.expBudgetCategoryNone')}</span>
                      );
                    }
                    const cat = budgetCategories.find((c) => c.id === value) ?? null;
                    return (
                      <span className="text-sm text-foreground">
                        {cat ? categoryLabel(cat, locale) : value}
                      </span>
                    );
                  };
                  return (
                    <div key={year}>
                      {expenseYearFilter === 'all' ? (
                        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
                          {year}
                        </h3>
                      ) : null}
                      {items.length === 0 ? (
                        <AdminEmptyState title={t('admin.expNoneYear', { year })} />
                      ) : (
                        <>
                          <div className="hidden md:block">
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[56rem] text-sm">
                                <thead>
                                  <tr className={adminTableHeadRowClass}>
                                    <th className={adminTableCellClass}>{t('admin.date')}</th>
                                    <th className={adminTableCellClass}>{t('admin.pdfTitle')}</th>
                                    <th className={adminTableCellClass}>{t('admin.expOriginFilter')}</th>
                                    <th className={adminTableCellClass}>{t('admin.expBudgetCategory')}</th>
                                    <th className={adminTableCellClass}>{t('admin.amount')}</th>
                                    <th className={adminTableCellClass}>{t('admin.status')}</th>
                                    <th className={adminTableCellClass}>{t('admin.expDetails')}</th>
                                    <th className={adminTableCellClass}>{t('admin.colActions')}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {items.map((exp) => {
                                    const published = isExpensePublished(exp);
                                    const opening = isOpeningExpense(exp);
                                    const photos = expensePhotoUrls(exp);
                                    const needsReceipt =
                                      operationalExpenseRequiresSupportingFile(exp) && photos.length === 0;
                                    const needsArticle =
                                      showBudget &&
                                      !published &&
                                      expenseNeedsAdminArticleAssignment(exp, budgetCategories);
                                    const purpose = exp.title?.trim() || t('admin.expUntitled');
                                    const openingNote = String(exp.opening_notes ?? '').trim();
                                    const approvalNote = String(exp.approval_note ?? '').trim();
                                    const showOpeningNote =
                                      !opening &&
                                      Boolean(openingNote) &&
                                      openingNote.toLocaleLowerCase() !== purpose.toLocaleLowerCase();
                                    const resubmitted = isExpenseResubmitted(exp);
                                    return (
                                      <tr
                                        key={exp.id}
                                        className={`${adminTableRowClass}${
                                          resubmitted ? ' bg-warning/10' : ''
                                        }`}
                                      >
                                        <td className={adminTableCellClass}>{formatUkDate(exp.expense_date)}</td>
                                        <td className={adminTableCellClass}>
                                          <div className="font-medium text-foreground">{purpose}</div>
                                          {approvalNote ? (
                                            <div className="mt-0.5 line-clamp-2 text-xs text-secondary">
                                              {t('admin.expApprovalNoteLabel')}: {approvalNote}
                                            </div>
                                          ) : null}
                                          {showOpeningNote ? (
                                            <div className="mt-0.5 line-clamp-2 text-xs text-muted">{openingNote}</div>
                                          ) : null}
                                          {photos.length > 0 ? (
                                            <div className="mt-1.5">
                                              <ExpensePhotoStrip urls={photos} size="sm" />
                                            </div>
                                          ) : null}
                                        </td>
                                        <td className={adminTableCellClass}>
                                          <StatusBadge
                                            label={expenseOriginLabel(exp)}
                                            tone="neutral"
                                          />
                                        </td>
                                        <td className={adminTableCellClass}>
                                          {renderExpenseCategoryCell(exp, published)}
                                        </td>
                                        <td className={`${adminTableCellClass} tabular-nums font-medium`}>
                                          {money(exp.amount)}
                                        </td>
                                        <td className={adminTableCellClass}>
                                          <div className="flex flex-wrap gap-1">
                                            <StatusBadge
                                              label={
                                                resubmitted
                                                  ? t('admin.expStatusResubmitted')
                                                  : labelExpenseStatus(published, t, exp.status)
                                              }
                                              tone={
                                                isExpenseReturned(exp)
                                                  ? 'danger'
                                                  : published
                                                    ? 'info'
                                                    : 'warning'
                                              }
                                            />
                                            {needsArticle ? (
                                              <StatusBadge
                                                label={t('admin.expBudgetCategoryNeedsAssign')}
                                                tone="warning"
                                              />
                                            ) : null}
                                            {needsReceipt ? (
                                              <StatusBadge
                                                label={t('admin.expReceiptMissing')}
                                                tone="warning"
                                              />
                                            ) : null}
                                            {exp.review_note && isExpenseReturned(exp) ? (
                                              <div className="mt-1 line-clamp-2 text-xs text-danger">
                                                {exp.review_note}
                                              </div>
                                            ) : null}
                                          </div>
                                        </td>
                                        <td className={adminTableCellClass}>
                                          <button
                                            type="button"
                                            onClick={() => setExpenseDetailId(exp.id)}
                                            className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-accent hover:bg-hover"
                                          >
                                            {t('admin.expDetails')}
                                          </button>
                                        </td>
                                        <td className={adminTableCellClass}>
                                          <div className="flex flex-wrap items-center justify-end gap-1">
                                            {!published && canApproveUkExpenses(staffRole) ? (
                                              <>
                                                <button
                                                  type="button"
                                                  onClick={() => openApproveExpenseNote(exp)}
                                                  className="rounded-full bg-accent-bg px-3 py-1 text-xs text-accent"
                                                >
                                                  {t('admin.expPublish')}
                                                </button>
                                                {!isExpenseReturned(exp) ? (
                                                  <button
                                                    type="button"
                                                    onClick={() => openReturnExpenseNote(exp)}
                                                    className="rounded-full bg-warning-bg px-3 py-1 text-xs text-warning"
                                                  >
                                                    {t('admin.expReturn')}
                                                  </button>
                                                ) : null}
                                              </>
                                            ) : null}
                                            {!published || canApproveUkExpenses(staffRole) ? (
                                              <button
                                                type="button"
                                                onClick={() => startEditExpense(exp)}
                                                title={t('common.edit')}
                                                aria-label={t('common.edit')}
                                                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-secondary hover:bg-hover"
                                              >
                                                <Pencil className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                                              </button>
                                            ) : null}
                                            {canManageCriticalAccess ? (
                                              <button
                                                type="button"
                                                onClick={() => handleDeleteExpense(exp.id)}
                                                title={t('common.delete')}
                                                aria-label={t('common.delete')}
                                                className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-danger-bg text-danger hover:opacity-90"
                                              >
                                                <Trash2 className="h-3.5 w-3.5" aria-hidden strokeWidth={2} />
                                              </button>
                                            ) : null}
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                          <div className="space-y-2 md:hidden">
                            {items.map((exp) => {
                              const published = isExpensePublished(exp);
                              const opening = isOpeningExpense(exp);
                              const photos = expensePhotoUrls(exp);
                              const needsReceipt =
                                operationalExpenseRequiresSupportingFile(exp) && photos.length === 0;
                              const needsArticle =
                                showBudget &&
                                !published &&
                                expenseNeedsAdminArticleAssignment(exp, budgetCategories);
                              const purpose = exp.title?.trim() || t('admin.expUntitled');
                              const openingNote = String(exp.opening_notes ?? '').trim();
                              const approvalNote = String(exp.approval_note ?? '').trim();
                              const showOpeningNote =
                                !opening &&
                                Boolean(openingNote) &&
                                openingNote.toLocaleLowerCase() !== purpose.toLocaleLowerCase();
                              const resubmitted = isExpenseResubmitted(exp);
                              return (
                                <div
                                  key={exp.id}
                                  className={`rounded-xl border p-3 ${
                                    resubmitted
                                      ? 'border-warning/40 bg-warning/10'
                                      : 'border-border bg-surface-secondary/40'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="text-sm font-medium text-foreground">{purpose}</div>
                                      {approvalNote ? (
                                        <div className="mt-0.5 line-clamp-2 text-xs text-secondary">
                                          {t('admin.expApprovalNoteLabel')}: {approvalNote}
                                        </div>
                                      ) : null}
                                      {showOpeningNote ? (
                                        <div className="mt-0.5 line-clamp-2 text-xs text-muted">{openingNote}</div>
                                      ) : null}
                                      <div className="mt-1 text-xs text-muted">
                                        {formatUkDate(exp.expense_date)}
                                      </div>
                                    </div>
                                    <div className="shrink-0 text-sm font-semibold tabular-nums">
                                      {money(exp.amount)}
                                    </div>
                                  </div>
                                  <div className="mt-2 flex flex-wrap items-center gap-2">
                                    <StatusBadge
                                      label={expenseOriginLabel(exp)}
                                      tone="neutral"
                                    />
                                    <StatusBadge
                                      label={
                                        resubmitted
                                          ? t('admin.expStatusResubmitted')
                                          : labelExpenseStatus(published, t, exp.status)
                                      }
                                      tone={
                                        isExpenseReturned(exp)
                                          ? 'danger'
                                          : published
                                            ? 'info'
                                            : 'warning'
                                      }
                                    />
                                    {needsArticle ? (
                                      <StatusBadge
                                        label={t('admin.expBudgetCategoryNeedsAssign')}
                                        tone="warning"
                                      />
                                    ) : null}
                                    {needsReceipt ? (
                                      <StatusBadge
                                        label={t('admin.expReceiptMissing')}
                                        tone="warning"
                                      />
                                    ) : null}
                                    <button
                                      type="button"
                                      onClick={() => setExpenseDetailId(exp.id)}
                                      className="rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium text-accent"
                                    >
                                      {t('admin.expDetails')}
                                    </button>
                                    {!published && canApproveUkExpenses(staffRole) ? (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => openApproveExpenseNote(exp)}
                                          className="text-xs text-accent"
                                        >
                                          {t('admin.expPublish')}
                                        </button>
                                        {!isExpenseReturned(exp) ? (
                                          <button
                                            type="button"
                                            onClick={() => openReturnExpenseNote(exp)}
                                            className="text-xs text-warning"
                                          >
                                            {t('admin.expReturn')}
                                          </button>
                                        ) : null}
                                      </>
                                    ) : null}
                                    {!published || canApproveUkExpenses(staffRole) ? (
                                      <button
                                        type="button"
                                        onClick={() => startEditExpense(exp)}
                                        aria-label={t('common.edit')}
                                        className="text-xs text-secondary"
                                      >
                                        <Pencil className="inline h-3.5 w-3.5" aria-hidden />
                                      </button>
                                    ) : null}
                                    {canManageCriticalAccess ? (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteExpense(exp.id)}
                                        aria-label={t('common.delete')}
                                        className="text-xs text-danger"
                                      >
                                        <Trash2 className="inline h-3.5 w-3.5" aria-hidden />
                                      </button>
                                    ) : null}
                                  </div>
                                  {showBudget ? (
                                    <div className="mt-2">{renderExpenseCategoryCell(exp, published)}</div>
                                  ) : null}
                                  {photos.length > 0 ? (
                                    <div className="mt-2">
                                      <ExpensePhotoStrip urls={photos} size="sm" />
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            </AdminCard>

            {(() => {
              const detail =
                expenseDetailId != null
                  ? ukExpenses.find((e) => e.id === expenseDetailId) ?? null
                  : null;
              if (!detail) return null;
              const published = isExpensePublished(detail);
              const opening = isOpeningExpense(detail);
              const photos = expensePhotoUrls(detail);
              const purpose = detail.title?.trim() || t('admin.expUntitled');
              const description = String(detail.description ?? '').trim();
              const approvalNote = String(detail.approval_note ?? '').trim();
              const reviewNote = String(detail.review_note ?? '').trim();
              const openingNote = String(detail.opening_notes ?? '').trim();
              const resubmitted = isExpenseResubmitted(detail);
              const objectLabel = detail.common_area
                ? t('admin.invLocKind_common_area')
                : detail.property_id != null
                  ? formatPropertyIdentityFromList(properties, detail.property_id, t)
                  : '—';
              const cat = detail.budget_category_id
                ? budgetCategories.find((c) => c.id === detail.budget_category_id) ?? null
                : null;
              return (
                <AdminModal
                  open
                  size="lg"
                  title={purpose}
                  titleMeta={
                    <span className="text-xs text-muted">
                      {formatUkDate(detail.expense_date)} · {money(detail.amount)}
                    </span>
                  }
                  closeLabel={t('common.close')}
                  onClose={() => setExpenseDetailId(null)}
                  onRequestClose={() => setExpenseDetailId(null)}
                  footer={
                    <div className="flex flex-wrap justify-end gap-2">
                      <AdminSecondaryButton type="button" onClick={() => setExpenseDetailId(null)}>
                        {t('common.close')}
                      </AdminSecondaryButton>
                      {!published && canApproveUkExpenses(staffRole) ? (
                        <>
                          {!isExpenseReturned(detail) ? (
                            <AdminSecondaryButton
                              type="button"
                              onClick={() => {
                                setExpenseDetailId(null);
                                openReturnExpenseNote(detail);
                              }}
                            >
                              {t('admin.expReturn')}
                            </AdminSecondaryButton>
                          ) : null}
                          <AdminPrimaryButton
                            type="button"
                            onClick={() => {
                              setExpenseDetailId(null);
                              openApproveExpenseNote(detail);
                            }}
                          >
                            {t('admin.expPublish')}
                          </AdminPrimaryButton>
                        </>
                      ) : null}
                    </div>
                  }
                >
                  <div className="space-y-4 text-sm">
                    <div className="flex flex-wrap gap-1.5">
                      <StatusBadge
                        label={
                          resubmitted
                            ? t('admin.expStatusResubmitted')
                            : labelExpenseStatus(published, t, detail.status)
                        }
                        tone={
                          isExpenseReturned(detail)
                            ? 'danger'
                            : published
                              ? 'info'
                              : 'warning'
                        }
                      />
                      <StatusBadge
                        label={
                          opening
                            ? t('admin.expOriginOpening')
                            : isClientExpenseCategory(cat)
                              ? t('admin.expOriginClient')
                              : isComplexBudgetUkExpense(detail, budgetCategories)
                                ? t('admin.expOriginComplex')
                                : t('admin.expOriginOperational')
                        }
                        tone="neutral"
                      />
                      {opening ? (
                        <StatusBadge label={t('admin.expOpeningBadgeHint')} tone="neutral" />
                      ) : null}
                    </div>
                    <dl className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <dt className="text-xs text-muted">{t('admin.expAuthor')}</dt>
                        <dd className="mt-0.5 text-foreground">
                          {detail.created_by || t('common.uk')}
                          {detail.created_as_role
                            ? ` · ${labelStaffRole(detail.created_as_role, t)}`
                            : ''}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">{t('admin.expObject')}</dt>
                        <dd className="mt-0.5 text-foreground">{objectLabel}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-muted">{t('admin.expBudgetCategory')}</dt>
                        <dd className="mt-0.5 text-foreground">
                          {cat ? categoryLabel(cat, locale) : t('admin.expBudgetCategoryNone')}
                        </dd>
                      </div>
                      {detail.approved_by ? (
                        <div className="sm:col-span-2">
                          <dt className="text-xs text-muted">
                            {t('admin.expApprovedBy', { name: detail.approved_by })}
                          </dt>
                          {detail.approved_at ? (
                            <dd className="mt-0.5 text-secondary">
                              {formatOwnerDateTime(detail.approved_at, locale)}
                            </dd>
                          ) : null}
                        </div>
                      ) : null}
                    </dl>
                    <div>
                      <p className="text-xs text-muted">{t('admin.expDescriptionLabel')}</p>
                      <p className="mt-1 whitespace-pre-wrap text-foreground">
                        {description || t('admin.expNoDescription')}
                      </p>
                    </div>
                    {approvalNote ? (
                      <div>
                        <p className="text-xs text-muted">{t('admin.expApprovalNoteLabel')}</p>
                        <p className="mt-1 whitespace-pre-wrap text-foreground">{approvalNote}</p>
                      </div>
                    ) : null}
                    {reviewNote ? (
                      <div>
                        <p className="text-xs text-muted">{t('admin.expReturnNote')}</p>
                        <p className="mt-1 whitespace-pre-wrap text-danger">{reviewNote}</p>
                      </div>
                    ) : null}
                    {openingNote &&
                    openingNote.toLocaleLowerCase() !== purpose.toLocaleLowerCase() ? (
                      <div>
                        <p className="text-xs text-muted">{t('admin.expOriginOpening')}</p>
                        <p className="mt-1 whitespace-pre-wrap text-secondary">{openingNote}</p>
                      </div>
                    ) : null}
                    <div>
                      <p className="text-xs text-muted">{t('admin.expReceiptFiles')}</p>
                      {photos.length > 0 ? (
                        <div className="mt-2">
                          <ExpensePhotoStrip urls={photos} size="md" />
                        </div>
                      ) : (
                        <p className="mt-1 text-secondary">{t('admin.expReceiptMissing')}</p>
                      )}
                    </div>
                  </div>
                </AdminModal>
              );
            })()}

            <AdminModal
              open={expenseNoteModal != null}
              size="md"
              title={
                expenseNoteModal?.kind === 'approve'
                  ? t('admin.expApprovalNoteLabel')
                  : t('admin.expReturn')
              }
              closeLabel={t('common.close')}
              onClose={() => {
                if (expenseNoteModal?.busy) return;
                setExpenseNoteModal(null);
              }}
              onRequestClose={() => {
                if (expenseNoteModal?.busy) return;
                setExpenseNoteModal(null);
              }}
              footer={
                <div className="flex flex-wrap justify-end gap-2">
                  <AdminSecondaryButton
                    type="button"
                    disabled={Boolean(expenseNoteModal?.busy)}
                    onClick={() => setExpenseNoteModal(null)}
                  >
                    {t('common.cancel')}
                  </AdminSecondaryButton>
                  <AdminPrimaryButton
                    type="button"
                    disabled={Boolean(expenseNoteModal?.busy)}
                    onClick={() => void submitExpenseNoteModal()}
                  >
                    {expenseNoteModal?.busy
                      ? t('common.saving')
                      : expenseNoteModal?.kind === 'approve'
                        ? t('admin.publish')
                        : t('admin.expReturn')}
                  </AdminPrimaryButton>
                </div>
              }
            >
              <label className="grid gap-1 text-sm text-secondary">
                {expenseNoteModal?.kind === 'approve'
                  ? t('admin.expApprovalNotePrompt')
                  : t('admin.expReturnNote')}
                <textarea
                  className={adminFieldClass}
                  rows={4}
                  value={expenseNoteModal?.note ?? ''}
                  disabled={Boolean(expenseNoteModal?.busy)}
                  autoFocus
                  onChange={(e) =>
                    setExpenseNoteModal((prev) =>
                      prev ? { ...prev, note: e.target.value } : prev,
                    )
                  }
                />
              </label>
            </AdminModal>
          </div>
        );
      }

      // =============================================================
      // ПЕРСОНАЛ
      // =============================================================
      case 'персонал':
        return (
          <div className="min-w-0 space-y-4">
            <p className="text-sm text-secondary">{t('admin.staffLead')}</p>
            <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className="inline-flex rounded-lg border border-border bg-surface p-0.5"
                  role="tablist"
                  aria-label={t('admin.staffLead')}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={staffListTab === 'active'}
                    className={`rounded-md px-3 py-1.5 text-sm ${
                      staffListTab === 'active'
                        ? 'bg-accent text-white'
                        : 'text-secondary hover:bg-hover'
                    }`}
                    onClick={() => setStaffListTab('active')}
                  >
                    {t('admin.staffTabActive')}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={staffListTab === 'archive'}
                    className={`rounded-md px-3 py-1.5 text-sm ${
                      staffListTab === 'archive'
                        ? 'bg-accent text-white'
                        : 'text-secondary hover:bg-hover'
                    }`}
                    onClick={() => setStaffListTab('archive')}
                  >
                    {t('admin.staffTabArchive')}
                  </button>
                </div>
                {staffListTab === 'archive' ? (
                  <p className="text-xs text-muted">{t('admin.staffArchiveHint')}</p>
                ) : null}
              </div>
              {canEditStaff && staffListTab === 'active' ? (
                <div className="flex justify-end">
                  <AdminPrimaryButton type="button" onClick={startNewStaff}>
                    {t('admin.staffAdd')}
                  </AdminPrimaryButton>
                </div>
              ) : null}
              {canEditStaff ? (
                <AdminModal
                  open={showStaffForm}
                  size="workplace"
                  title={editingStaff ? t('admin.staffEdit') : t('admin.staffNew')}
                  titleMeta={
                    editingStaff
                      ? [editingStaff.name, labelStaffRole(editingStaff.role, t)]
                          .filter(Boolean)
                          .join(' · ')
                      : t('admin.staffPositionVsAccessHint')
                  }
                  closeLabel={t('common.close')}
                  entityKey={editingStaff ? `staff-edit-${editingStaff.id}` : 'staff-new'}
                  onClose={() => {
                    if (staffSubmitting) return;
                    setShowStaffForm(false);
                  }}
                  onRequestClose={() => {
                    if (staffSubmitting) return;
                    setShowStaffForm(false);
                  }}
                  footer={
                    <div className="flex flex-wrap justify-end gap-2">
                      <AdminSecondaryButton
                        type="button"
                        disabled={staffSubmitting}
                        onClick={() => setShowStaffForm(false)}
                      >
                        {t('common.cancel')}
                      </AdminSecondaryButton>
                      <AdminPrimaryButton
                        type="submit"
                        form="admin-staff-form"
                        disabled={staffSubmitting}
                      >
                        {staffSubmitting ? t('admin.staffSaving') : t('common.save')}
                      </AdminPrimaryButton>
                    </div>
                  }
                >
                <form
                  id="admin-staff-form"
                  onSubmit={handleSaveStaff}
                  className="space-y-3"
                >
                  {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
                  <p className="text-xs text-muted">{t('admin.staffPositionVsAccessHint')}</p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <input className={adminFieldClass}
                      placeholder={t('admin.staffNamePh')} value={staffForm.name}
                      onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })} required />
                    <label className="grid gap-1 text-sm text-secondary">
                      <span>{t('admin.staffRolePh')}</span>
                      <select className={adminFieldClass}
                        value={staffForm.role}
                        onChange={(e) => {
                          const nextRole = e.target.value;
                          const preset = defaultStaffWorkProfileForRole(nextRole);
                          setStaffForm({
                            ...staffForm,
                            role: nextRole,
                            secondary_roles: staffForm.secondary_roles.filter((r) => r !== nextRole),
                            ...(preset
                              ? {
                                  can_self_claim_requests: preset.can_self_claim_requests,
                                  can_receive_work_orders: preset.can_receive_work_orders,
                                  categories:
                                    editingStaff && staffForm.categories.length > 0
                                      ? Array.from(
                                          new Set([...staffForm.categories, ...preset.categories]),
                                        )
                                      : [...preset.categories],
                                }
                              : {}),
                          });
                        }} required>
                        <option value="" disabled>{t('admin.staffRolePh')}</option>
                        {STAFF_ROLE_OPTIONS.map((role) => (
                          <option key={role.value} value={role.value}>{labelStaffRole(role.value, t)}</option>
                        ))}
                      </select>
                    </label>
                    <div className="grid gap-1 text-sm text-secondary sm:col-span-2 lg:col-span-3">
                      <span>{t('admin.staffSecondaryRoles')}</span>
                      <p className="text-xs text-muted">{t('admin.staffSecondaryRolesLead')}</p>
                      <div className="flex flex-wrap gap-3 pt-1">
                        {STAFF_ROLE_OPTIONS.filter((role) => role.value !== staffForm.role).map((role) => {
                          const checked = staffForm.secondary_roles.includes(role.value);
                          return (
                            <label key={role.value} className="flex items-center gap-2 text-sm text-secondary">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={!staffForm.role}
                                onChange={(e) => {
                                  setStaffForm({
                                    ...staffForm,
                                    secondary_roles: e.target.checked
                                      ? [...staffForm.secondary_roles, role.value]
                                      : staffForm.secondary_roles.filter((r) => r !== role.value),
                                  });
                                }}
                              />
                              {labelStaffRole(role.value, t)}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                    <input className={adminFieldClass}
                      placeholder={t('admin.staffEmailPh')} type="email" value={staffForm.email}
                      onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })} />
                    <input className={adminFieldClass}
                      placeholder={t('admin.staffPhonePh')} value={staffForm.phone}
                      onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })} />
                    {showStaffSalary ? (
                      <input className={adminFieldClass}
                        placeholder={t('admin.staffSalaryPh')} type="number" value={staffForm.salary_eur}
                        onChange={(e) => setStaffForm({ ...staffForm, salary_eur: e.target.value })} />
                    ) : null}
                    <label className="flex items-center gap-2 text-sm text-secondary">
                      <input type="checkbox" checked={staffForm.active}
                        onChange={(e) => setStaffForm({ ...staffForm, active: e.target.checked })}
                        disabled={!editingStaff && staffFormSendInvite}
                      />
                      {t('admin.staffActive')}
                    </label>
                    {!editingStaff ? (
                      <label className="flex items-center gap-2 text-sm text-secondary sm:col-span-2">
                        <input
                          type="checkbox"
                          checked={staffFormSendInvite}
                          onChange={(e) => setStaffFormSendInvite(e.target.checked)}
                        />
                        {t('admin.staffSendInviteOnCreate')}
                      </label>
                    ) : null}
                  </div>
                  {staffInviteNotice ? (
                    <AdminInlineAlert tone="success">
                      <span className="break-all">{staffInviteNotice}</span>
                      {staffInviteLink ? (
                        <button
                          type="button"
                          className="ml-2 underline"
                          onClick={() => void navigator.clipboard.writeText(staffInviteLink)}
                        >
                          {t('admin.staffInviteCopyLink')}
                        </button>
                      ) : null}
                    </AdminInlineAlert>
                  ) : null}
                  {staffForm.role === 'администрация' ? (
                    <AdminInlineAlert tone="warning">{t('admin.staffRoleAdminWarn')}</AdminInlineAlert>
                  ) : staffForm.role === 'бухгалтер' ? (
                    <p className="text-xs text-secondary">{t('admin.staffRoleHintAccountant')}</p>
                  ) : staffForm.role === 'инженер' ? (
                    <p className="text-xs text-secondary">{t('admin.staffRoleHintEngineer')}</p>
                  ) : staffForm.role === 'уборщик' ? (
                    <p className="text-xs text-secondary">{t('admin.staffRoleHintCleaner')}</p>
                  ) : staffForm.role === 'садовник' ? (
                    <p className="text-xs text-secondary">{t('admin.staffRoleHintGardener')}</p>
                  ) : staffForm.role === 'охрана' ? (
                    <p className="text-xs text-secondary">{t('admin.staffRoleHintGuard')}</p>
                  ) : null}
                  <div className="space-y-3 rounded-[12px] border border-border bg-surface-secondary/80 p-3 sm:col-span-2 lg:col-span-3">
                    <p className="text-sm font-semibold text-foreground">{t('admin.staffAccessRightsTitle')}</p>
                    <p className="text-xs text-muted">{t('admin.woResponsibility')}</p>
                    <label className="flex items-center gap-2 text-sm text-secondary">
                      <input
                        type="checkbox"
                        checked={staffForm.can_receive_work_orders}
                        onChange={(e) =>
                          setStaffForm({ ...staffForm, can_receive_work_orders: e.target.checked })
                        }
                      />
                      {t('admin.woCanReceiveWorkOrders')}
                    </label>
                    <label className="flex items-center gap-2 text-sm text-secondary">
                      <input
                        type="checkbox"
                        checked={staffForm.can_self_claim_requests}
                        onChange={(e) =>
                          setStaffForm({ ...staffForm, can_self_claim_requests: e.target.checked })
                        }
                      />
                      {t('admin.woCanSelfClaim')}
                    </label>
                    <div>
                      <p className="mb-2 text-xs text-muted">{t('admin.woRequestCategories')}</p>
                      <div className="flex flex-wrap gap-3">
                        {REQUEST_WORK_CATEGORIES.map((cat) => {
                          const checked = staffForm.categories.includes(cat);
                          return (
                            <label key={cat} className="flex items-center gap-2 text-sm text-secondary">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setStaffForm({
                                    ...staffForm,
                                    categories: e.target.checked
                                      ? [...staffForm.categories, cat]
                                      : staffForm.categories.filter((c) => c !== cat),
                                  });
                                }}
                              />
                              {labelCategory(cat, t)}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  {isBuildingModuleEnabled(buildingModules, 'inventory') ? (
                    <div className="space-y-3 rounded-[12px] border border-border bg-surface-secondary/80 p-3 sm:col-span-2 lg:col-span-3">
                      <p className="text-sm font-semibold text-foreground">{t('admin.invStaffRespTitle')}</p>
                      <label className="flex items-center gap-2 text-sm text-secondary">
                        <input
                          type="checkbox"
                          checked={staffForm.inventory.hasAccess}
                          onChange={(e) =>
                            setStaffForm({
                              ...staffForm,
                              inventory: withInventoryAccess(staffForm.inventory, e.target.checked),
                            })
                          }
                        />
                        {t('admin.invStaffRespAccess')}
                      </label>
                      {staffForm.inventory.hasAccess ? (
                        <div className="space-y-2 pl-1">
                          <label className="flex items-center gap-2 text-sm text-secondary">
                            <input
                              type="checkbox"
                              checked={staffForm.inventory.canView}
                              onChange={(e) =>
                                setStaffForm({
                                  ...staffForm,
                                  inventory: { ...staffForm.inventory, canView: e.target.checked },
                                })
                              }
                            />
                            {t('admin.invStaffRespView')}
                          </label>
                          <label className="flex items-center gap-2 text-sm text-secondary">
                            <input
                              type="checkbox"
                              checked={staffForm.inventory.canSessionParticipate}
                              onChange={(e) =>
                                setStaffForm({
                                  ...staffForm,
                                  inventory: {
                                    ...staffForm.inventory,
                                    canSessionParticipate: e.target.checked,
                                  },
                                })
                              }
                            />
                            {t('admin.invStaffRespParticipate')}
                          </label>
                          <label className="flex items-center gap-2 text-sm text-secondary">
                            <input
                              type="checkbox"
                              checked={staffForm.inventory.canEditAssets}
                              onChange={(e) =>
                                setStaffForm({
                                  ...staffForm,
                                  inventory: {
                                    ...staffForm.inventory,
                                    canEditAssets: e.target.checked,
                                  },
                                })
                              }
                            />
                            {t('admin.invStaffRespEditAssets')}
                          </label>
                          <label className="flex items-center gap-2 text-sm text-secondary">
                            <input
                              type="checkbox"
                              checked={staffForm.inventory.canStockMove}
                              onChange={(e) =>
                                setStaffForm({
                                  ...staffForm,
                                  inventory: {
                                    ...staffForm.inventory,
                                    canStockMove: e.target.checked,
                                  },
                                })
                              }
                            />
                            {t('admin.invStaffRespStockMove')}
                          </label>
                          <label className="flex items-center gap-2 text-sm text-secondary">
                            <input
                              type="checkbox"
                              checked={staffForm.inventory.canRecordMaintenance}
                              onChange={(e) =>
                                setStaffForm({
                                  ...staffForm,
                                  inventory: {
                                    ...staffForm.inventory,
                                    canRecordMaintenance: e.target.checked,
                                  },
                                })
                              }
                            />
                            {t('admin.invStaffRespMaintenance')}
                          </label>
                          <p className="text-xs text-muted">{t('admin.invStaffRespHint')}</p>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </form>
                </AdminModal>
              ) : null}
              {staffForList.length === 0 ? (
                <AdminEmptyState
                  title={
                    staffListTab === 'archive' ? t('admin.staffTabArchive') : t('admin.staffEmpty')
                  }
                />
              ) : (
                <>
                  <div className="space-y-2 md:hidden">
                    {staffForList.map((s) => (
                      <div
                        key={s.id}
                        role={canEditStaff ? 'button' : undefined}
                        tabIndex={canEditStaff ? 0 : undefined}
                        onClick={canEditStaff ? () => void startEditStaff(s) : undefined}
                        onKeyDown={
                          canEditStaff
                            ? (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  void startEditStaff(s);
                                }
                              }
                            : undefined
                        }
                        className={`rounded-[12px] border border-border bg-surface p-3 ${
                          canEditStaff
                            ? 'cursor-pointer hover:bg-hover/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40'
                            : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium text-foreground" title={s.name}>
                              {s.name}
                            </div>
                            <div className="text-xs text-secondary">
                              {[s.role, ...(s.secondary_roles ?? [])]
                                .filter(Boolean)
                                .map((r) => labelStaffRole(r, t))
                                .join(' · ')}
                            </div>
                          </div>
                          <StatusBadge
                            label={
                              staffActivationById[s.id]?.status === 'pending_activation'
                                ? t('admin.staffStatusPendingInvite')
                                : s.active
                                  ? t('admin.staffStatusActive')
                                  : t('admin.staffStatusInactive')
                            }
                            tone={
                              staffActivationById[s.id]?.status === 'pending_activation'
                                ? 'warning'
                                : s.active
                                  ? 'success'
                                  : 'neutral'
                            }
                          />
                        </div>
                        <div className="mt-1 truncate text-xs text-muted" title={s.email ?? undefined}>
                          {s.email?.trim() || '—'}
                        </div>
                        <div className="mt-0.5 text-xs text-muted">{s.phone?.trim() || '—'}</div>
                        {showStaffSalary ? (
                          <div className="mt-1 text-sm text-foreground">
                            {s.salary_eur ? money(s.salary_eur) : '—'}
                          </div>
                        ) : null}
                        {canEditStaff ? (
                          <div
                            className="mt-2 flex flex-wrap items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                          >
                            {s.email?.trim() ? (
                              <AdminSecondaryButton
                                type="button"
                                onClick={() =>
                                  void sendStaffInviteForId(s.id, {
                                    name: s.name,
                                    role: s.role,
                                    email: s.email ?? undefined,
                                  }).then(() => loadAll())
                                }
                              >
                                {staffActivationById[s.id]?.status === 'pending_activation'
                                  ? t('admin.staffInviteResend')
                                  : t('admin.staffInviteSend')}
                              </AdminSecondaryButton>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => void startEditStaff(s)}
                              title={t('admin.staffEdit')}
                              aria-label={t('admin.staffEdit')}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-accent hover:bg-hover"
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                            </button>
                            {staffListTab === 'active' ? (
                              <button
                                type="button"
                                onClick={() => void handleArchiveStaff(s.id)}
                                title={t('admin.staffArchive')}
                                aria-label={t('admin.staffArchive')}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-danger hover:bg-hover"
                              >
                                <Archive className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[720px] text-sm">
                      <thead>
                        <tr className={adminTableHeadRowClass}>
                          <th className={adminTableCellClass}>{t('admin.staffNamePh')}</th>
                          <th className={adminTableCellClass}>{t('admin.staffRolePh')}</th>
                          <th className={adminTableCellClass}>{t('admin.staffEmailPh')}</th>
                          <th className={adminTableCellClass}>{t('admin.staffPhonePh')}</th>
                          {showStaffSalary ? (
                            <th className={adminTableCellClass}>{t('admin.staffSalaryPh')}</th>
                          ) : null}
                          <th className={adminTableCellClass}>{t('admin.status')}</th>
                          {canEditStaff ? (
                            <th className={adminTableCellClass}>{t('admin.colActions')}</th>
                          ) : null}
                        </tr>
                      </thead>
                      <tbody>
                        {staffForList.map((s) => (
                          <tr
                            key={s.id}
                            className={`${adminTableRowClass} ${
                              canEditStaff
                                ? 'cursor-pointer hover:bg-hover/50 focus-within:bg-hover/30'
                                : ''
                            }`}
                            onClick={canEditStaff ? () => void startEditStaff(s) : undefined}
                          >
                            <td className={`${adminTableCellClass} max-w-[12rem] font-medium text-foreground`}>
                              <span className="block truncate" title={s.name}>
                                {s.name}
                              </span>
                            </td>
                            <td className={adminTableCellClass}>
                              {[s.role, ...(s.secondary_roles ?? [])]
                                .filter(Boolean)
                                .map((r) => labelStaffRole(r, t))
                                .join(' · ')}
                            </td>
                            <td className={`${adminTableCellClass} max-w-[14rem]`}>
                              <span className="block truncate" title={s.email ?? undefined}>
                                {s.email?.trim() || '—'}
                              </span>
                            </td>
                            <td className={adminTableCellClass}>{s.phone?.trim() || '—'}</td>
                            {showStaffSalary ? (
                              <td className={adminTableCellClass}>
                                {s.salary_eur ? money(s.salary_eur) : '—'}
                              </td>
                            ) : null}
                            <td className={adminTableCellClass}>
                              <StatusBadge
                                label={
                                  staffActivationById[s.id]?.status === 'pending_activation'
                                    ? t('admin.staffStatusPendingInvite')
                                    : s.active
                                      ? t('admin.staffStatusActive')
                                      : t('admin.staffStatusInactive')
                                }
                                tone={
                                  staffActivationById[s.id]?.status === 'pending_activation'
                                    ? 'warning'
                                    : s.active
                                      ? 'success'
                                      : 'neutral'
                                }
                              />
                            </td>
                            {canEditStaff ? (
                              <td className={adminTableCellClass}>
                                <div
                                  className="flex flex-wrap items-center gap-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {s.email?.trim() ? (
                                    <button
                                      type="button"
                                      className="rounded-md border border-border px-2 py-1 text-xs text-secondary hover:bg-hover"
                                      onClick={() =>
                                        void sendStaffInviteForId(s.id, {
                                          name: s.name,
                                          role: s.role,
                                          email: s.email ?? undefined,
                                        }).then(() => loadAll())
                                      }
                                    >
                                      {staffActivationById[s.id]?.status === 'pending_activation'
                                        ? t('admin.staffInviteResend')
                                        : t('admin.staffInviteSend')}
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => void startEditStaff(s)}
                                    title={t('admin.staffEdit')}
                                    aria-label={t('admin.staffEdit')}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-accent hover:bg-hover"
                                  >
                                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                                  </button>
                                  {staffListTab === 'active' ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleArchiveStaff(s.id)}
                                      title={t('admin.staffArchive')}
                                      aria-label={t('admin.staffArchive')}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-danger hover:bg-hover"
                                    >
                                      <Archive className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </div>
        );

      case 'уведомления': {
        if (!canManageCriticalAccess) {
          return (
            <AdminEmptyState
              title={t('admin.notifications')}
              text={t('admin.errForbidden')}
            />
          );
        }
        const notifyTab = parseNotificationsTab(searchParams.get('tab'));
        return (
          <AdminNotificationsWorkplace
            supabase={supabase}
            canManage={canManageCriticalAccess}
            activeTab={notifyTab}
            onTabChange={(tab) => openSectionTab('уведомления', tab)}
            onRegisterLeaveGuard={(guard) => {
              sectionLeaveGuardRef.current = guard;
            }}
          />
        );
      }

      case 'настройки': {
        const overviewCardEligibility: Record<OverviewCardKey, boolean> = {
          apartments: canReadPropertyDirectory,
          active_requests: canManageCriticalAccess && showRequests,
          internet_open_tasks: showInternetOverviewCard,
          service_lock: showServiceLock,
          support_debt: canReadSupportFinance && showSupportFee,
          open_polls: canManageCriticalAccess && showPolls,
        };
        const overviewCardLabel = (key: OverviewCardKey) => {
          switch (key) {
            case 'apartments':
              return t('admin.apartments');
            case 'active_requests':
              return t('admin.activeReq');
            case 'internet_open_tasks':
              return t('admin.internetOverviewCard');
            case 'service_lock':
              return t('admin.serviceLockOverviewCard');
            case 'support_debt':
              return t('admin.kpiDebtTitle');
            case 'open_polls':
              return t('admin.kpiPollsTitle');
            default:
              return key;
          }
        };
        const toggleOverviewCard = (key: OverviewCardKey, enabled: boolean) => {
          setOverviewCardPrefs((prev) => {
            const next = { ...prev, [key]: enabled };
            persistOverviewCardPrefs(next);
            return next;
          });
        };
        const eligibleOverviewCards = OVERVIEW_CARD_KEYS.filter(
          (key) => overviewCardEligibility[key],
        );
        const settingsTabRaw = searchParams.get('tab');
        const settingsTab = isPersonalSettingsRole
          ? parsePersonalSettingsTab(settingsTabRaw)
          : parseSettingsTab(settingsTabRaw);
        return (
          <AdminSettingsHub
            t={t}
            supabase={supabase}
            canManageCriticalAccess={canManageCriticalAccess}
            canChangeBuildingModules={canChangeBuildingModules}
            moduleFilter={searchParams.get('moduleFilter') ?? 'all'}
            onModulesChanged={() => void refreshBuildingModules()}
            activeTab={settingsTab}
            onTabChange={(tab: SettingsTabId) => openSectionTab('настройки', tab)}
            onNavigateSection={(section) => navigateAdminSection(section as AdminSection)}
            personalOnly={isPersonalSettingsRole}
            personalRoleHint={
              isAccountantPrimary || isAccountantRole
                ? 'accountant'
                : isEngineerRole
                  ? 'engineer'
                  : isGardenerRole
                    ? 'gardener'
                    : isCleanerRole
                      ? 'cleaner'
                      : 'staff'
            }
            overviewCards={eligibleOverviewCards.map((key) => ({
              key,
              label: overviewCardLabel(key),
              enabled: isOverviewCardEnabled(overviewCardPrefs, key),
              onToggle: (next) => toggleOverviewCard(key, next),
            }))}
          />
        );
      }

      case 'платформа':
        if (!showPlatformSupport) {
          return (
            <AdminEmptyState
              title={t('admin.platformTitle')}
              text={t('admin.platformAccessDenied')}
            />
          );
        }
        return (
          <AdminPlatformSupport
            supabase={supabase}
            staffRole={staffRole}
            buildingModules={buildingModules}
          />
        );

      case 'активация':
        if (!showUserActivation) {
          return (
            <AdminEmptyState title={t('admin.uaTitle')} text={t('admin.uaAccessDenied')} />
          );
        }
        return (
          <>
            <AdminUserActivation
              supabase={supabase}
              staffRole={staffRole}
              onOpenBook={openUaBookOverlay}
              bookOverlayClosedToken={uaBookClosedToken}
            />
            {uaBookOverlayPropertyId !== '' ? (
              <AdminPropertyBook
                presentation="cardOverlay"
                supabase={supabase}
                properties={properties}
                staffRole={staffRole}
                focusPropertyId={uaBookOverlayPropertyId}
                focusToken={uaBookOverlayToken}
                onDeepLinkCardClose={closeUaBookOverlay}
              />
            ) : null}
          </>
        );

      case 'начальная_настройка':
        if (!canManageCriticalAccess) {
          return (
            <AdminEmptyState title={t('admin.is1Title')} text={t('admin.is1AccessDenied')} />
          );
        }
        // Same catalog + wizard as Settings → Modules, pre-filtered to modules that need setup.
        return (
          <AdminInitialSetup
            supabase={supabase}
            t={t}
            defaultFilter="needs_setup"
            onModulesChanged={() => void refreshBuildingModules()}
          />
        );

      // =============================================================
      // ОПРОСЫ
      // =============================================================
      case 'опросы':
        return (
          <AdminPolls
            supabase={supabase}
            polls={polls}
            pollOptions={pollOptions}
            pollVotes={pollVotes}
            pollVoteHistory={pollVoteHistory}
            properties={properties}
            canManage={canManageCriticalAccess}
            createNonce={pollCreateNonce}
            onChanged={loadAll}
            onError={setError}
          />
        );

      // =============================================================
      // ОБЪЯВЛЕНИЯ
      // =============================================================
      case 'объявления':
        return (
          <AdminAnnouncements
            supabase={supabase}
            announcements={announcements}
            canManage={canManageCriticalAccess}
            createNonce={annCreateNonce}
            onChanged={loadAll}
            onError={setError}
          />
        );

      case 'тарифы': {
        const tariffPolicyYearRaw = Number(searchParams.get('year') ?? '');
        const tariffPolicyYear =
          Number.isFinite(tariffPolicyYearRaw) && tariffPolicyYearRaw >= 2000
            ? Math.floor(tariffPolicyYearRaw)
            : null;
        return (
          <AdminTariffs
            supabase={supabase}
            locale={locale}
            staffRole={staffRole}
            staffActive={staffActive}
            enabledModules={{
              water: isBuildingModuleEnabled(buildingModules, 'water'),
              electricity: isBuildingModuleEnabled(buildingModules, 'electricity'),
              internet: isBuildingModuleEnabled(buildingModules, 'internet'),
              support_fee: isBuildingModuleEnabled(buildingModules, 'support_fee'),
              capital_repair: isBuildingModuleEnabled(buildingModules, 'capital_repair'),
            }}
            tab={searchParams.get('tab')}
            onTabChange={(next) => openSectionTab('тарифы', next)}
            policyYear={tariffPolicyYear}
            focusTariffKey={searchParams.get('tariff')}
            returnSearch={searchParams.get('return')}
          />
        );
      }

      case 'отчётность':
        return (
          <AdminReports
            supabase={supabase}
            properties={propertiesForApartmentRegisters}
            requests={requests}
            ukExpenses={ukExpenses}
            ledger={ledger}
            staff={staff}
            supportRate={supportRate}
            years={expenseYears}
            showSalary={showStaffSalary}
            supportAssessments={supportAssessments}
            supportAssessmentsLoaded={supportAssessmentsLoaded}
            budgetCategories={budgetCategories}
            enabledUtilityModules={{
              water: isBuildingModuleEnabled(buildingModules, 'water'),
              electricity: isBuildingModuleEnabled(buildingModules, 'electricity'),
              internet: isBuildingModuleEnabled(buildingModules, 'internet'),
            }}
          />
        );

      // =============================================================
      // ЧАТ
      // =============================================================
      case 'чат': {
        const chatThreadDisplayName = (item: ChatThreadItem) =>
          item.guestAccessId
            ? item.guestLabel ?? t('account.guestChatSender')
            : item.property.owner_name?.trim() || t('account.ownerChatSender');
        const chatThreadMeta = (item: {
          property: Property;
          guestAccessId: string | null;
        }) =>
          `${formatPropertyIdentity(item.property, t)} · ${
            item.guestAccessId ? t('account.guestChatSender') : t('account.ownerChatSender')
          }`;
        const chatThreadTime = (iso: string | null | undefined) => {
          if (!iso) return '';
          const dt = new Date(iso);
          if (Number.isNaN(dt.getTime()) || dt.getTime() === 0) return '';
          const now = new Date();
          if (dt.toDateString() === now.toDateString()) {
            return dt.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
          }
          return formatOwnerDate(iso, locale);
        };
        /** Hide verify/seed marker bodies from list previews; keep raw text in stored messages. */
        const chatListPreview = (m: ChatMessage) => {
          const raw = chatPreviewText(m.message, m.file_name, m.photo_url);
          if (/^(uk-card-reply|verify-unread)-/i.test(raw.trim())) return '…';
          return raw;
        };
        return (
          <div
            className={`${adminCardClass} flex min-h-0 flex-1 overflow-hidden p-0`}
          >
            <div
              className={`min-h-0 w-full flex-col md:w-[min(22rem,32%)] md:flex-shrink-0 md:border-r md:border-border ${
                selectedChatProperty ? 'hidden md:flex' : 'flex'
              }`}
            >
              <div className="border-b border-border bg-surface px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">
                  {t('admin.dialogs')}
                  {totalUnreadChats > 0 ? (
                    <span className="ml-1 font-normal text-muted">
                      {t('admin.dialogsNew', { n: totalUnreadChats })}
                    </span>
                  ) : null}
                </h2>
              </div>
              <div className="flex-1 overflow-y-auto">
                {chatThreads.length === 0 ? (
                  <div className="p-4">
                    <AdminEmptyState title={t('admin.noDialogs')} />
                  </div>
                ) : (
                  chatThreads.map((item) => {
                    const selected = selectedChatThread?.key === item.key;
                    const preview = item.lastMessage ? chatListPreview(item.lastMessage) : '';
                    const previewPrefix =
                      item.lastMessage?.sender === 'uk'
                        ? `${t('common.uk')}: `
                        : item.lastMessage?.sender === 'guest'
                          ? `${t('account.guestChatSender')}: `
                          : '';
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setSelectedChatThread(item)}
                        className={`w-full border-b border-border px-4 py-3 text-left transition-colors hover:bg-hover/60 ${
                          selected ? 'border-l-[3px] border-l-accent bg-accent-bg' : 'border-l-[3px] border-l-transparent'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="truncate text-sm font-semibold text-foreground">
                                {chatThreadDisplayName(item)}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {item.lastMessage ? (
                                  <span className="text-[11px] tabular-nums text-muted">
                                    {chatThreadTime(item.lastMessage.created_at)}
                                  </span>
                                ) : null}
                                {item.unread > 0 ? (
                                  <span className="min-w-[1.25rem] rounded-full bg-danger px-1.5 py-0.5 text-center text-[10px] font-medium text-white">
                                    {item.unread}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                            <div className="mt-0.5 truncate text-xs text-muted">
                              {chatThreadMeta(item)}
                            </div>
                            {preview ? (
                              <div className="mt-1 truncate text-xs text-foreground/80">
                                {previewPrefix}
                                {preview}
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
            <div
              className={`min-h-0 min-w-0 flex-1 flex-col ${
                selectedChatProperty ? 'flex' : 'hidden md:flex'
              }`}
            >
              {selectedChatProperty && selectedChatThread ? (
                <>
                  <div className="flex items-start gap-2 border-b border-border bg-surface px-3 py-3 md:px-5">
                    <button
                      type="button"
                      onClick={() => setSelectedChatThread(null)}
                      className="mt-0.5 shrink-0 rounded-lg px-2 py-1 text-sm text-secondary hover:bg-hover md:hidden"
                    >
                      ← {t('common.back')}
                    </button>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-sm font-semibold text-foreground">
                        {chatThreadDisplayName(selectedChatThread)}
                      </h2>
                      <div className="truncate text-xs text-muted">
                        {chatThreadMeta(selectedChatThread)}
                      </div>
                    </div>
                  </div>
                  <div
                    ref={chatScrollRef}
                    className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 md:p-4"
                  >
                    {chatMessages.length === 0 ? (
                      <div className="flex h-full items-center justify-center p-4">
                        <AdminEmptyState title={t('admin.noChatMessages')} />
                      </div>
                    ) : (
                      chatMessages.map((m) => {
                        const isUk = m.sender === 'uk';
                        const isGuestMsg = m.sender === 'guest';
                        const author = isGuestMsg
                          ? t('account.guestChatSender')
                          : isUk
                            ? t('common.uk')
                            : t('account.ownerChatSender');
                        return (
                          <div
                            key={m.id}
                            className={`flex ${isUk ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`w-fit max-w-[85%] rounded-2xl px-3.5 py-2 text-sm md:max-w-[70%] ${
                                isUk
                                  ? 'rounded-br-sm bg-accent-bg text-foreground'
                                  : isGuestMsg
                                    ? 'rounded-bl-sm border border-accent/30 bg-accent-bg/70 text-foreground'
                                    : 'rounded-bl-sm border border-border bg-hover text-foreground'
                              }`}
                            >
                              <div className="mb-0.5 text-[11px] font-medium text-secondary">
                                {author}
                              </div>
                              {m.photo_url ? (
                                <div className={m.message.trim() ? 'mb-2' : ''}>
                                  <ChatMedia url={m.photo_url} fileName={m.file_name} />
                                </div>
                              ) : null}
                              {m.message.trim() ? (
                                <div className="whitespace-pre-wrap break-words">{m.message}</div>
                              ) : null}
                              <div className="mt-1 text-[10px] text-muted">
                                {formatOwnerDateTime(m.created_at, locale)}
                                {isUk ? (
                                  <span className="ml-2">
                                    {m.read_by_owner
                                      ? t('admin.chatMsgRead')
                                      : t('admin.chatMsgSent')}
                                  </span>
                                ) : null}
                                {!isUk &&
                                  isNewOwnerMessage(
                                    m,
                                    chatMessages,
                                    ukChatSeen[
                                      selectedChatThread.guestAccessId
                                        ? `${selectedChatProperty.id}:${selectedChatThread.guestAccessId}`
                                        : String(selectedChatProperty.id)
                                    ],
                                  ) && (
                                    <span className="ml-2 text-danger">
                                      ● {t('account.newMsg')}
                                    </span>
                                  )}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <form
                    onSubmit={handleSendChat}
                    className="shrink-0 border-t border-border bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3"
                  >
                    <div className="flex items-center gap-2">
                      <AppFilePicker
                        variant="icon"
                        accept={CHAT_FILE_ACCEPT}
                        disabled={chatSending}
                        files={chatFile ? [chatFile] : []}
                        aria-label={t('account.chatAttachHint', { size: '25' })}
                        onChange={(picked) => setChatFile(picked[0] ?? null)}
                      />
                      <input
                        className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-4 py-2.5 text-base text-foreground placeholder:text-placeholder focus:border-accent focus:outline-none md:text-sm"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={t('admin.platformMessagePh')}
                        disabled={chatSending}
                      />
                      <button
                        type="submit"
                        disabled={chatSending || (!chatInput.trim() && !chatFile)}
                        className="shrink-0 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {chatSending ? '…' : t('common.send')}
                      </button>
                    </div>
                  </form>
                </>
              ) : (
                <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted">
                  {t('admin.pickDialog')}
                </div>
              )}
            </div>
          </div>
        );
      }

      // =============================================================
      // ТАКСА ПОДДЕРЖКИ
      // =============================================================
      case 'такса': {
        const feeTabRaw = searchParams.get('tab');
        // Финансы → Такса поддержки: payments register only (panel=finance, ff* filters).
        // Legacy tab=register aliases to overview inside AdminSupportFeeWorkplace.
        const feePanel = feeTabRaw === 'finance' ? 'finance' : 'all';
        const feePropertyRaw = Number(searchParams.get('property') ?? '');
        const feeFocusProperty =
          Number.isFinite(feePropertyRaw) && feePropertyRaw > 0 ? feePropertyRaw : '';
        // Title lives only in the top AMADEUS 11 chrome (same as water / electricity).
        return (
          <>
            {supportFeeMissing ? (
              <div className="mb-4">
                <AdminInlineAlert tone="warning">{t('admin.feeMissingTables')}</AdminInlineAlert>
              </div>
            ) : null}
            <AdminSupportFeeWorkplace
              supabase={supabase}
              properties={propertiesForApartmentRegisters}
              staffRole={staffRole}
              staffActive={staffActive}
              supportFeeMissing={supportFeeMissing}
              panel={feePanel}
              tab={feeTabRaw}
              onTabChange={(next) => openUtilityTab('такса', next)}
              focusPropertyId={feeFocusProperty}
              onPropertyChange={(id) => {
                // history.replaceState only — router.replace races and can resurrect `property` after «К реестру».
                if (typeof window === 'undefined') return;
                const params = new URLSearchParams(window.location.search);
                params.set('section', 'такса');
                if (id === '' || id == null) params.delete('property');
                else params.set('property', String(id));
                const qs = params.toString();
                const url = qs ? `${pathname}?${qs}` : pathname;
                window.history.replaceState(window.history.state, '', url);
              }}
              onOpenTariffs={(opts) => {
                const params = new URLSearchParams(searchParams.toString());
                params.set('section', 'тарифы');
                // Rate edits stay in Tariffs; annual policy opens the SF tab + existing editor.
                params.set('tab', opts?.focus === 'rate' ? 'support_fee' : 'annual_policy');
                if (opts?.year != null && Number.isFinite(opts.year)) {
                  params.set('year', String(Math.floor(opts.year)));
                } else {
                  params.delete('year');
                }
                const qs = params.toString();
                router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
              }}
              onReload={loadAll}
            />
          </>
        );
      }

      case 'депозит':
        return (
          <AdminOwnerDeposit
            supabase={supabase}
            properties={propertiesForApartmentRegisters}
            canOperate={canReadSupportFinance || isAccountantRole}
          />
        );

      default:
        return null;
    }
  }

  function menuBadgeCounts() {
    return {
      pendingTransfers: pendingTransfersCount,
      openPolls: openPollsCount,
      unreadChats: totalUnreadChats,
      newRequests: newRequestsCount,
      pendingExpenses: pendingUkExpenses.length,
      returnedExpenses: returnedUkExpenses.length,
      pendingCleaningOrders: pendingCleaningOrdersCount,
      pendingSecurityRequests: pendingSecurityRequestsCount,
      // «Мои задачи» = active assigned; «Доступные заявки» = claimable pool;
      // «Интернет» = claimable + own open enable/disable WOs.
      activeMyTasks: myActiveTasksCount,
      claimableRequests: overviewClaimableCount,
      internetOpenTasks: Math.max(0, Number(internetOpenTasks) || 0),
    };
  }

  function navBadge(key: AdminSection, groupId?: string) {
    const counts = menuBadgeCounts();
    // Finance → Интернет is payments only; enable/disable tasks badge utilities Internet.
    if (key === 'интернет' && groupId === 'finance') {
      return adminNavBadgeCount(key, { ...counts, internetOpenTasks: 0 });
    }
    return adminNavBadgeCount(key, counts);
  }

  function navGroupBadge(items: readonly AdminSection[], groupId?: string) {
    const counts = menuBadgeCounts();
    if (groupId === 'finance') {
      return adminNavGroupBadgeCount(items, { ...counts, internetOpenTasks: 0 });
    }
    return adminNavGroupBadgeCount(items, counts);
  }

  function renderNavButton(key: AdminSection, nested: boolean, groupId: string) {
    const item = menuByKey.get(key);
    if (!item) return null;
    const active = isAdminNavLeafActive({
      section: key,
      groupId,
      activeSection: activeMenu,
      tab: activeTabQuery,
    });
    const badge = navBadge(key, groupId);
    return (
      <button
        key={`${groupId}-${key}`}
        type="button"
        onClick={() => {
          if (
            key === 'вода' ||
            key === 'электроэнергия' ||
            key === 'интернет' ||
            key === 'такса' ||
            key === 'капремонт'
          ) {
            // Economy modules → overview. Finance dual-entry = payments register only
            // (tab=finance keeps Финансы nav active; no module chrome).
            const defaultTab = groupId === 'finance' ? 'finance' : 'overview';
            openUtilityTab(key, defaultTab);
            return;
          }
          navigateAdminSection(key);
        }}
        title={item.label}
        aria-current={active ? 'page' : undefined}
        className={`flex w-full min-w-0 items-center overflow-hidden rounded-lg border text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
          sidebarOpen
            ? nested
              ? 'min-h-8 gap-2 py-1.5 pl-7 pr-2'
              : 'min-h-9 gap-2 px-2 py-1.5'
            : 'h-9 justify-center px-0'
        } ${
          active
            ? 'border-accent/40 bg-accent-bg font-semibold text-accent shadow-[inset_3px_0_0_0_var(--accent)]'
            : 'border-transparent bg-transparent font-normal text-secondary hover:bg-hover/70 hover:text-foreground'
        }`}
      >
        <span
          className={`relative inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md leading-none ${navSectionIconChipClass(key)} ${
            active ? 'ring-1 ring-accent/30' : ''
          }`}
        >
          {item.icon}
          {!sidebarOpen && badge > 0 ? (
            <span
              className={`absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full ${
                key === 'чат' ? 'bg-danger' : 'bg-warning'
              }`}
            />
          ) : null}
        </span>
        {sidebarOpen ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="whitespace-normal break-words text-left leading-snug">
              {item.label}
            </span>
            {badge > 0 ? (
              <span
                className={`ml-auto min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[10px] font-semibold ${
                  key === 'чат' ? 'bg-danger text-white' : 'bg-warning text-gray-900'
                }`}
              >
                {badge}
              </span>
            ) : null}
          </span>
        ) : null}
      </button>
    );
  }

  if (!authReady) {
    return <AdminLoadingScreen label={t('admin.loading')} />;
  }

  if (!allowed || !firstRunChecked) {
    return <AdminLoadingScreen label={t('admin.loading')} />;
  }

  // R1-RC8: first-run RPC failure — block admin, offer retry (no fail-open).
  if (firstRunLoadError) {
    return (
      <div className="min-h-dvh bg-background text-foreground">
        <header className="border-b border-border bg-surface">
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 md:px-6 md:py-4">
            <BrandMark compact />
            <div className="flex shrink-0 items-center gap-2">
              <LanguageSwitcher compact />
              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={logoutBusy}
                className="min-h-10 rounded-lg border border-border px-3 text-sm text-secondary disabled:opacity-60"
              >
                {logoutBusy ? t('common.loggingOut') : t('common.logout')}
              </button>
            </div>
          </div>
          {logoutError ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger md:px-6">
              <p className="min-w-0 flex-1">{logoutError}</p>
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={logoutBusy}
                className="shrink-0 rounded-lg border border-danger/30 bg-surface px-3 py-1.5 text-sm font-medium text-danger disabled:opacity-60"
              >
                {t('common.logoutRetry')}
              </button>
            </div>
          ) : null}
        </header>
        <main className="mx-auto flex w-full max-w-lg flex-col gap-4 p-6">
          <h1 className="text-xl font-semibold">{t('admin.firstRunErrLoadTitle')}</h1>
          <p className="text-sm text-secondary">{t('admin.firstRunErrLoad')}</p>
          <p className="rounded-lg border border-border bg-surface p-3 text-xs text-secondary">
            {firstRunLoadError === 'FIRST_RUN_STATE_INVALID'
              ? t('admin.firstRunErrLoadInvalid')
              : t('admin.firstRunErrLoadUnavailable')}
          </p>
          <button
            type="button"
            className="min-h-11 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
            onClick={() => {
              setFirstRunChecked(false);
              setFirstRunLoadError(null);
              setFirstRunRetryNonce((n) => n + 1);
            }}
          >
            {t('admin.firstRunRetry')}
          </button>
        </main>
      </div>
    );
  }

  // R1-RC8: mandatory first-run wizard — no sidebar / other sections until complete.
  if (isFirstRunGateRequired(firstRunState)) {
    return (
      <div className="min-h-dvh bg-background text-foreground">
        <header className="border-b border-border bg-surface">
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 md:px-6 md:py-4">
            <BrandMark compact />
            <div className="flex shrink-0 items-center gap-2">
              <LanguageSwitcher compact />
              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={logoutBusy}
                className="min-h-10 rounded-lg border border-border px-3 text-sm text-secondary disabled:opacity-60"
              >
                {logoutBusy ? t('common.loggingOut') : t('common.logout')}
              </button>
            </div>
          </div>
          {logoutError ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger md:px-6">
              <p className="min-w-0 flex-1">{logoutError}</p>
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={logoutBusy}
                className="shrink-0 rounded-lg border border-danger/30 bg-surface px-3 py-1.5 text-sm font-medium text-danger disabled:opacity-60"
              >
                {t('common.logoutRetry')}
              </button>
            </div>
          ) : null}
        </header>
        <main className="mx-auto w-full max-w-7xl p-3 md:px-6 md:py-5">
          <AdminFirstRunWizard
            supabase={supabase}
            t={t}
            onDone={() => {
              // Full reload so admin data (Book, meters, lifecycle) is fetched fresh.
              window.location.assign('/admin');
            }}
          />
        </main>
      </div>
    );
  }

  if (loading) {
    return <AdminLoadingScreen label={t('admin.loading')} />;
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      {dialog}
      {sidebarOpen && (
        <button
          type="button"
          className="fixed inset-0 bg-[rgba(20,25,30,0.25)] md:hidden"
          style={{ zIndex: 20 }}
          aria-label={t('common.closeMenu')}
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside
        data-workplace-sidebar="true"
        data-sidebar-open={sidebarOpen ? 'true' : 'false'}
        style={{ zIndex: 25 }}
        className={`fixed inset-y-0 left-0 flex h-dvh w-[min(18rem,88vw)] flex-col overflow-hidden border-r border-border bg-surface transition-[transform,width] duration-300 md:pointer-events-auto md:static md:h-full md:flex-shrink-0 ${
        sidebarOpen
          ? 'translate-x-0 md:w-64 md:min-w-64 md:max-w-64'
          : 'pointer-events-none -translate-x-full md:pointer-events-auto md:w-16 md:min-w-16 md:max-w-16 md:translate-x-0'
      }`}>
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-border p-3">
          {sidebarOpen ? (
            <div className="min-w-0 flex-1">
              <BrandMark compact />
              {workplaceCabinetTitle ? (
                <p className="mt-0.5 truncate text-[11px] font-medium text-secondary">
                  {workplaceCabinetTitle}
                </p>
              ) : null}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg bg-hover p-2 text-secondary md:hidden"
            aria-label={t('common.closeMenu')}
          >
            ✕
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="hidden rounded-lg bg-hover p-1.5 text-secondary md:block"
            title={sidebarOpen ? t('common.collapse') : t('common.expand')}
          >
            {sidebarOpen ? '◀' : '▶'}
          </button>
        </div>
        <nav className="min-h-0 flex-1 space-y-1 overflow-x-hidden overflow-y-auto p-2">
          {useFlatPersonalNav ? (
            MENU_GROUPS.map((group) => (
              <div key={group.id} className="space-y-0.5">
                {group.items.map((key) => renderNavButton(key, false, group.id))}
              </div>
            ))
          ) : sidebarOpen ? (
            <>
              {renderNavButton('обзор', false, 'overview')}
              {MENU_GROUPS.filter((group) => group.id !== 'overview' && group.items.length > 0).map((group) => {
                const expanded = openNavGroup === group.id;
                const groupBadge = navGroupBadge(group.items, group.id);
                const groupChatTone = adminNavGroupBadgeIsChatTone(group.items, menuBadgeCounts());
                return (
                  <div key={group.id} className="space-y-0.5">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => toggleNavGroup(group.id)}
                      className={`flex min-h-9 w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        expanded
                          ? 'bg-hover font-medium text-foreground'
                          : 'text-secondary hover:bg-hover hover:text-foreground'
                      }`}
                    >
                      <NavGroupIcon id={group.id} />
                      <span className="min-w-0 flex-1 whitespace-normal break-words text-left leading-snug">
                        {group.label}
                      </span>
                      {groupBadge > 0 ? (
                        <span
                          className={`shrink-0 min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[10px] font-semibold tabular-nums ${
                            groupChatTone ? 'bg-danger text-white' : 'bg-warning text-gray-900'
                          }`}
                          aria-label={String(groupBadge)}
                        >
                          {groupBadge}
                        </span>
                      ) : null}
                      <NavChevron open={expanded} />
                    </button>
                    {expanded ? (
                      <div className="space-y-0.5">
                        {group.items.map((key) => renderNavButton(key, true, group.id))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </>
          ) : (
            MENU_GROUPS.map((group) => (
              <div key={group.id} className="space-y-0.5">
                {group.items.map((key) => renderNavButton(key, false, group.id))}
              </div>
            ))
          )}
        </nav>
        <div className="shrink-0 space-y-2 border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-[640px]:space-y-1.5 max-[640px]:p-2">
          {sidebarOpen ? (
            <div className="space-y-2 max-[640px]:space-y-1.5">
              <LanguageSwitcher compact />
              <div className="truncate text-xs text-muted">{sessionEmail}</div>
              {hasGuardWorkplace ? (
                <Link href="/guard"
                  className="block text-center text-xs rounded-lg border border-accent/25 bg-accent-bg px-2 py-1.5 text-accent">
                  {t('admin.navCabinetGuard')}
                </Link>
              ) : null}
              {hasCabinet && (
                <Link href="/account"
                  className="block text-center text-xs rounded-lg border border-accent/25 bg-accent-bg px-2 py-1.5 text-accent">
                  {t('admin.navOwnerCabinet')}
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={logoutBusy}
                className="min-h-11 w-full rounded-xl border border-border bg-hover px-2 text-sm disabled:opacity-60"
              >
                {logoutBusy ? t('common.loggingOut') : t('common.logout')}
              </button>
              <Link
                href={`/admin?section=${encodeURIComponent(DEFAULT_ADMIN_SECTION)}`}
                className="block text-center text-xs rounded-lg border border-border bg-hover px-2 py-1.5 hover:bg-hover"
              >
                {t('common.home')}
              </Link>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              {hasGuardWorkplace ? (
                <Link href="/guard" className="p-1.5 rounded-lg bg-accent-bg text-xs" title={t('admin.navCabinetGuard')}>🛡️</Link>
              ) : null}
              {hasCabinet && (
                <Link href="/account" className="p-1.5 rounded-lg bg-accent-bg text-xs" title={t('admin.navOwnerCabinet')}>🏠</Link>
              )}
              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={logoutBusy}
                className="p-1.5 rounded-lg bg-hover text-xs disabled:opacity-60"
                title={t('common.logout')}
              >
                🚪
              </button>
              <Link
                href={`/admin?section=${encodeURIComponent(DEFAULT_ADMIN_SECTION)}`}
                className="p-1.5 rounded-lg bg-hover hover:bg-hover text-xs"
                title={t('common.home')}
              >
                ←
              </Link>
            </div>
          )}
        </div>
      </aside>

      <main
        data-workplace-work-area="true"
        className={`min-h-0 min-w-0 flex-1 ${
        activeMenu === 'чат'
          ? 'flex h-full flex-col overflow-hidden pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0'
          : 'overflow-y-auto pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0'
      }`}>
        <div className="sticky top-0 z-10 shrink-0 border-b border-border bg-surface">
          <div
            className={`flex items-center gap-3 px-3 py-2 md:px-6 md:py-3 max-[640px]:py-1.5 ${
              workplaceCabinetTitle ? 'justify-end' : 'justify-between'
            }`}
          >
            {/* Staff cabinets: section name lives in the sidebar / bottom nav only. */}
            {workplaceCabinetTitle ? (
              <h1 className="sr-only">{menuByKey.get(activeMenu)?.label}</h1>
            ) : (
              <div className="min-w-0">
                <p className="truncate text-xs font-bold tracking-[0.02em] text-foreground">
                  {complexBranding.complexName.trim() || (complexBranding.loading ? '…' : '—')}
                </p>
                <h1 className="truncate text-base font-semibold md:text-lg">
                  {menuByKey.get(activeMenu)?.label}
                </h1>
              </div>
            )}
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={logoutBusy}
                className="min-h-10 rounded-lg border border-border px-3 text-sm text-secondary disabled:opacity-60 md:hidden"
              >
                {logoutBusy ? t('common.loggingOut') : t('common.logout')}
              </button>
              <div className="hidden shrink-0 items-center gap-3 md:flex">
                <LanguageSwitcher compact />
                <Link
                  href={`/admin?section=${encodeURIComponent(DEFAULT_ADMIN_SECTION)}`}
                  className="text-sm text-secondary hover:text-foreground"
                >
                  {t('common.backHome')}
                </Link>
              </div>
            </div>
          </div>
          {logoutError ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger md:px-6">
              <p className="min-w-0 flex-1">{logoutError}</p>
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={logoutBusy}
                className="shrink-0 rounded-lg border border-danger/30 bg-surface px-3 py-1.5 text-sm font-medium text-danger disabled:opacity-60"
              >
                {t('common.logoutRetry')}
              </button>
            </div>
          ) : null}
        </div>
        <div
          className={
            activeMenu === 'чат'
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden p-0 md:p-4'
              : 'mx-auto w-full max-w-7xl p-3 md:px-6 md:py-5'
          }
        >
          {error && (
            <div className="mb-4 shrink-0">
              <AdminInlineAlert tone="danger" onDismiss={() => setError(null)}>
                {error}
              </AdminInlineAlert>
            </div>
          )}
          {activeMenu === 'чат' ? (
            <div className="flex min-h-0 flex-1 flex-col">{renderContent()}</div>
          ) : (
            renderContent()
          )}
          {renderApartmentDetailModal()}
          {aptFinanceHistoryShell ? (
            <AdminApartmentFinanceHistoryShell
              open
              supabase={supabase}
              property={aptFinanceHistoryShell.property}
              sectionKey={aptFinanceHistoryShell.key}
              onClose={() => setAptFinanceHistoryShell(null)}
            />
          ) : null}
        </div>
      </main>
      <MobileBottomNav
        items={
          (isEngineerRole || isCleanerRole || isGardenerRole) && !isAccountantPrimary
            ? [
                { key: 'обзор', label: t('admin.overview'), icon: navSectionIcon('обзор') },
                ...(showMyTasks
                  ? [
                      {
                        key: 'мои_задачи' as const,
                        label: t('admin.myTasks'),
                        icon: navSectionIcon('мои_задачи'),
                        badge: myActiveTasksCount || undefined,
                      },
                    ]
                  : []),
                ...(showMyTasks && !canManageCriticalAccess
                  ? [
                      {
                        key: 'доступные_заявки' as const,
                        label: t('admin.availableRequests'),
                        icon: navSectionIcon('доступные_заявки'),
                        badge: overviewClaimableCount || undefined,
                      },
                    ]
                  : []),
                ...(isCleanerRole && visibleSectionSet.has('уборка')
                  ? [
                      {
                        key: 'уборка' as const,
                        label: t('admin.navCleaning'),
                        icon: navSectionIcon('уборка'),
                        badge: pendingCleaningOrdersCount || undefined,
                      },
                    ]
                  : []),
                ...(isEngineerRole && visibleSectionSet.has('показания')
                  ? [
                      {
                        key: 'показания' as const,
                        label: t('admin.readingsNav'),
                        icon: navSectionIcon('показания'),
                      },
                    ]
                  : []),
                ...(isEngineerRole && visibleSectionSet.has('интернет')
                  ? [
                      {
                        key: 'интернет' as const,
                        label: t('admin.internet'),
                        icon: navSectionIcon('интернет'),
                        badge: Math.max(0, Number(internetOpenTasks) || 0) || undefined,
                      },
                    ]
                  : []),
                ...((isEngineerRole || isCleanerRole || isGardenerRole) &&
                visibleSectionSet.has('мои_расходы')
                  ? [
                      {
                        key: 'мои_расходы' as const,
                        label: t('admin.myExpenses'),
                        icon: navSectionIcon('мои_расходы'),
                        badge: returnedUkExpenses.length || undefined,
                      },
                    ]
                  : []),
              ]
            : [
                { key: 'обзор', label: t('admin.overview'), icon: navSectionIcon('обзор') },
                ...(isAccountantPrimary || isAccountantRole
                  ? financeGroup && financeGroup.items.length > 0
                    ? [
                        {
                          key: '__finance' as const,
                          label: t('admin.menuFinance'),
                          icon: navGroupIcon('finance'),
                          badge: pendingUkExpenses.length || undefined,
                        },
                      ]
                    : []
                  : [
                      ...(showChat
                        ? [
                            {
                              key: 'чат' as const,
                              label: t('account.tabChat'),
                              icon: navSectionIcon('чат'),
                              badge: totalUnreadChats || undefined,
                            },
                          ]
                        : []),
                      ...(showRequests
                        ? [
                            {
                              key: 'заявки' as const,
                              label: t('admin.requests'),
                              icon: navSectionIcon('заявки'),
                              badge: newRequestsCount || undefined,
                            },
                          ]
                        : []),
                      ...(financeGroup && financeGroup.items.length > 0
                        ? [
                            {
                              key: '__finance' as const,
                              label: t('admin.menuFinance'),
                              icon: navGroupIcon('finance'),
                              badge: pendingUkExpenses.length || undefined,
                            },
                          ]
                        : []),
                    ]),
                ...(isAccountantPrimary || isAccountantRole
                  ? visibleSectionSet.has('расходы')
                    ? [
                        {
                          key: 'расходы' as const,
                          label: t('admin.expenses'),
                          icon: navSectionIcon('расходы'),
                          badge: pendingUkExpenses.length || undefined,
                        },
                      ]
                    : visibleSectionSet.has('квартиры')
                      ? [
                          {
                            key: 'квартиры' as const,
                            label: t('admin.apartments'),
                            icon: navSectionIcon('квартиры'),
                          },
                        ]
                      : []
                  : []),
              ]
        }
        activeKey={
          (isEngineerRole || isCleanerRole || isGardenerRole) && !isAccountantPrimary
            ? activeMenu === 'обзор' ||
              activeMenu === 'мои_задачи' ||
              activeMenu === 'доступные_заявки' ||
              activeMenu === 'показания' ||
              activeMenu === 'интернет' ||
              activeMenu === 'мои_расходы'
              ? activeMenu
              : '__more'
            : financeGroup?.items.includes(activeMenu) && activeMenu !== 'расходы'
              ? '__finance'
              : activeMenu === 'заявки' ||
                  activeMenu === 'чат' ||
                  activeMenu === 'обзор' ||
                  activeMenu === 'расходы' ||
                  activeMenu === 'квартиры'
                ? activeMenu
                : '__more'
        }
        moreActive={
          (isEngineerRole || isCleanerRole || isGardenerRole) && !isAccountantPrimary
            ? ![
                'обзор',
                'мои_задачи',
                'доступные_заявки',
                'показания',
                'интернет',
                'мои_расходы',
              ].includes(activeMenu)
            : !['обзор', 'чат', 'заявки', 'расходы', 'квартиры', ...(financeGroup?.items ?? [])].includes(
                activeMenu,
              )
        }
        onSelect={(key) => {
          if (key === '__finance') {
            const first = financeGroup?.items[0];
            if (first && financeGroup && !financeGroup.items.includes(activeMenu)) {
              navigateAdminSection(first);
            }
            return;
          }
          if (isAdminSection(key)) navigateAdminSection(key);
        }}
        onMore={() => {
          setSidebarOpen(true);
        }}
        hidden={sidebarOpen || (activeMenu === 'чат' && Boolean(selectedChatProperty))}
      />
    </div>
  );
}

export default function AdminPage() {
  const { t } = useI18n();
  return (
    <ComplexBrandingProvider>
      <Suspense fallback={<AdminLoadingScreen label={t('admin.loading')} />}>
        <AdminPortal />
      </Suspense>
    </ComplexBrandingProvider>
  );
}

// =====================================================================
// КАРТОЧКА СТАТИСТИКИ
// =====================================================================
// =====================================================================
// МОДАЛЬНОЕ ОКНО — ДЕТАЛЬНЫЙ ПРОСМОТР ВСЕХ ДАННЫХ КВАРТИРЫ
// =====================================================================
const EMPTY_PET_FORM = { species: 'dog', name: '', chip_no: '', passport_no: '' };
const EMPTY_GUEST_FORM = {
  first_name: '',
  last_name: '',
  birth_year: '',
  is_child: false,
  is_permanent: true,
  check_in: '',
  check_out: '',
};

function isGuestFormDirty(form: typeof EMPTY_GUEST_FORM) {
  return (
    form.first_name.trim() !== '' ||
    form.last_name.trim() !== '' ||
    form.birth_year.trim() !== '' ||
    form.is_child !== false ||
    form.is_permanent !== true ||
    form.check_in !== '' ||
    form.check_out !== ''
  );
}

function isPetFormDirty(form: typeof EMPTY_PET_FORM) {
  return (
    form.species !== 'dog' ||
    form.name.trim() !== '' ||
    form.chip_no.trim() !== '' ||
    form.passport_no.trim() !== ''
  );
}

type ApartmentCardEnabledModules = {
  support_fee: boolean;
  capital_repair: boolean;
  water: boolean;
  electricity: boolean;
  internet: boolean;
};

function isApartmentCardTabEnabled(
  tab: ApartmentCardTab,
  modules: ApartmentCardEnabledModules,
): boolean {
  if (tab === 'вода') return modules.water;
  if (tab === 'электроэнергия') return modules.electricity;
  if (tab === 'интернет') return modules.internet;
  if (tab === 'счётчики') return modules.water || modules.electricity;
  return true;
}

function resolveApartmentCardTab(
  tab: ApartmentCardTab,
  modules: ApartmentCardEnabledModules,
): ApartmentCardTab {
  return isApartmentCardTabEnabled(tab, modules) ? tab : 'инфо';
}

function ApartmentDetailModal({
  property, bookOwners, bookOwnersLoadState, bookOwnersLoadError,
  requests, meterReadings, guests, pets, chatMessages, chatSeenAt,
  supportOutstanding, supportOver, initialTab = 'инфо',
  onClose, onOpenBook, onOpenChat: _onOpenChat, onChanged, onDelete, onOpenTransfer, onTabChange,
  onDirtyChange,
  onOpenRequest,
  canSendChat = false,
  onMarkChatSeen,
  onSendChatReply,
  canRegisterInternetPayment = false,
  onRegisterInternetPayment,
  canRegisterWaterPayment = false,
  onRegisterWaterPayment,
  canRegisterElectricityPayment = false,
  onRegisterElectricityPayment,
  onOpenFinanceHistory,
  enabledModules = {
    support_fee: true,
    capital_repair: true,
    water: true,
    electricity: true,
    internet: true,
  },
}: {
  property: Property;
  bookOwners: ApartmentBookOwnerRow[];
  bookOwnersLoadState: 'idle' | 'loading' | 'ready' | 'error';
  bookOwnersLoadError: string | null;
  requests: Request[];
  meterReadings: MeterReading[];
  guests: ApartmentGuest[];
  pets: ApartmentPet[];
  chatMessages: ChatMessage[];
  chatSeenAt?: string;
  /** D1 canonical SF outstanding (remaining_due sum). */
  supportOutstanding: number;
  supportOver: number;
  initialTab?: ApartmentCardTab;
  onClose: () => void;
  onOpenBook: () => void;
  onOpenChat: () => void;
  onChanged: () => Promise<void> | void;
  onDelete?: () => void;
  onOpenTransfer: () => void;
  onTabChange?: (tab: ApartmentCardTab) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onOpenRequest?: (requestId: number) => void;
  canSendChat?: boolean;
  onMarkChatSeen?: () => void;
  onSendChatReply?: (message: string, file: File | null) => Promise<ChatMessage>;
  canRegisterInternetPayment?: boolean;
  onRegisterInternetPayment?: () => void;
  canRegisterWaterPayment?: boolean;
  onRegisterWaterPayment?: () => void;
  canRegisterElectricityPayment?: boolean;
  onRegisterElectricityPayment?: () => void;
  /** Open module history shell filtered to this apartment. */
  onOpenFinanceHistory?: (key: ApartmentFinanceSectionKey) => void;
  /** Building modules that may appear on this card (off = hidden, no RPC). */
  enabledModules?: ApartmentCardEnabledModules;
}) {
  const { t, locale, dateLocale } = useI18n();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const [supabase] = useState(() => createBrowserClient());
  const occupancyPeriodLabel = formatOccupancyPeriod({
    from: property.occupant_from,
    until: property.occupant_until,
    formatDate: (iso) => formatOwnerDate(iso, dateLocale),
    openEndedLabel: t('account.occUntilUnknown'),
  });
  const modSupportFee = enabledModules.support_fee;
  const modCapital = enabledModules.capital_repair;
  const modWater = enabledModules.water;
  const modElectricity = enabledModules.electricity;
  const modInternet = enabledModules.internet;
  const modulesGate = useMemo(
    () => ({
      support_fee: modSupportFee,
      capital_repair: modCapital,
      water: modWater,
      electricity: modElectricity,
      internet: modInternet,
    }),
    [modSupportFee, modCapital, modWater, modElectricity, modInternet],
  );
  const [activeTab, setActiveTab] = useState<ApartmentCardTab>(() =>
    resolveApartmentCardTab(parseApartmentCardTab(initialTab), modulesGate),
  );
  const [petForm, setPetForm] = useState({ ...EMPTY_PET_FORM });
  const [petSaving, setPetSaving] = useState(false);
  const [guestForm, setGuestForm] = useState({ ...EMPTY_GUEST_FORM });
  const [guestSaving, setGuestSaving] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [aptChatInput, setAptChatInput] = useState('');
  const [aptChatSending, setAptChatSending] = useState(false);
  const aptChatScrollRef = useRef<HTMLDivElement | null>(null);
  const [financeBalances, setFinanceBalances] = useState<{
    status: 'idle' | 'loading' | 'ready';
    capital: UtilityBalance | null;
    water: UtilityBalance | null;
    electricity: UtilityBalance | null;
    internet: UtilityBalance | null;
    capitalOk: boolean;
    waterOk: boolean;
    electricityOk: boolean;
    internetOk: boolean;
  }>({
    status: 'idle',
    capital: null,
    water: null,
    electricity: null,
    internet: null,
    capitalOk: false,
    waterOk: false,
    electricityOk: false,
    internetOk: false,
  });

  const formsDirty = isGuestFormDirty(guestForm) || isPetFormDirty(petForm);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const tabScrollRef = useRef<Partial<Record<ApartmentCardTab, number>>>({});
  const petFormRef = useRef(petForm);
  const guestFormRef = useRef(guestForm);
  petFormRef.current = petForm;
  guestFormRef.current = guestForm;

  function publishDirty(
    nextGuest = guestFormRef.current,
    nextPet = petFormRef.current,
  ) {
    onDirtyChange?.(isGuestFormDirty(nextGuest) || isPetFormDirty(nextPet));
  }

  function setGuestFormAndDirty(next: typeof EMPTY_GUEST_FORM) {
    guestFormRef.current = next;
    setGuestForm(next);
    publishDirty(next, petFormRef.current);
  }

  function setPetFormAndDirty(next: typeof EMPTY_PET_FORM) {
    petFormRef.current = next;
    setPetForm(next);
    publishDirty(guestFormRef.current, next);
  }

  useEffect(() => {
    onDirtyChange?.(formsDirty);
  }, [formsDirty, onDirtyChange]);

  useEffect(() => {
    if (!formsDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [formsDirty]);

  // Reset forms ONLY when the apartment entity changes — never on cardTab URL sync.
  useEffect(() => {
    setActiveTab(resolveApartmentCardTab(parseApartmentCardTab(initialTab), modulesGate));
    setLocalError(null);
    setPetFormAndDirty({ ...EMPTY_PET_FORM });
    setGuestFormAndDirty({ ...EMPTY_GUEST_FORM });
    setFinanceBalances({
      status: 'idle',
      capital: null,
      water: null,
      electricity: null,
      internet: null,
      capitalOk: false,
      waterOk: false,
      electricityOk: false,
      internetOk: false,
    });
    tabScrollRef.current = {};
    onDirtyChange?.(false);
  }, [property.id]); // eslint-disable-line react-hooks/exhaustive-deps -- intentional: tab URL must not wipe forms

  // External cardTab changes (deep link / Back-Forward) update the tab without remounting the shell.
  useEffect(() => {
    const parsed = resolveApartmentCardTab(parseApartmentCardTab(initialTab), modulesGate);
    setActiveTab((prev) => (prev === parsed ? prev : parsed));
  }, [initialTab, modulesGate]);

  // Module toggled off while the matching tab is open → leave that tab.
  useEffect(() => {
    setActiveTab((prev) => resolveApartmentCardTab(prev, modulesGate));
  }, [modulesGate]);

  async function confirmDiscardForms(): Promise<boolean> {
    const dirtyNow =
      formsDirty ||
      isGuestFormDirty(guestFormRef.current) ||
      isPetFormDirty(petFormRef.current);
    if (!dirtyNow) return true;
    return confirm({
      title: t('common.discardChangesTitle'),
      description: t('common.discardChangesBody'),
      confirmLabel: t('common.leaveWithoutSaving'),
      cancelLabel: t('common.continueEditing'),
      tone: 'danger',
    });
  }

  async function requestCloseCard() {
    const ok = await confirmDiscardForms();
    if (!ok) return;
    onDirtyChange?.(false);
    onClose();
  }

  async function selectTab(tab: ApartmentCardTab) {
    const next = resolveApartmentCardTab(tab, modulesGate);
    if (next === activeTab) return;
    const ok = await confirmDiscardForms();
    if (!ok) return;
    if (contentScrollRef.current) {
      tabScrollRef.current[activeTab] = contentScrollRef.current.scrollTop;
    }
    setGuestFormAndDirty({ ...EMPTY_GUEST_FORM });
    setPetFormAndDirty({ ...EMPTY_PET_FORM });
    setActiveTab(next);
    onTabChange?.(next);
    requestAnimationFrame(() => {
      if (contentScrollRef.current) {
        contentScrollRef.current.scrollTop = tabScrollRef.current[next] ?? 0;
      }
    });
  }

  const unreadChats = chatMessages.filter((m) => isNewOwnerMessage(m, chatMessages, chatSeenAt)).length;
  const requestStatusTone = (status: string | null): 'warning' | 'info' | 'success' | 'danger' => {
    if (status === 'в работе') return 'info';
    if (status === 'выполнена') return 'success';
    if (status === 'отклонена') return 'danger';
    return 'warning';
  };

  // Mark owner→UK messages read only when the Chat tab is actually visible
  // (not when the card loads on another tab or chat data is prefetched).
  useEffect(() => {
    if (activeTab !== 'чат') return;
    onMarkChatSeen?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mark on tab enter / new inbound
  }, [activeTab, property.id, chatMessages.length]);

  useEffect(() => {
    if (activeTab !== 'чат') return;
    const el = aptChatScrollRef.current ?? contentScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [activeTab, chatMessages]);

  async function handleAptChatSend(e: React.FormEvent) {
    e.preventDefault();
    if (!canSendChat || !onSendChatReply) {
      setLocalError(t('admin.errNoAccess'));
      return;
    }
    const msg = aptChatInput.trim();
    if (!msg || aptChatSending) return;
    setAptChatSending(true);
    setLocalError(null);
    try {
      await onSendChatReply(msg, null);
      setAptChatInput('');
    } catch (err: any) {
      setLocalError(
        messageForUploadError(err, t('err.uploadType'), t('err.uploadSize')) ??
          toUserFacingMessage(err, t, { context: 'file', fallback: t('err.sendShort') }),
      );
    } finally {
      setAptChatSending(false);
    }
  }

  const identityTitle = formatPropertyIdentity(property, t);
  const areaLabel = formatAreaSqm(property.area_sqm, locale);
  const areaWithUnit = areaLabel != null ? `${areaLabel} ${t('common.sqm')}` : '—';
  const bookOwnersOfficial = apartmentBookOwnersAreOfficial(
    property as Property & {
      book_card_approved_at?: string | null;
      book_card_legacy_access?: boolean | null;
    },
  );
  const ownersTitle =
    bookOwnersLoadState === 'ready' && bookOwners.length > 0
      ? t('admin.aptOwnersTitleCount', { n: bookOwners.length })
      : t('admin.aptOwnersTitle');

  function renderBookOwnersPanel() {
    return (
      <div className={`${adminCardClass} min-w-0 space-y-0 p-3`}>
        <h4 className="mb-2 text-xs font-semibold text-secondary">{ownersTitle}</h4>
        {bookOwnersLoadState === 'error' ? (
          <p className="text-sm text-danger">
            {bookOwnersLoadError || t('admin.aptOwnersLoadError')}
          </p>
        ) : bookOwnersLoadState === 'loading' || bookOwnersLoadState === 'idle' ? (
          <p className="text-sm text-muted">…</p>
        ) : bookOwners.length === 0 ? (
          <p className="text-sm text-secondary">{t('admin.aptOwnersEmpty')}</p>
        ) : (
          <div className="min-w-0 space-y-3">
            {!bookOwnersOfficial ? (
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    const ok = await confirmDiscardForms();
                    if (!ok) return;
                    onDirtyChange?.(false);
                    onOpenBook();
                  })();
                }}
                className="block w-full text-left text-xs font-medium text-warning underline decoration-warning/50 underline-offset-2 hover:text-warning/90"
              >
                {t('admin.aptOwnersDraftHint')} →
              </button>
            ) : null}
            {bookOwners.map((owner, idx) => {
              const name = apartmentBookOwnerDisplayName(owner, t('admin.aptOwnerUnnamed'));
              const share = apartmentBookOwnerShareLabel(owner, locale);
              const mail = String(owner.email ?? '').trim() || '—';
              return (
                <div
                  key={owner.id}
                  className={`min-w-0 ${idx > 0 ? 'border-t border-border pt-3' : ''}`}
                >
                  <p className="break-words text-sm font-semibold text-foreground [overflow-wrap:anywhere]">
                    {name}
                  </p>
                  <InfoRow
                    label={t('admin.aptOwnerShare')}
                    value={share != null ? `${share} %` : '—'}
                  />
                  <InfoRow label={t('login.emailLabel')} value={mail} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // Finance tab: load balances only for enabled building modules.
  useEffect(() => {
    if (activeTab !== 'финансы') return;
    let cancelled = false;
    setFinanceBalances((prev) => ({ ...prev, status: 'loading' }));
    void (async () => {
      const pid = property.id;
      const [capRes, waterRes, elRes, netRes] = await Promise.all([
        modulesGate.capital_repair
          ? supabase.rpc('get_capital_repair_balance', { p_property_id: pid })
          : Promise.resolve({ data: null, error: null }),
        modulesGate.water
          ? supabase.rpc('get_water_balance', { p_property_id: pid })
          : Promise.resolve({ data: null, error: null }),
        modulesGate.electricity
          ? supabase.rpc('get_electricity_balance', { p_property_id: pid })
          : Promise.resolve({ data: null, error: null }),
        modulesGate.internet
          ? supabase.rpc('get_internet_balance', { p_property_id: pid })
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (cancelled) return;
      setFinanceBalances({
        status: 'ready',
        capital:
          modulesGate.capital_repair && !capRes.error
            ? parseUtilityBalanceRpcRow(capRes.data)
            : null,
        water:
          modulesGate.water && !waterRes.error
            ? parseUtilityBalanceRpcRow(waterRes.data)
            : null,
        electricity:
          modulesGate.electricity && !elRes.error
            ? parseUtilityBalanceRpcRow(elRes.data)
            : null,
        internet:
          modulesGate.internet && !netRes.error
            ? parseUtilityBalanceRpcRow(netRes.data)
            : null,
        capitalOk: modulesGate.capital_repair && !capRes.error,
        waterOk: modulesGate.water && !waterRes.error,
        electricityOk: modulesGate.electricity && !elRes.error,
        internetOk: modulesGate.internet && !netRes.error,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTab, property.id, supabase, modulesGate]);

  function formatFinanceMoneyCell(cell: ApartmentFinanceMoneyCell) {
    if (cell.status === 'missing') return '—';
    return formatEur(cell.amount, locale);
  }

  function financeMoneyClass(cell: ApartmentFinanceMoneyCell, kind: 'debt' | 'overpay') {
    if (cell.status === 'missing') return 'text-muted';
    if (kind === 'debt' && cell.amount > 0) return 'font-semibold text-danger';
    if (kind === 'overpay' && cell.amount > 0) return 'font-medium text-foreground';
    return 'text-secondary';
  }

  function meterTypeLabel(kind: string) {
    if (kind === 'electricity_day') return t('form.elDayShort');
    if (kind === 'electricity_night') return t('form.elNightShort');
    return t('account.water');
  }

  async function handleAddPet(e: React.FormEvent) {
    e.preventDefault();
    setPetSaving(true);
    setLocalError(null);
    try {
      const { error } = await supabase.from('apartment_pets').insert({
        property_id: property.id,
        species: petForm.species,
        name: petForm.name.trim() || null,
        chip_no: petForm.chip_no.trim() || null,
        passport_no: petForm.passport_no.trim() || null,
      });
      if (error) throw error;
      setPetFormAndDirty({ species: 'dog', name: '', chip_no: '', passport_no: '' });
      await onChanged();
    } catch (err: any) {
      setLocalError(toUserFacingMessage(err, t, { fallback: t('err.save') }));
    } finally {
      setPetSaving(false);
    }
  }

  async function handleRemovePet(id: number) {
    const ok = await confirm({
      title: t('confirm.removePet'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setLocalError(null);
    const { error } = await supabase.from('apartment_pets').delete().eq('id', id);
    if (error) {
      setLocalError(toUserFacingMessage(error, t, { fallback: t('admin.errGeneric') }));
      return;
    }
    await onChanged();
  }

  async function handleAddGuest(e: React.FormEvent) {
    e.preventDefault();
    const fn = guestForm.first_name.trim();
    const ln = guestForm.last_name.trim();
    if (!fn || !ln) return;
    setGuestSaving(true);
    setLocalError(null);
    try {
      const payload = {
        property_id: property.id,
        first_name: fn,
        last_name: ln,
        birth_year: guestForm.birth_year ? Number(guestForm.birth_year) : null,
        is_child: guestForm.is_child,
        is_permanent: guestForm.is_permanent,
        check_in: guestForm.check_in || null,
        check_out: guestForm.check_out || null,
      };
      let { error } = await supabase.from('apartment_guests').insert(payload);
      if (error && (error.message.includes('is_permanent') || error.message.includes('schema cache'))) {
        const { is_permanent: _ignored, ...legacy } = payload;
        const retry = await supabase.from('apartment_guests').insert(legacy);
        error = retry.error;
      }
      if (error) throw error;
      // Full reset so dirty-guard clears after successful save (dates intentionally not kept).
      setGuestFormAndDirty({ ...EMPTY_GUEST_FORM });
      await onChanged();
    } catch (err: any) {
      setLocalError(toUserFacingMessage(err, t, { fallback: t('err.addGuest') }));
    } finally {
      setGuestSaving(false);
    }
  }

  async function handleRemoveGuest(id: number) {
    const ok = await confirm({
      title: t('confirm.removeGuest'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    setLocalError(null);
    const { error } = await supabase.from('apartment_guests').delete().eq('id', id);
    if (error) {
      setLocalError(toUserFacingMessage(error, t, { fallback: t('admin.errGeneric') }));
      return;
    }
    await onChanged();
  }

  const waterMeterReadings = meterReadings.filter((m) => !isElectricityMeterReadingType(m.meter_type));
  const electricityMeterReadings = meterReadings.filter((m) => isElectricityMeterReadingType(m.meter_type));

  function renderMeterReadingsTable(readings: MeterReading[]) {
    if (readings.length === 0) {
      return <AdminEmptyState title={t('admin.noMeterRows')} />;
    }
    return (
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-secondary border-b border-border">
            <th className="py-2 px-3">Тип</th>
            <th className="py-2 px-3">Показание</th>
            <th className="py-2 px-3">Дата</th>
            <th className="py-2 px-3">Кто внёс</th>
          </tr>
        </thead>
        <tbody>
          {readings.map((m) => (
            <tr key={m.id} className="border-b border-border">
              <td className="py-2 px-3 text-foreground">{meterTypeLabel(m.meter_type)}</td>
              <td className="py-2 px-3 text-foreground">
                {isElectricityMeterReadingType(m.meter_type)
                  ? `${formatKwh(Number(m.value), locale)} ${t('account.kwh')}`
                  : `${formatM3(Number(m.value), locale)} ${t('account.m3')}`}
              </td>
              <td className="py-2 px-3 text-secondary">{formatOwnerDate(m.reading_date)}</td>
              <td className="py-2 px-3 text-secondary">{m.submitted_by ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <>
      {dialog}
      <WorkplaceCardShell
        open
        entityKey={property.id}
        bodyRef={contentScrollRef}
        title={identityTitle}
        closeLabel={t('common.close')}
        onClose={() => { void requestCloseCard(); }}
        onRequestClose={() => { void requestCloseCard(); }}
        titleMeta={
          <>
            <span>
              {areaWithUnit} · {property.floor ?? '—'} {t('common.floor')}
            </span>
            <StatusBadge
              label={labelOccupancy(property.occupancy_status, t)}
              tone={property.occupancy_status === 'standby' ? 'warning' : 'info'}
            />
            {property.archived_at ? (
              <StatusBadge label={t('admin.aptArchivedBadge')} tone="warning" />
            ) : null}
          </>
        }
        headerActions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const ok = await confirmDiscardForms();
                  if (!ok) return;
                  onDirtyChange?.(false);
                  onOpenBook();
                })();
              }}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-accent hover:bg-hover"
              aria-label={t('admin.aptEditInBook')}
              title={t('admin.aptEditInBook')}
            >
              <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            </button>
            {onDelete ? (
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-danger/30 bg-surface text-danger hover:bg-danger-bg"
                aria-label={t('admin.aptDelete')}
                title={t('admin.aptDelete')}
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden />
              </button>
            ) : null}
          </div>
        }
        subheader={
          <SectionPanelTabs
            aria-label={identityTitle}
            value={activeTab}
            onChange={(id) => {
              void selectTab(parseApartmentCardTab(id));
            }}
            items={[
              { id: 'инфо', label: t('admin.tabObject') },
              {
                id: 'жильцы',
                label: t('admin.tabStay'),
                count: guests.length + pets.length || undefined,
              },
              { id: 'финансы', label: t('admin.tabFinance') },
              // Legacy cardTab=счётчики: keep combined panel only while relevant modules are on.
              ...(activeTab === 'счётчики' && (modulesGate.water || modulesGate.electricity)
                ? [
                    {
                      id: 'счётчики' as const,
                      label: t('admin.meters'),
                      count:
                        (modulesGate.water ? waterMeterReadings.length : 0) +
                          (modulesGate.electricity ? electricityMeterReadings.length : 0) ||
                        undefined,
                    },
                  ]
                : []),
              ...(modulesGate.water
                ? [{ id: 'вода' as const, label: t('admin.tabWater') }]
                : []),
              ...(modulesGate.electricity
                ? [{ id: 'электроэнергия' as const, label: t('admin.tabElectricity') }]
                : []),
              ...(modulesGate.internet
                ? [{ id: 'интернет' as const, label: t('admin.tabInternet') }]
                : []),
              {
                id: 'заявки',
                label: t('admin.tabRequests'),
                // Badge = open only; completed/rejected stay in the list but must not light the tab.
                count:
                  requests.filter((r) => r.status !== 'выполнена' && r.status !== 'отклонена')
                    .length || undefined,
              },
              {
                id: 'чат',
                label: t('admin.tabChat'),
                count: unreadChats || undefined,
              },
            ]}
          />
        }
        footer={
          activeTab === 'чат' ? (
            <form onSubmit={handleAptChatSend} className="flex w-full items-center gap-2">
              <input
                className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-4 py-2.5 text-base text-foreground placeholder:text-placeholder focus:outline-none focus:border-accent md:text-sm"
                value={aptChatInput}
                onChange={(e) => setAptChatInput(e.target.value)}
                placeholder={t('admin.aptChatReplyPlaceholder')}
                disabled={aptChatSending || !canSendChat}
                aria-label={t('admin.aptChatReplyPlaceholder')}
              />
              <button
                type="submit"
                disabled={aptChatSending || !canSendChat || !aptChatInput.trim()}
                className="shrink-0 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {aptChatSending ? '…' : t('common.send')}
              </button>
            </form>
          ) : null
        }
      >
        {localError ? (
          <div className="mb-3 rounded-lg border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger">
            {localError}
          </div>
        ) : null}
        <span
          data-testid="apartment-card-dirty"
          data-dirty={formsDirty ? '1' : '0'}
          className="sr-only"
          aria-hidden
        />

        {/* Tab panels — shell body scrolls; do not remount shell when activeTab changes */}
        <div>
          {/* ИНФО — object data is view-only; edit via header pencil → Property Book */}
          {activeTab === 'инфо' && (
            <div className="space-y-3">
              <div className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
                <div className={`${adminCardClass} space-y-0 p-3`}>
                  <h4 className="mb-2 text-xs font-semibold text-secondary">{t('admin.aptObjectParams')}</h4>
                  <InfoRow label={t('admin.phAptNo')} value={String(property.apartment_number ?? '—')} />
                  <InfoRow
                    label={t('admin.bookSection')}
                    value={property.section_code?.trim() || '—'}
                  />
                  <InfoRow label={t('admin.bookBlock')} value={property.block_code?.trim() || '—'} />
                  <InfoRow label={t('admin.phFloor')} value={String(property.floor ?? '—')} />
                  <InfoRow label={t('admin.phArea')} value={areaWithUnit} />
                  <InfoRow
                    label={t('admin.idealParts')}
                    value={formatIdealPartsPercent(property.ideal_parts_percent, locale) ?? '—'}
                  />
                </div>
                {renderBookOwnersPanel()}
                <div className={`${adminCardClass} space-y-0 p-3 sm:col-span-2`}>
                  <h4 className="mb-2 text-xs font-semibold text-secondary">{t('admin.aptStatusMode')}</h4>
                  <InfoRow
                    label={t('admin.aptApartmentStatus')}
                    value={labelListing(listingStatus(property.status), t)}
                  />
                  <InfoRow
                    label={t('admin.aptOccupancyMode')}
                    value={labelOccupancy(property.occupancy_status, t)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* ФИНАНСЫ — read-only per-module summary (no combined total, no payment UI) */}
          {activeTab === 'финансы' && (() => {
            const sf = supportFeeMoneyCells({
              outstanding: supportOutstanding,
              overpayment: supportOver,
            });
            const modulesLoaded = financeBalances.status === 'ready';
            const rows: Array<{
              key: ApartmentFinanceSectionKey;
              label: string;
              debt: ApartmentFinanceMoneyCell;
              overpay: ApartmentFinanceMoneyCell;
            }> = [
              ...(modulesGate.support_fee
                ? [
                    {
                      key: 'support_fee' as const,
                      label: t('admin.supportFee'),
                      debt: sf.debt,
                      overpay: sf.overpay,
                    },
                  ]
                : []),
              ...(modulesGate.capital_repair
                ? [
                    {
                      key: 'capital' as const,
                      label: t('account.financeTabCapital'),
                      ...moneyCellsFromUtilityBalance(financeBalances.capital, {
                        loaded: modulesLoaded && financeBalances.capitalOk,
                        source: 'get_capital_repair_balance',
                      }),
                    },
                  ]
                : []),
              ...(modulesGate.water
                ? [
                    {
                      key: 'water' as const,
                      label: t('admin.water'),
                      ...moneyCellsFromUtilityBalance(financeBalances.water, {
                        loaded: modulesLoaded && financeBalances.waterOk,
                        source: 'get_water_balance',
                      }),
                    },
                  ]
                : []),
              ...(modulesGate.electricity
                ? [
                    {
                      key: 'electricity' as const,
                      label: t('admin.tabElectricity'),
                      ...moneyCellsFromUtilityBalance(financeBalances.electricity, {
                        loaded: modulesLoaded && financeBalances.electricityOk,
                        source: 'get_electricity_balance',
                      }),
                    },
                  ]
                : []),
              ...(modulesGate.internet
                ? [
                    {
                      key: 'internet' as const,
                      label: t('admin.tabInternet'),
                      ...moneyCellsFromUtilityBalance(financeBalances.internet, {
                        loaded: modulesLoaded && financeBalances.internetOk,
                        source: 'get_internet_balance',
                      }),
                    },
                  ]
                : []),
            ];
            return (
              <div className={`${adminCardClass} overflow-hidden p-0`}>
                <h4 className="border-b border-border px-3 py-2.5 text-xs font-semibold text-secondary">
                  {t('admin.aptFinanceSummaryTitle')}
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[20rem] text-sm">
                    <thead>
                      <tr className="bg-background/80 text-left text-xs text-secondary">
                        <th className="px-3 py-2 font-medium">{t('admin.aptFinanceSectionCol')}</th>
                        <th className="px-3 py-2 text-right font-medium">{t('admin.aptFinanceDebtCol')}</th>
                        <th className="px-3 py-2 text-right font-medium">{t('admin.aptFinanceOverpayCol')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const openHistory = onOpenFinanceHistory
                          ? () => onOpenFinanceHistory(row.key)
                          : undefined;
                        return (
                          <tr
                            key={row.key}
                            className={`border-t border-border ${
                              openHistory
                                ? 'cursor-pointer hover:bg-background/90 focus-within:bg-background/90'
                                : ''
                            }`}
                            onClick={openHistory}
                            onKeyDown={
                              openHistory
                                ? (e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      openHistory();
                                    }
                                  }
                                : undefined
                            }
                            tabIndex={openHistory ? 0 : undefined}
                            role={openHistory ? 'link' : undefined}
                            title={
                              openHistory
                                ? t('admin.aptFinanceOpenHistory', { section: row.label })
                                : undefined
                            }
                            aria-label={
                              openHistory
                                ? t('admin.aptFinanceOpenHistory', { section: row.label })
                                : undefined
                            }
                          >
                            <td className="px-3 py-2.5 text-foreground">
                              {openHistory ? (
                                <span className="font-medium text-primary underline-offset-2 hover:underline">
                                  {row.label}
                                </span>
                              ) : (
                                row.label
                              )}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right tabular-nums ${financeMoneyClass(row.debt, 'debt')}`}
                            >
                              {financeBalances.status === 'loading' && row.key !== 'support_fee'
                                ? '…'
                                : formatFinanceMoneyCell(row.debt)}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right tabular-nums ${financeMoneyClass(row.overpay, 'overpay')}`}
                            >
                              {financeBalances.status === 'loading' && row.key !== 'support_fee'
                                ? '…'
                                : formatFinanceMoneyCell(row.overpay)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="border-t border-border px-3 py-2 text-xs text-muted">
                  {onOpenFinanceHistory
                    ? `${t('admin.aptFinanceHistoryHint')}. ${t('admin.aptFinanceMissingLegend')}`
                    : t('admin.aptFinanceMissingLegend')}
                </p>
              </div>
            );
          })()}

          {activeTab === 'вода' && modulesGate.water ? (
            <AdminWaterApartmentPanel
              supabase={supabase}
              propertyId={property.id}
              canRegisterPayment={canRegisterWaterPayment}
              onRegisterPayment={() => onRegisterWaterPayment?.()}
            />
          ) : null}

          {activeTab === 'электроэнергия' && modulesGate.electricity ? (
            <AdminElectricityApartmentPanel
              supabase={supabase}
              propertyId={property.id}
              canRegisterPayment={canRegisterElectricityPayment}
              onRegisterPayment={() => onRegisterElectricityPayment?.()}
            />
          ) : null}

          {activeTab === 'интернет' && modulesGate.internet ? (
            <AdminInternetApartmentPanel
              supabase={supabase}
              propertyId={property.id}
              canRegisterPayment={canRegisterInternetPayment}
              onRegisterPayment={() => onRegisterInternetPayment?.()}
            />
          ) : null}

          {activeTab === 'счётчики' && (modulesGate.water || modulesGate.electricity) ? (
            <div className="space-y-6">
              {modulesGate.water ? (
                <section>
                  <h4 className="mb-2 text-sm font-semibold text-foreground">{t('admin.tabWater')}</h4>
                  {renderMeterReadingsTable(waterMeterReadings)}
                </section>
              ) : null}
              {modulesGate.electricity ? (
                <section>
                  <h4 className="mb-2 text-sm font-semibold text-foreground">
                    {t('admin.tabElectricity')}
                  </h4>
                  {renderMeterReadingsTable(electricityMeterReadings)}
                </section>
              ) : null}
            </div>
          ) : null}

          {/* ЗАЯВКИ — compact rows → existing request detail */}
          {activeTab === 'заявки' && (
            <div className="space-y-2">
              {requests.length === 0 ? (
                <AdminEmptyState title={t('admin.noRequestRows')} />
              ) : (
                requests.map((r) => {
                  const subject = String(r.subject ?? '').trim() || '—';
                  const desc = String(r.description ?? '').replace(/\s+/g, ' ').trim();
                  const showDesc = Boolean(desc) && desc !== subject;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => onOpenRequest?.(r.id)}
                      className="w-full rounded-xl border border-border bg-surface p-3 text-left shadow-card transition-colors hover:bg-hover"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-foreground">{subject}</div>
                          {showDesc ? (
                            <div className="mt-0.5 line-clamp-2 text-xs text-secondary">{desc}</div>
                          ) : null}
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                            <span>{labelCategory(r.category, t)}</span>
                            <span aria-hidden>·</span>
                            <span>{labelPriority(r.priority, t)}</span>
                            <span aria-hidden>·</span>
                            <span>{formatOwnerDateTime(r.created_at, locale)}</span>
                          </div>
                        </div>
                        <StatusBadge
                          label={labelRequestStatus(r.status, t)}
                          tone={requestStatusTone(r.status)}
                        />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {/* ЖИЛЬЦЫ */}
          {activeTab === 'жильцы' && (() => {
            // Occupancy field only — never mirror properties.owner_name / Book sole owner.
            const specifiedOccupant = (property.occupant_name ?? '').trim();
            const showOccupantDetails =
              Boolean(specifiedOccupant) &&
              (property.occupancy_status === 'rented' ||
                normalizeOccupantKind(property.occupant_kind) !== 'owner');
            return (
            <div className="space-y-3">
              <div className={`${adminCardClass} p-3`}>
                <div className="mb-1 flex flex-wrap items-start justify-between gap-2">
                  <h4 className="text-sm font-semibold text-foreground">{t('admin.aptStayNow')}</h4>
                  <button
                    type="button"
                    onClick={onOpenTransfer}
                    className={`${adminBtnSecondaryClass} min-h-8 shrink-0 px-2.5 py-1 text-xs`}
                    data-testid="apartment-stay-transfer"
                  >
                    {t('admin.aptTransferGo')} →
                  </button>
                </div>
                <div className="min-w-0 border-b border-border py-3 text-sm">
                  <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                    <span className="shrink-0 text-secondary sm:max-w-[55%]">{t('admin.aptStayModeLabel')}</span>
                    <span className="sm:max-w-[45%] sm:text-right">
                      <StatusBadge
                        label={labelOccupancy(property.occupancy_status, t)}
                        tone={property.occupancy_status === 'standby' ? 'warning' : 'info'}
                      />
                    </span>
                  </div>
                </div>
                <div className="min-w-0 py-3 text-sm">
                  <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                    <span className="shrink-0 text-secondary sm:max-w-[55%]">
                      {t('admin.aptSpecifiedOccupant')}
                    </span>
                    <span
                      className="min-w-0 break-words font-medium text-foreground sm:max-w-[45%] sm:text-right"
                      data-testid="apartment-specified-occupant"
                    >
                      {specifiedOccupant || '—'}
                    </span>
                  </div>
                  {showOccupantDetails ? (
                    <div className="mt-1 space-y-0.5 text-xs text-muted sm:text-right">
                      <div>{labelOccupantKind(property.occupant_kind, t)}</div>
                      {property.occupant_phone ? <div>{property.occupant_phone}</div> : null}
                      {property.occupant_email ? <div>{property.occupant_email}</div> : null}
                    </div>
                  ) : null}
                </div>
                {occupancyPeriodLabel ? (
                  <div className="min-w-0 border-t border-border py-3 text-sm">
                    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                      <span className="shrink-0 text-secondary sm:max-w-[55%]">{t('admin.aptOccupancyPeriod')}</span>
                      <span className="font-medium text-foreground sm:max-w-[45%] sm:text-right">
                        {occupancyPeriodLabel}
                      </span>
                    </div>
                  </div>
                ) : null}
                {property.occupancy_status === 'standby' ? (
                  <p className="border-t border-border pt-3 text-sm text-secondary">{t('admin.aptStandbyNote')}</p>
                ) : null}
              </div>

              <div className={`${adminCardClass} p-3`}>
                <h4 className="text-sm font-semibold text-foreground">
                  {property.occupancy_status === 'owner' || !property.occupancy_status
                    ? t('admin.aptCoResidents')
                    : t('admin.aptResidents')}
                </h4>
                <p className="mt-1 mb-3 text-xs text-muted">{t('admin.aptCoResidentsHint')}</p>
                <form onSubmit={handleAddGuest} className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <input
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    placeholder={t('account.firstName')}
                    aria-label={t('account.firstName')}
                    value={guestForm.first_name}
                    onChange={(e) => setGuestFormAndDirty({ ...guestFormRef.current, first_name: e.target.value })}
                    required
                    data-testid="apartment-guest-first-name"
                  />
                  <input
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    placeholder={t('account.lastName')}
                    aria-label={t('account.lastName')}
                    value={guestForm.last_name}
                    onChange={(e) => setGuestFormAndDirty({ ...guestFormRef.current, last_name: e.target.value })}
                    required
                    data-testid="apartment-guest-last-name"
                  />
                  <input
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    placeholder={t('account.birthYear')}
                    aria-label={t('account.birthYear')}
                    type="number"
                    min="1900"
                    max={new Date().getFullYear()}
                    value={guestForm.birth_year}
                    onChange={(e) => setGuestFormAndDirty({ ...guestFormRef.current, birth_year: e.target.value })}
                  />
                  <label className="flex items-center gap-2 text-sm text-secondary">
                    <input
                      type="checkbox"
                      checked={guestForm.is_child}
                      onChange={(e) => setGuestFormAndDirty({ ...guestFormRef.current, is_child: e.target.checked })}
                      className="h-4 w-4 accent-accent"
                    />
                    {t('account.child18')}
                  </label>
                  <label className="flex items-center gap-2 text-sm text-secondary">
                    <input
                      type="checkbox"
                      checked={guestForm.is_permanent}
                      onChange={(e) => setGuestFormAndDirty({ ...guestFormRef.current, is_permanent: e.target.checked })}
                      className="h-4 w-4 accent-accent"
                    />
                    {t('registry.resident')}
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs text-secondary">
                    <span>{t('admin.aptGuestCheckIn')}</span>
                    <input
                      type="date"
                      className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                      value={guestForm.check_in}
                      onChange={(e) => setGuestFormAndDirty({ ...guestFormRef.current, check_in: e.target.value })}
                      aria-label={t('admin.aptGuestCheckIn')}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs text-secondary">
                    <span>{t('admin.aptGuestCheckOut')}</span>
                    <input
                      type="date"
                      className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                      value={guestForm.check_out}
                      onChange={(e) => setGuestFormAndDirty({ ...guestFormRef.current, check_out: e.target.value })}
                      aria-label={t('admin.aptGuestCheckOut')}
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={guestSaving}
                    className="rounded-lg bg-accent px-3 py-2 text-sm text-white disabled:opacity-50"
                  >
                    {guestSaving ? t('account.adding') : t('account.addGuestPlus')}
                  </button>
                </form>
                {guests.length === 0 ? (
                  <div className="text-sm text-muted">{t('account.noGuests')}</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-secondary border-b border-border">
                          <th className="py-2 px-3">№</th>
                          <th className="py-2 px-3">{t('account.firstName')}</th>
                          <th className="py-2 px-3">{t('account.lastName')}</th>
                          <th className="py-2 px-3">{t('account.birthYearShort')}</th>
                          <th className="py-2 px-3">{t('account.colType')}</th>
                          <th className="py-2 px-3">{t('registry.resident')}</th>
                          <th className="py-2 px-3">{t('admin.aptGuestCheckIn')}</th>
                          <th className="py-2 px-3">{t('admin.aptGuestCheckOut')}</th>
                          <th className="py-2 px-3" />
                        </tr>
                      </thead>
                      <tbody>
                        {guests.map((g, i) => (
                          <tr key={g.id} className="border-b border-border">
                            <td className="py-2 px-3 text-muted">{i + 1}</td>
                            <td className="py-2 px-3 text-foreground">{g.first_name}</td>
                            <td className="py-2 px-3 text-foreground">{g.last_name}</td>
                            <td className="py-2 px-3 text-secondary">{g.birth_year ?? '—'}</td>
                            <td className="py-2 px-3">
                              {g.is_child ? (
                                <span className="text-warning">{t('account.child')}</span>
                              ) : (
                                <span className="text-accent">{t('account.adult')}</span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-secondary text-xs">
                              {g.is_permanent ? t('common.yes') : t('common.no')}
                            </td>
                            <td className="py-2 px-3 text-secondary text-xs">
                              {g.check_in ? formatOwnerDate(g.check_in) : '—'}
                            </td>
                            <td className="py-2 px-3 text-secondary text-xs">
                              {g.check_out ? formatOwnerDate(g.check_out) : '—'}
                            </td>
                            <td className="py-2 px-3">
                              <button
                                type="button"
                                onClick={() => handleRemoveGuest(g.id)}
                                className="text-xs text-danger"
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className={`${adminCardClass} p-3`}>
                <h4 className="mb-1 text-sm font-semibold text-foreground">{t('registry.petsTitle')}</h4>
                <p className="mb-3 text-xs text-muted">{t('registry.petsHintChip')}</p>
                <form onSubmit={handleAddPet} className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  <select
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    value={petForm.species}
                    onChange={(e) => setPetFormAndDirty({ ...petFormRef.current, species: e.target.value })}
                  >
                    <option value="dog">{t('registry.dog')}</option>
                    <option value="cat">{t('registry.cat')}</option>
                    <option value="other">{t('registry.otherPet')}</option>
                  </select>
                  <input
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    placeholder={t('registry.petName')}
                    value={petForm.name}
                    onChange={(e) => setPetFormAndDirty({ ...petFormRef.current, name: e.target.value })}
                  />
                  <input
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    placeholder={t('registry.chip')}
                    value={petForm.chip_no}
                    onChange={(e) => setPetFormAndDirty({ ...petFormRef.current, chip_no: e.target.value })}
                  />
                  <input
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    placeholder={t('registry.passport')}
                    value={petForm.passport_no}
                    onChange={(e) => setPetFormAndDirty({ ...petFormRef.current, passport_no: e.target.value })}
                  />
                  <button
                    type="submit"
                    disabled={petSaving}
                    className="rounded-lg bg-accent px-3 py-2 text-sm text-white disabled:opacity-50"
                  >
                    {t('registry.addPet')}
                  </button>
                </form>
                {pets.length === 0 ? (
                  <div className="text-sm text-muted">—</div>
                ) : (
                  <div className="space-y-2">
                    {pets.map((pet) => (
                      <div
                        key={pet.id}
                        className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
                      >
                        <div>
                          <div className="text-foreground">
                            {pet.species === 'dog'
                              ? t('registry.dog')
                              : pet.species === 'cat'
                                ? t('registry.cat')
                                : t('registry.otherPet')}
                            {pet.name ? ` · ${pet.name}` : ''}
                          </div>
                          <div className="text-xs text-muted">
                            {pet.chip_no ? `${t('registry.chip')}: ${pet.chip_no}` : ''}
                            {pet.passport_no ? ` · ${t('registry.passport')}: ${pet.passport_no}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemovePet(pet.id)}
                          className="text-xs text-danger"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            );
          })()}

          {/* ЧАТ — same owner↔UK thread as main Chat section */}
          {activeTab === 'чат' && (
            <div ref={aptChatScrollRef} className="space-y-3">
              {chatMessages.length === 0 ? (
                <AdminEmptyState title={t('admin.noChatRows')} />
              ) : (
                chatMessages.map((m) => {
                  const isUk = m.sender === 'uk';
                  const isGuestMsg = m.sender === 'guest';
                  return (
                    <div key={m.id} className={`flex ${isUk ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`w-fit max-w-[85%] rounded-2xl px-4 py-2.5 text-sm md:max-w-[75%] ${
                          isUk
                            ? 'rounded-br-sm bg-accent-bg text-foreground'
                            : isGuestMsg
                              ? 'rounded-bl-sm border border-accent/30 bg-accent-bg/70 text-foreground'
                              : 'rounded-bl-sm border border-border bg-hover text-foreground'
                        }`}
                      >
                        <div className="mb-1 text-xs text-secondary">
                          {isGuestMsg
                            ? `${t('account.guestChatSender')}${m.sender_email ? ` · ${m.sender_email}` : ''}`
                            : isUk
                              ? t('common.uk')
                              : t('account.ownerChatSender')}
                        </div>
                        {m.photo_url ? (
                          <div className={m.message.trim() ? 'mb-2' : ''}>
                            <ChatMedia url={m.photo_url} fileName={m.file_name} />
                          </div>
                        ) : null}
                        {m.message.trim() ? (
                          <div className="whitespace-pre-wrap break-words">{m.message}</div>
                        ) : null}
                        <div className="mt-1 text-[10px] text-muted">
                          {formatOwnerDateTime(m.created_at, locale)}
                          {isUk ? (
                            <span className="ml-2">
                              {m.read_by_owner ? t('admin.chatMsgRead') : t('admin.chatMsgSent')}
                            </span>
                          ) : null}
                          {!isUk && isNewOwnerMessage(m, chatMessages, chatSeenAt) ? (
                            <span className="ml-2 text-danger">● {t('admin.unread')}</span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </WorkplaceCardShell>
    </>
  );
}

function isElectricityMeterReadingType(kind: string): boolean {
  return kind === 'electricity_day' || kind === 'electricity_night';
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <AdminInfoRow label={label} value={value} />;
}
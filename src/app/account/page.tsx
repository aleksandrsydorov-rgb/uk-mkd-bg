'use client';

import { Suspense, useEffect, useLayoutEffect, useMemo, useState, useRef, useCallback, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import {
  redirectAfterVerifiedLogout,
  RESIDENT_LOGIN_PATH,
  signOutFully,
  subscribeAuthLogoutBroadcast,
} from '@/lib/authSession';
import type { Database } from '@/lib/database.types';
import Link from 'next/link';
import { navLogoutIcon, navSectionIcon } from '@/components/nav/NavIcons';
import {
  accountPollVoteWeight,
  findOwnerPollVote,
  isMissingRelation,
  isPollAcceptingVotes,
  ownerHasVotedOnPoll,
  type OwnerPollBallotParty,
  type Poll,
  type PollOption,
  type PollTallyAggregate,
  type PollVote,
} from '@/lib/polls';
import { BrandMark } from '@/components/BrandMark';
import { ComplexBrandingProvider, useComplexBranding } from '@/components/ComplexBrandingProvider';
import { ApartmentPicker } from '@/components/ApartmentPicker';
import { AppFilePicker, formatAcceptHint } from '@/components/ui/AppFilePicker';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';
import { listingStatus, listingStatusClass, type OwnerTransfer } from '@/lib/ownership';
import {
  labelCategory,
  labelListing,
  labelOwnerType,
  labelOccupantKind,
  labelPriority,
  labelStaffCabinet,
} from '@/i18n/labels';
import {
  REQUEST_WORK_CATEGORIES,
  type RequestWorkCategory,
} from '@/lib/workOrders';
import { OwnerOwnershipPanel } from '@/components/account/OwnerOwnershipPanel';
import {
  mergeAccountProperties,
  isGuestOnlyProperty,
  canAccessGuardWorkplace,
  canAccessUkWorkplace,
  primaryUkStaffRole,
  resolveAccess,
  resolveStaffHome,
  type AccessProfile,
} from '@/lib/access';
import {
  pickGuestAccessForProperty,
  type GuestAccessContext,
  guestContextPermissions,
} from '@/lib/guestMode';
import { guestHasLocalAction, parseGuestPermissions } from '@/lib/guestPermissions';
import { OwnerGuestMode } from '@/components/account/OwnerGuestMode';
import { OwnerPersonalSettings } from '@/components/account/OwnerPersonalSettings';
import { normalizeEmail } from '@/lib/email';
import { type SupportFeeEntry } from '@/lib/finance';
import {
  displaySupportOutstanding,
  supportOverpayment,
} from '@/lib/supportFeeBalance';
import {
  CHAT_FILES_BUCKET,
  REQUEST_PHOTOS_BUCKET,
  chatFilePath,
  requestPhotoPath,
  uploadPrivateFile,
  messageForUploadError,
} from '@/lib/privateMedia';
import { OwnerSupportFee } from '@/components/account/OwnerSupportFee';
import { OwnerInternet } from '@/components/account/OwnerInternet';
import { OwnerSecurity } from '@/components/account/OwnerSecurity';
import { OwnerCleaning } from '@/components/account/OwnerCleaning';
import { firstServiceLock, isScopeLocked, type PropertyServiceLockView } from '@/lib/serviceLock';
import {
  sofiaCalendarYear,
  type SupportFeeAllocation,
  type SupportFeeAssessment,
} from '@/lib/supportFeeAnnual';
import { OwnerUtilities, type FinanceTab, type MeterTab } from '@/components/account/OwnerUtilities';
import { OwnerFinanceOverview } from '@/components/account/OwnerFinanceOverview';
import { OwnerDepositWallet } from '@/components/account/OwnerDepositWallet';
import {
  OwnerFinanceTariffs,
  type CapitalTariffView,
  type InternetTariffView,
} from '@/components/account/OwnerFinanceTariffs';
import { OwnerOverview } from '@/components/account/OwnerOverview';
import {
  OwnerManagement,
  type ManagementTab,
  type RequestWorkFinance,
} from '@/components/account/OwnerManagement';
import { OwnerBudget } from '@/components/account/OwnerBudget';
import { OwnerPolls } from '@/components/account/OwnerPolls';
import { OwnerApartment, type AptTab } from '@/components/account/OwnerApartment';
import { OwnerOccupancy, type OccupancySavePayload, type GuestInsertPayload, type PetInsertPayload } from '@/components/account/OwnerOccupancy';
import { OwnerDocumentsDecisions } from '@/components/account/OwnerDocumentsDecisions';
import { OwnerLegalAcknowledgements } from '@/components/account/OwnerLegalAcknowledgements';
import { formatOwnerApartmentContext, OwnerWorkPanel, PillTabs } from '@/components/account/ownerUi';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { OwnerElectricity } from '@/components/account/OwnerElectricity';
import type { WaterMode, CurrentWaterTariffView } from '@/lib/utilities';
import {
  DEFAULT_WATER_MODE,
  parseWaterMode,
  isOwnerModuleEnabled,
  currentWaterTariffViewFromCore,
  isUtilityTariffUnavailableMessage,
} from '@/lib/utilities';
import {
  buildingModulesFromV2Rows,
  emptyBuildingModulesState,
  isBuildingModuleEnabled,
  type BuildingModulesState,
  type BuildingModuleV2Row,
} from '@/lib/modules';
import {
  currentElectricityTariffViewFromCore,
  DEFAULT_ELECTRICITY_MODE,
  parseElectricityMode,
  pairElectricityReadings,
  activeElectricityMeter,
  electricityActiveMeterReadings,
  type ElectricityMode,
  type ElectricityMeter,
  type CurrentElectricityTariffView,
} from '@/lib/electricity';
import { parseRatesJson } from '@/lib/tariffs';
import { isExpensePublished } from '@/lib/expenses';
import { MAX_CHAT_FILE_BYTES } from '@/lib/chatMedia';
import { normalizeOccupantKind, type ApartmentPet, type OccupantKind } from '@/lib/registry';
import {
  sessionOwnerDisplayName,
  type PropertyAbsencePeriod,
  type PropertyRegistryPerson,
} from '@/lib/propertyBook';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { isOpenOwnerRequest } from '@/lib/requests';
import { ownerVisibleError } from '@/lib/ownerError';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  isOwnerCommTab,
  ownerFacilityParam,
  ownerMgmtParam,
  ownerSectionParam,
  ownerUkWorkParam,
  parseOwnerFacilityTab,
  parseOwnerNav,
  parseOwnerUkWorkTab,
  type OwnerCommTab,
  type OwnerFacilityTab,
  type OwnerUkWorkTab,
} from '@/lib/ownerNav';
import {
  OWNER_ATTENTION_TARGETS,
  ownerMenuBadgeCount,
  ownerMenuBadgeTone,
  parseOwnerPollId,
} from '@/lib/ownerAttentionNav';
import {
  USER_ACTIVATION_ACTIVITY_THROTTLE_MINUTES,
  touchUserActivationActivity,
} from '@/lib/userActivation';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { useI18n } from '@/i18n/I18nProvider';
import { acceptPath } from '@/lib/portalLegal/acceptance';
type Category = RequestWorkCategory;
type Priority = 'низкий' | 'средний' | 'высокий';
type OccupancyStatus = 'owner' | 'standby' | 'rented';

type Property = Database['public']['Tables']['properties']['Row'] & {
  occupancy_status?: OccupancyStatus | string | null;
  pet_info?: string | null;
};
type Request = Database['public']['Tables']['requests']['Row'];
type Announcement = Database['public']['Tables']['announcements']['Row'];
type UkExpense = Database['public']['Tables']['uk_expenses']['Row'];

interface MeterReading {
  id: number;
  property_id: number;
  meter_type: 'electricity_day' | 'electricity_night' | 'cold_water';
  value: number;
  reading_date: string;
  submitted_by: string | null;
  created_at?: string;
  submitted_source?: string | null;
  idempotency_key?: string | null;
  electricity_meter_id?: string | null;
}

interface ChatMessage {
  id: number;
  created_at: string;
  property_id: number;
  sender: 'owner' | 'guest' | 'uk';
  message: string;
  read_by_uk: boolean;
  read_by_owner: boolean;
  photo_url?: string | null;
  file_name?: string | null;
  guest_access_id?: string | null;
  sender_email?: string | null;
}

interface ApartmentGuest {
  id: number;
  property_id: number;
  first_name: string;
  last_name: string;
  middle_name?: string | null;
  birth_year: number | null;
  is_child: boolean;
  check_in: string | null;
  check_out: string | null;
  is_permanent?: boolean | null;
}

type MenuSection =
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
  | 'ук'
  | 'услуги'
  | 'работа_ук'
  | 'счётчики'
  | 'документы'
  | 'опросы'
  | 'настройки'
  | 'потвърждения';

function expenseYearOf(dateStr: string) {
  const y = Number(dateStr.slice(0, 4));
  return Number.isFinite(y) && y > 0 ? y : 0;
}

export default function AccountPage() {
  return (
    <ComplexBrandingProvider>
      <Suspense fallback={<div className="p-8 text-sm text-muted">…</div>}>
        <AccountPageInner />
      </Suspense>
    </ComplexBrandingProvider>
  );
}

function AccountPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale, t, dateLocale } = useI18n();
  const complexBranding = useComplexBranding();
  const { confirm, dialog } = useAppConfirm(t('common.close'));
  const [supabase] = useState(() => createClient());
  /** Skip one URL write after applying section/tab from the address bar. */
  const skipNavPersistRef = useRef(false);
  // ---------- DEV-ЛОГИН ----------
  const [devEmail, setDevEmail] = useState<string>('');
  const [authReady, setAuthReady] = useState(false);
  const [isStaff, setIsStaff] = useState(false);
  const [staffWorkplaceHref, setStaffWorkplaceHref] = useState<'/admin' | '/guard'>('/admin');
  const [hasUkWorkplace, setHasUkWorkplace] = useState(false);
  const [hasGuardWorkplace, setHasGuardWorkplace] = useState(false);

  // ---------- ОСНОВНЫЕ ДАННЫЕ ----------
  const [loading, setLoading] = useState(false);
  const [properties, setProperties] = useState<Property[]>([]);
  const [selectedPropertyId, setSelectedPropertyId] = useState<number | null>(null);
  const property = useMemo(
    () => properties.find((p) => p.id === selectedPropertyId) ?? properties[0] ?? null,
    [properties, selectedPropertyId]
  );
  const [requests, setRequests] = useState<Request[]>([]);
  const [requestWorkFinance, setRequestWorkFinance] = useState<Map<number, RequestWorkFinance>>(
    () => new Map(),
  );
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [announcementReadIds, setAnnouncementReadIds] = useState<Set<number>>(() => new Set());
  const [ukExpenses, setUkExpenses] = useState<UkExpense[]>([]);
  const [supportRate, setSupportRate] = useState<number | null>(null);
  const [electricityMode, setElectricityMode] = useState<ElectricityMode>(DEFAULT_ELECTRICITY_MODE);
  const [waterMode, setWaterMode] = useState<WaterMode>(DEFAULT_WATER_MODE);
  const [buildingModules, setBuildingModules] = useState<BuildingModulesState>(() => emptyBuildingModulesState());
  const [buildingModulesReady, setBuildingModulesReady] = useState(false);
  const waterModuleOn = isBuildingModuleEnabled(buildingModules, 'water');
  const electricityModuleOn = isBuildingModuleEnabled(buildingModules, 'electricity');
  const capitalEnabled = isBuildingModuleEnabled(buildingModules, 'capital_repair');
  const internetEnabled = isBuildingModuleEnabled(buildingModules, 'internet');
  const securityEnabled = isBuildingModuleEnabled(buildingModules, 'security');
  const cleaningEnabled = isBuildingModuleEnabled(buildingModules, 'cleaning');
  const budgetEnabled = isBuildingModuleEnabled(buildingModules, 'budget');
  const serviceLockEnabled = isBuildingModuleEnabled(buildingModules, 'service_lock');
  const supportFeeEnabled = isBuildingModuleEnabled(buildingModules, 'support_fee');
  const requestsEnabled = isBuildingModuleEnabled(buildingModules, 'requests');
  const chatEnabled = isBuildingModuleEnabled(buildingModules, 'chat');
  const pollsEnabled = isBuildingModuleEnabled(buildingModules, 'polls');
  const announcementsEnabled = isBuildingModuleEnabled(buildingModules, 'announcements');
  const generalMeetingEnabled = isBuildingModuleEnabled(buildingModules, 'general_meeting');
  const buildingDocumentsEnabled = isBuildingModuleEnabled(buildingModules, 'building_documents');
  const guestModeEnabled = isBuildingModuleEnabled(buildingModules, 'guest_mode');
  const managementNavEnabled = requestsEnabled || announcementsEnabled || chatEnabled;
  const [accessProfile, setAccessProfile] = useState<AccessProfile | null>(null);
  const [guestAccessContexts, setGuestAccessContexts] = useState<GuestAccessContext[]>([]);
  const guestContext = useMemo(() => {
    if (!property || !accessProfile) return false;
    return isGuestOnlyProperty(accessProfile, property.id);
  }, [property, accessProfile]);
  const activeGuestAccess = useMemo(() => {
    if (!property || !guestContext) return null;
    return pickGuestAccessForProperty(guestAccessContexts, property.id);
  }, [property, guestContext, guestAccessContexts]);
  const guestPerms = useMemo(
    () => guestContextPermissions(activeGuestAccess),
    [activeGuestAccess],
  );
  const guestCanRequests = guestHasLocalAction(guestPerms, 'requests.own');
  const guestCanChat = guestHasLocalAction(guestPerms, 'chat.with_uk');
  const guestCanSecurity = guestHasLocalAction(guestPerms, 'security.own');
  const guestCanWater = guestHasLocalAction(guestPerms, 'water.submit_readings');
  const guestCanElectricity = guestHasLocalAction(guestPerms, 'electricity.submit_readings');
  const guestCanAnnounce = guestHasLocalAction(guestPerms, 'announcements.guest_audience');
  const guestCanDocs = guestHasLocalAction(guestPerms, 'documents.guest_audience');
  const guestCanServicesOverview = guestHasLocalAction(guestPerms, 'services.overview');
  const guestRelationLabel = useMemo(() => {
    if (!activeGuestAccess) return null;
    const key = `account.guestRelation_${activeGuestAccess.relation_type}` as const;
    const v = t(key);
    return v === key ? activeGuestAccess.relation_type : v;
  }, [activeGuestAccess, t]);
  // Module Core disabled always wins; information modes apply only when module is on.
  const waterEnabled = waterModuleOn && isOwnerModuleEnabled(waterMode);
  const electricityEnabled = electricityModuleOn && isOwnerModuleEnabled(electricityMode);
  /** Заявки / объявления / чат / опросы — «Связь и новости». */
  const appealsNavEnabled =
    managementNavEnabled || (!guestContext && pollsEnabled);
  /** Охрана / Уборка / Интернет — separate left-nav «Услуги». */
  const facilityServicesEnabled =
    securityEnabled || cleaningEnabled || internetEnabled;
  /** Left-nav «Собрания» — meetings + decisions only (building docs live under Работа УК). */
  const meetingsNavEnabled = generalMeetingEnabled && !guestContext;
  const guestUkWorkEnabled = Boolean(
    guestContext && buildingDocumentsEnabled && guestCanDocs,
  );

  const MENU_ITEMS: { key: MenuSection; label: string; icon: React.ReactNode }[] = useMemo(() => {
    // R1-UX: guest ≤4 · owner ≤7 top-level sections (Meetings excluded).
    if (guestContext) {
      const guestServices =
        (requestsEnabled && guestCanRequests) ||
        (chatEnabled && guestCanChat) ||
        (announcementsEnabled && guestCanAnnounce) ||
        guestCanServicesOverview;
      return [
        { key: 'обзор', label: t('account.navHome'), icon: navSectionIcon('обзор') },
        ...((guestCanWater && waterEnabled) || (guestCanElectricity && electricityEnabled)
          ? [{ key: 'счётчики' as const, label: t('account.meters'), icon: navSectionIcon('счётчики') }]
          : []),
        ...(guestServices
          ? [{ key: 'ук' as const, label: t('account.navServices'), icon: navSectionIcon('ук') }]
          : []),
        ...(securityEnabled && guestCanSecurity
          ? [{ key: 'услуги' as const, label: t('account.navFacilityServices'), icon: navSectionIcon('услуги') }]
          : []),
        ...(guestUkWorkEnabled
          ? [{ key: 'работа_ук' as const, label: t('account.navUkWork'), icon: navSectionIcon('работа_ук') }]
          : []),
        { key: 'настройки' as const, label: t('account.navSettings'), icon: navSectionIcon('настройки') },
      ];
    }
    return [
      { key: 'обзор', label: t('account.navHome'), icon: navSectionIcon('обзор') },
      { key: 'квартира', label: t('account.navMyApartment'), icon: navSectionIcon('квартира') },
      ...(supportFeeEnabled || waterEnabled || electricityEnabled || capitalEnabled || internetEnabled
        ? [{ key: 'финансы' as const, label: t('account.finance'), icon: navSectionIcon('финансы') }]
        : []),
      ...(waterEnabled || electricityEnabled
        ? [{ key: 'счётчики' as const, label: t('account.meters'), icon: navSectionIcon('счётчики') }]
        : []),
      ...(appealsNavEnabled
        ? [{ key: 'ук' as const, label: t('account.navServices'), icon: navSectionIcon('ук') }]
        : []),
      ...(facilityServicesEnabled
        ? [{ key: 'услуги' as const, label: t('account.navFacilityServices'), icon: navSectionIcon('услуги') }]
        : []),
      {
        key: 'работа_ук' as const,
        label: t('account.navUkWork'),
        icon: navSectionIcon('работа_ук'),
      },
      ...(meetingsNavEnabled
        ? [{ key: 'документы' as const, label: t('account.navMeetings'), icon: navSectionIcon('документы') }]
        : []),
      { key: 'потвърждения' as const, label: t('legal.cabinetSection'), icon: navSectionIcon('документы') },
      { key: 'настройки' as const, label: t('account.navSettings'), icon: navSectionIcon('настройки') },
    ];
  }, [
    guestContext,
    t,
    supportFeeEnabled,
    waterEnabled,
    electricityEnabled,
    capitalEnabled,
    internetEnabled,
    securityEnabled,
    cleaningEnabled,
    budgetEnabled,
    buildingDocumentsEnabled,
    generalMeetingEnabled,
    pollsEnabled,
    managementNavEnabled,
    requestsEnabled,
    chatEnabled,
    announcementsEnabled,
    appealsNavEnabled,
    facilityServicesEnabled,
    meetingsNavEnabled,
    guestUkWorkEnabled,
    guestCanRequests,
    guestCanChat,
    guestCanSecurity,
    guestCanWater,
    guestCanElectricity,
    guestCanAnnounce,
    guestCanDocs,
    guestCanServicesOverview,
  ]);
  const [waterTariff, setWaterTariff] = useState<CurrentWaterTariffView | null>(null);
  const [electricityTariff, setElectricityTariff] = useState<CurrentElectricityTariffView | null>(null);
  const [capitalTariff, setCapitalTariff] = useState<CapitalTariffView>(null);
  const [internetTariff, setInternetTariff] = useState<InternetTariffView>(null);
  const [supportLedger, setSupportLedger] = useState<SupportFeeEntry[]>([]);
  const [supportAssessments, setSupportAssessments] = useState<SupportFeeAssessment[]>([]);
  const [supportAllocations, setSupportAllocations] = useState<SupportFeeAllocation[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [pollOptions, setPollOptions] = useState<PollOption[]>([]);
  const [pollVotes, setPollVotes] = useState<PollVote[]>([]);
  const [pollTallies, setPollTallies] = useState<PollTallyAggregate[]>([]);
  const [pollBallotPreview, setPollBallotPreview] = useState<
    Array<{
      property_id: number;
      registry_people_id: number | null;
      vote_weight: number;
      exclusion_reason: string | null;
    }>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [serviceLockScopes, setServiceLockScopes] = useState<string[]>([]);
  const serviceLocked = serviceLockScopes.length > 0;
  const scopeLocked = (scope: string) => isScopeLocked(serviceLockScopes, scope);

  // ---------- СЧЁТЧИКИ ----------
  const [meterReadings, setMeterReadings] = useState<{
    electricity_day: MeterReading[];
    electricity_night: MeterReading[];
    cold_water: MeterReading[];
  }>({ electricity_day: [], electricity_night: [], cold_water: [] });
  const [electricityMeters, setElectricityMeters] = useState<ElectricityMeter[]>([]);

  // ---------- ЖИЛЬЦЫ ----------
  const [guests, setGuests] = useState<ApartmentGuest[]>([]);
  const [registryPeople, setRegistryPeople] = useState<PropertyRegistryPerson[]>([]);
  const [bookClarification, setBookClarification] = useState<{
    needsClarification: boolean;
    ownerCanComplete: boolean;
    ownerIssues: Array<{ code?: string; field?: string }>;
  } | null>(null);
  const [bookCardChangePending, setBookCardChangePending] = useState(false);
  const [absences, setAbsences] = useState<PropertyAbsencePeriod[]>([]);
  const [guestForm, setGuestForm] = useState({
    first_name: '',
    last_name: '',
    birth_year: '',
    is_child: false,
    check_in: '',
    check_out: '',
    is_permanent: true,
  });
  const [pets, setPets] = useState<ApartmentPet[]>([]);
  const [petsLoadFailed, setPetsLoadFailed] = useState(false);
  const [petForm, setPetForm] = useState({ species: 'dog', name: '', chip_no: '', passport_no: '' });
  const [petSaving, setPetSaving] = useState(false);
  const [petInfo, setPetInfo] = useState<string>('');
  const [occupancySaving, setOccupancySaving] = useState(false);
  const [guestAdding, setGuestAdding] = useState(false);
  const [occupantForm, setOccupantForm] = useState({
    name: '',
    phone: '',
    email: '',
    until: '',
  });

  // ---------- ЧАТ ----------
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatFile, setChatFile] = useState<File | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [unseenCleaningDoneCount, setUnseenCleaningDoneCount] = useState(0);
  const clearUnseenCleaningDone = useCallback(() => {
    setUnseenCleaningDoneCount(0);
  }, []);
  /** Deep-link / overview attention: expand this poll under Связь и новости → Опросы. */
  const [focusPollId, setFocusPollId] = useState<number | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatFileRef = useRef<HTMLInputElement>(null);
  const chatPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const requestsPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const transfersPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ---------- МЕНЮ ----------
  const [activeMenu, setActiveMenu] = useState<MenuSection>(() => {
    try {
      const url = new URL(
        `http://local.invalid${typeof window !== 'undefined' ? window.location.search : `?${searchParams.toString()}`}`,
      );
      const nav = parseOwnerNav(url);
      const fromFinance = url.searchParams.get('financeTab');
      const hasFinanceTab =
        fromFinance === 'overview'
        || fromFinance === 'support'
        || fromFinance === 'water'
        || fromFinance === 'electricity'
        || fromFinance === 'capital'
        || fromFinance === 'internet'
        || fromFinance === 'deposit'
        || fromFinance === 'tariffs';
      if (hasFinanceTab && (!nav.menu || nav.menu === 'обзор')) return 'финансы';
      return nav.menu ?? 'обзор';
    } catch {
      return 'обзор';
    }
  });
  const [managementTab, setManagementTab] = useState<ManagementTab>(() => {
    try {
      const nav = parseOwnerNav(
        new URL(`http://local.invalid${typeof window !== 'undefined' ? window.location.search : `?${searchParams.toString()}`}`),
      );
      return nav.mgmt ?? 'заявки';
    } catch {
      return 'заявки';
    }
  });
  const inCommSection = activeMenu === 'ук';
  const inMgmtChat = inCommSection && managementTab === 'чат';
  /** Keep OwnerManagement on the last non-poll tab while «Опросы» is shown (no remount). */
  const lastNonPollCommTabRef = useRef<Exclude<OwnerCommTab, 'опросы'>>('заявки');
  if (
    isOwnerCommTab(managementTab) &&
    managementTab !== 'опросы'
  ) {
    lastNonPollCommTabRef.current = managementTab;
  }
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [expenseYearFilter, setExpenseYearFilter] = useState<number>(
    new Date().getFullYear()
  );
  /** Complex launch year from platform_installations (for year pickers). */
  const [complexLaunchYear, setComplexLaunchYear] = useState<number | null>(null);
  const [financeTab, setFinanceTab] = useState<FinanceTab>(() => {
    try {
      const raw = new URL(
        `http://local.invalid${typeof window !== 'undefined' ? window.location.search : `?${searchParams.toString()}`}`,
      ).searchParams.get('financeTab');
      if (
        raw === 'overview'
        || raw === 'support'
        || raw === 'water'
        || raw === 'electricity'
        || raw === 'capital'
        || raw === 'internet'
        || raw === 'deposit'
        || raw === 'tariffs'
      ) {
        return raw;
      }
    } catch {
      /* ignore */
    }
    return 'overview';
  });
  const [meterTab, setMeterTab] = useState<MeterTab>('water');
  const [facilityServiceTab, setFacilityServiceTab] = useState<OwnerFacilityTab>('охрана');
  const [ukWorkTab, setUkWorkTab] = useState<OwnerUkWorkTab>(() => {
    try {
      const nav = parseOwnerNav(
        new URL(`http://local.invalid${typeof window !== 'undefined' ? window.location.search : `?${searchParams.toString()}`}`),
      );
      return nav.ukWork ?? parseOwnerUkWorkTab(
        new URL(`http://local.invalid${typeof window !== 'undefined' ? window.location.search : `?${searchParams.toString()}`}`).searchParams.get('ukWorkTab'),
      ) ?? 'expenses';
    } catch {
      return 'expenses';
    }
  });

  // ---------- ФОРМА ЗАЯВКИ ----------
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<Category>('другое');
  const [priority, setPriority] = useState<Priority>('средний');
  const [photo, setPhoto] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [votingPollId, setVotingPollId] = useState<number | null>(null);
  const [listingSaving, setListingSaving] = useState(false);
  const [listingError, setListingError] = useState<string | null>(null);
  const [transfers, setTransfers] = useState<OwnerTransfer[]>([]);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  function clearAccountClientState() {
    setDevEmail('');
    setIsStaff(false);
    setAccessProfile(null);
    setGuestAccessContexts([]);
    setProperties([]);
    setSelectedPropertyId(null);
    setBuildingModules(emptyBuildingModulesState());
    setBuildingModulesReady(false);
    setSupportRate(null);
    setElectricityMode(DEFAULT_ELECTRICITY_MODE);
    setWaterMode(DEFAULT_WATER_MODE);
    setRequests([]);
    setRequestWorkFinance(new Map());
    setAnnouncements([]);
    setUkExpenses([]);
    setPolls([]);
    setPollOptions([]);
    setPollVotes([]);
    setPollTallies([]);
    setPollBallotPreview([]);
    setTransfers([]);
    setGuests([]);
    setRegistryPeople([]);
    setAbsences([]);
    setMeterReadings({ electricity_day: [], electricity_night: [], cold_water: [] });
    setElectricityMeters([]);
    setChatMessages([]);
    setUnreadChatCount(0);
    setUnseenCleaningDoneCount(0);
    setActiveMenu('обзор');
    setError(null);
  }

  useEffect(() => {
    let cancelled = false;

    async function restoreUser() {
      try {
        const { data } = await supabase.auth.getUser();
        const authenticatedEmail = normalizeEmail(data.user?.email ?? '');
        if (authenticatedEmail && !cancelled) {
          setDevEmail(authenticatedEmail);
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    }

    void restoreUser();
    return () => {
      cancelled = true;
    };
  }, [supabase]);

  useEffect(() => {
    const leaveAccountShell = () => {
      clearAccountClientState();
      if (typeof window !== 'undefined' && window.location.pathname.startsWith('/account')) {
        redirectAfterVerifiedLogout(RESIDENT_LOGIN_PATH);
      }
    };
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Ignore INITIAL_SESSION here — restoreUser owns first paint.
      if (event === 'SIGNED_OUT') {
        leaveAccountShell();
        return;
      }
      if (
        session &&
        (event === 'SIGNED_IN' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED')
      ) {
        const nextEmail = normalizeEmail(session.user?.email ?? '');
        if (nextEmail) setDevEmail(nextEmail);
      }
    });
    const unsubBroadcast = subscribeAuthLogoutBroadcast(leaveAccountShell);
    return () => {
      subscription.unsubscribe();
      unsubBroadcast();
    };
  }, [supabase, router]);

  useEffect(() => {
    if (!authReady) return;
    // Soft replace to bare `/` lands on marketing hero without the login form.
    if (!devEmail) redirectAfterVerifiedLogout(RESIDENT_LOGIN_PATH);
  }, [authReady, devEmail]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const apply = () => setSidebarOpen(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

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
    clearAccountClientState();
    redirectAfterVerifiedLogout(RESIDENT_LOGIN_PATH);
  }

  async function refreshRequestWorkFinance(nextRequests: Request[]) {
    const reqIds = nextRequests.map((r) => r.id).filter((id) => Number.isFinite(id));
    if (reqIds.length === 0) {
      setRequestWorkFinance(new Map());
      return;
    }
    const { data: finData, error: finErr } = await supabase.rpc('owner_list_request_work_finance', {
      p_request_ids: reqIds,
    });
    if (finErr) {
      if (!isMissingRelation(finErr, 'owner_list_request_work_finance')) {
        console.warn('owner_list_request_work_finance', finErr.message);
      }
      setRequestWorkFinance(new Map());
      return;
    }
    const map = new Map<number, RequestWorkFinance>();
    for (const row of (finData as Array<{
      request_id: number;
      labor_cost_eur: number | null;
      expense_id: number | null;
      expense_title: string | null;
      expense_amount: number | null;
      expense_status: string | null;
      receipt_absent: boolean | null;
      photo_urls: string[] | null;
    }> | null) ?? []) {
      const rid = Number(row.request_id);
      if (!Number.isFinite(rid)) continue;
      let entry = map.get(rid);
      if (!entry) {
        entry = {
          laborCostEur:
            row.labor_cost_eur != null && Number.isFinite(Number(row.labor_cost_eur))
              ? Number(row.labor_cost_eur)
              : null,
          expenses: [],
        };
        map.set(rid, entry);
      } else if (
        entry.laborCostEur == null &&
        row.labor_cost_eur != null &&
        Number.isFinite(Number(row.labor_cost_eur))
      ) {
        entry.laborCostEur = Number(row.labor_cost_eur);
      }
      if (row.expense_id != null) {
        entry.expenses.push({
          id: Number(row.expense_id),
          title: row.expense_title,
          amount: Number(row.expense_amount ?? 0),
          status: row.expense_status,
          receiptAbsent: Boolean(row.receipt_absent),
          photoUrls: Array.isArray(row.photo_urls) ? row.photo_urls.filter(Boolean) : [],
        });
      }
    }
    setRequestWorkFinance(map);
  }

  // ===================================================================
  // ЗАГРУЗКА ВСЕХ ДАННЫХ
  // ===================================================================
  const entryPathRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (entryPathRef.current == null) {
      entryPathRef.current = `${window.location.pathname}${window.location.search}`;
    }
  }, []);

  useEffect(() => {
    async function load() {
      if (!devEmail) return;
      let redirecting = false;
      const returnTo = entryPathRef.current || `${window.location.pathname}${window.location.search}`;
      setLoading(true);
      setError(null);
      // Fail-closed before fetch so a prior user's modules/properties cannot flash.
      setBuildingModules(emptyBuildingModulesState());
      setBuildingModulesReady(false);
      setAccessProfile(null);
      setProperties([]);
      try {
        const { loadOwnerFirstLoginLoad, ownerEntryPath } = await import('@/lib/ownerOnboarding');
        const { loadAcceptanceStatusLoad } = await import('@/lib/portalLegal/acceptance');
        const ownerGate = await loadOwnerFirstLoginLoad(supabase, locale);
        if (!ownerGate.ok) {
          setError(t('account.gateUnavailable'));
          setLoading(false);
          return;
        }
        if (
          ownerGate.status.must_complete_profile ||
          ownerGate.status.must_confirm_book_data ||
          ownerGate.status.must_accept_terms
        ) {
          redirecting = true;
          router.replace(ownerEntryPath(ownerGate.status, returnTo));
          return;
        }
        const acceptanceGate = await loadAcceptanceStatusLoad(supabase, locale);
        if (!acceptanceGate.ok) {
          setError(t('account.gateUnavailable'));
          setLoading(false);
          return;
        }
        const acceptance = acceptanceGate.status;
        if (acceptance.must_accept) {
          redirecting = true;
          router.replace(acceptPath(returnTo));
          return;
        }
        const access = await resolveAccess(devEmail, supabase);
        setIsStaff(access.isStaff);
        const ukWp = canAccessUkWorkplace(access);
        const guardWp = canAccessGuardWorkplace(access);
        setHasUkWorkplace(ukWp);
        setHasGuardWorkplace(guardWp);
        if (access.isStaff) {
          const home = resolveStaffHome(access);
          setStaffWorkplaceHref(home === '/guard' ? '/guard' : '/admin');
        }
        if (!access.isOwner && !access.isGuest) {
          if (acceptance?.role === 'owner') {
            setAccessProfile({
              email: devEmail,
              properties: [],
              guestProperties: [],
              staff: null,
              isStaff: false,
              isOwner: true,
              isGuest: false,
            });
            setActiveMenu('потвърждения');
            setLoading(false);
            return;
          }
          setProperties([]);
          setSelectedPropertyId(null);
          setAccessProfile(null);
          if (access.isStaff) {
            router.replace(resolveStaffHome(access));
            return;
          }
          setError(t('account.noAccess'));
          return;
        }

        setAccessProfile(access);
        if (access.isGuest) {
          const { data: guestCtx, error: guestCtxErr } = await supabase.rpc(
            'list_my_guest_access_contexts',
          );
          if (!guestCtxErr && guestCtx) {
            const rows = (guestCtx as Array<Record<string, unknown>>).map((row) => ({
              access_id: String(row.access_id),
              property_id: Number(row.property_id),
              apartment_number: (row.apartment_number as string | null) ?? null,
              relation_type: String(row.relation_type ?? ''),
              valid_from: String(row.valid_from ?? ''),
              valid_until: (row.valid_until as string | null) ?? null,
              email: String(row.email ?? ''),
              permissions: parseGuestPermissions(row.permissions),
            })) as GuestAccessContext[];
            setGuestAccessContexts(rows);
          } else {
            setGuestAccessContexts([]);
          }
        } else {
          setGuestAccessContexts([]);
        }
        const accountProperties = mergeAccountProperties(access);
        setProperties(accountProperties);
        const nextId =
          selectedPropertyId && accountProperties.some((p) => p.id === selectedPropertyId)
            ? selectedPropertyId
            : accountProperties[0].id;
        setSelectedPropertyId(nextId);
        const ids = accountProperties.map((p) => p.id);
        const selected = accountProperties.find((p) => p.id === nextId) ?? accountProperties[0];
        setPetInfo(selected.pet_info ?? '');

        const { data: reqData, error: reqErr } = await supabase
          .from('requests')
          .select('*')
          .in('property_id', ids)
          .order('created_at', { ascending: false });
        if (reqErr) throw reqErr;
        const nextRequests = (reqData as Request[] | null) ?? [];
        setRequests(nextRequests);
        await refreshRequestWorkFinance(nextRequests);

        const { data: annData, error: annErr } = await supabase
          .from('announcements')
          .select('*')
          .order('created_at', { ascending: false });
        if (annErr) throw annErr;
        setAnnouncements(annData ?? []);

        const { data: annReadData, error: annReadErr } = await supabase.rpc(
          'owner_list_my_announcement_reads',
        );
        if (annReadErr) {
          if (!isMissingRelation(annReadErr, 'owner_list_my_announcement_reads')) {
            console.warn('owner_list_my_announcement_reads', annReadErr.message);
          }
          setAnnouncementReadIds(new Set());
        } else {
          setAnnouncementReadIds(
            new Set(
              ((annReadData as Array<{ announcement_id: number }> | null) ?? []).map(
                (r) => r.announcement_id,
              ),
            ),
          );
        }

        const { data: expData, error: expErr } = await supabase
          .from('uk_expenses')
          .select('*')
          .order('expense_date', { ascending: false });
        if (expErr) {
          const msg = expErr.message ?? '';
          if (!msg.includes('uk_expenses') && !msg.includes('schema cache')) throw expErr;
          setUkExpenses([]);
        } else {
          setUkExpenses((expData as UkExpense[]) ?? []);
        }

        const [pollsRes, optRes, voteRes, tallyRes] = await Promise.all([
          supabase.from('polls').select('*').order('created_at', { ascending: false }),
          supabase.from('poll_options').select('*').order('sort_order', { ascending: true }),
          supabase.from('poll_votes').select('*'),
          supabase.rpc('get_poll_tallies'),
        ]);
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
        if (tallyRes.error) {
          const tallyMsg = String(tallyRes.error.message ?? '');
          const softFailTally =
            isMissingRelation(tallyRes.error, 'get_poll_tallies') ||
            /owner or administration required|not allowed|not authorized|permission denied|42501/i.test(
              tallyMsg,
            );
          // Guests cannot read poll tallies; do not banner the cabinet.
          if (!softFailTally) throw tallyRes.error;
          setPollTallies([]);
        } else {
          setPollTallies((tallyRes.data as PollTallyAggregate[]) ?? []);
        }

        if (access.isOwner) {
          const { data: ballotData, error: ballotErr } = await supabase.rpc(
            'owner_poll_ballot_preview',
          );
          if (
            ballotErr &&
            !isMissingRelation(ballotErr, 'owner_poll_ballot_preview') &&
            !/not found|schema cache|42501|permission/i.test(String(ballotErr.message ?? ''))
          ) {
            setPollBallotPreview([]);
          } else {
            setPollBallotPreview(
              ((ballotData as Array<{
                property_id: number;
                registry_people_id: number | null;
                vote_weight: number;
                exclusion_reason: string | null;
              }> | null) ?? []).map((row) => ({
                property_id: Number(row.property_id),
                registry_people_id:
                  row.registry_people_id == null || row.registry_people_id === undefined
                    ? null
                    : Number(row.registry_people_id),
                vote_weight: Number(row.vote_weight ?? 0),
                exclusion_reason: row.exclusion_reason ?? null,
              })),
            );
          }
        } else {
          setPollBallotPreview([]);
        }

        // Guests must not hit owner-only Book transfer RLS (surfaces as common.errNoAccess).
        if (access.isOwner) {
          const { data: trData, error: trErr } = await supabase
            .from('owner_transfers')
            .select('*')
            .in('property_id', ids)
            .order('created_at', { ascending: false });
          if (trErr) {
            if (!isMissingRelation(trErr, 'owner_transfers')) throw trErr;
            setTransfers([]);
          } else {
            setTransfers((trData as OwnerTransfer[]) ?? []);
          }
        } else {
          setTransfers([]);
        }

        const settingsRes = await supabase.rpc('read_building_settings');
        const settingsRow = Array.isArray(settingsRes.data) ? settingsRes.data[0] : settingsRes.data;
        if (settingsRes.error) {
          if (!isMissingRelation(settingsRes.error, 'building_settings')) throw settingsRes.error;
        } else {
          setElectricityMode(parseElectricityMode(settingsRow?.electricity_mode));
          setWaterMode(parseWaterMode(settingsRow?.water_mode));
        }

        try {
          const { data: launchRaw, error: launchErr } = await supabase.rpc(
            'complex_launch_year' as never,
          );
          if (!launchErr) {
            const y = Number(launchRaw);
            setComplexLaunchYear(Number.isFinite(y) && y > 1900 && y < 3000 ? y : null);
          }
        } catch {
          /* optional RPC — year picker falls back without launch bound */
        }

        const supportTariffRes = await supabase.rpc('get_applicable_support_tariff', {
          p_billing_year: sofiaCalendarYear(),
        });
        // Guests/non-owners: RPC returns 42501 "not allowed" — soft-fail, no banner.
        if (supportTariffRes.error) {
          setSupportRate(null);
        } else {
          const row = Array.isArray(supportTariffRes.data) ? supportTariffRes.data[0] : supportTariffRes.data;
          const rate = Number((row as { rate_eur_per_sqm_year?: number } | null)?.rate_eur_per_sqm_year);
          setSupportRate(Number.isFinite(rate) && rate > 0 ? rate : null);
        }

        const modulesRes = await supabase.rpc('get_building_modules_v2');
        if (modulesRes.error) {
          // Fail closed: load error must not enable modules. Book co-owners need
          // is_owner() Book-only so this RPC is allowed (legacy owner_email gate hid nav).
          console.warn('get_building_modules_v2:', modulesRes.error.message ?? modulesRes.error);
          setBuildingModules(emptyBuildingModulesState());
        } else {
          setBuildingModules(
            buildingModulesFromV2Rows(modulesRes.data as BuildingModuleV2Row[] | null).state,
          );
        }
        setBuildingModulesReady(true);

        const softFailTariff = (err: { message?: string; code?: string } | null) => {
          const msg = String(err?.message ?? '');
          return (
            isMissingRelation(err, 'get_applicable_utility_tariff') ||
            isUtilityTariffUnavailableMessage(msg) ||
            /not authorized|permission denied|row-level security|forbidden|42501|PGRST301/i.test(msg)
          );
        };

        const waterTariffRes = await supabase.rpc('get_applicable_utility_tariff', {
          p_tariff_key: 'water',
          p_on_date: null,
        });
        if (waterTariffRes.error) {
          if (!softFailTariff(waterTariffRes.error)) throw waterTariffRes.error;
          setWaterTariff(null);
        } else {
          const row = Array.isArray(waterTariffRes.data) ? waterTariffRes.data[0] : waterTariffRes.data;
          setWaterTariff(
            currentWaterTariffViewFromCore(
              row
                ? {
                    tariff_version_id: String((row as { tariff_version_id?: string }).tariff_version_id ?? ''),
                    valid_from: String((row as { valid_from?: string }).valid_from ?? ''),
                    rates: parseRatesJson((row as { rates?: unknown }).rates),
                  }
                : null,
            ),
          );
        }

        const elTariffRes = await supabase.rpc('get_applicable_utility_tariff', {
          p_tariff_key: 'electricity',
          p_on_date: null,
        });
        if (elTariffRes.error) {
          if (!softFailTariff(elTariffRes.error)) throw elTariffRes.error;
          setElectricityTariff(null);
        } else {
          const row = Array.isArray(elTariffRes.data) ? elTariffRes.data[0] : elTariffRes.data;
          setElectricityTariff(
            currentElectricityTariffViewFromCore(
              row
                ? {
                    tariff_version_id: String((row as { tariff_version_id?: string }).tariff_version_id ?? ''),
                    valid_from: String((row as { valid_from?: string }).valid_from ?? ''),
                    rates: parseRatesJson((row as { rates?: unknown }).rates),
                  }
                : null,
            ),
          );
        }

        const capitalTariffRes = await supabase.rpc('get_applicable_capital_tariff', {
          p_billing_year: sofiaCalendarYear(),
        });
        if (capitalTariffRes.error) {
          setCapitalTariff(null);
        } else {
          const row = Array.isArray(capitalTariffRes.data) ? capitalTariffRes.data[0] : capitalTariffRes.data;
          const r = row as {
            valid_from?: string;
            rate_natural_eur?: number;
            rate_legal_eur?: number;
            amount_eur?: number;
            unit_code?: string;
          } | null;
          setCapitalTariff(
            r
              ? {
                  valid_from: r.valid_from ?? null,
                  rate_natural_eur: Number(r.rate_natural_eur) || null,
                  rate_legal_eur: Number(r.rate_legal_eur) || null,
                  amount_eur: Number(r.amount_eur) || null,
                  unit_code: r.unit_code ?? null,
                }
              : null,
          );
        }

        const internetTariffRes = await supabase.rpc('get_applicable_internet_tariff', {
          p_on_date: null,
        });
        if (internetTariffRes.error) {
          setInternetTariff(null);
        } else {
          const row = Array.isArray(internetTariffRes.data) ? internetTariffRes.data[0] : internetTariffRes.data;
          const rates = parseRatesJson((row as { rates?: unknown } | null)?.rates);
          const month = Number(rates?.package_30 ?? rates?.month ?? rates?.monthly);
          const day = Number(rates?.day_24 ?? rates?.day ?? rates?.daily);
          setInternetTariff(
            row
              ? {
                  valid_from: String((row as { valid_from?: string }).valid_from ?? '') || null,
                  month_rate_eur: Number.isFinite(month) && month > 0 ? month : null,
                  day_rate_eur: Number.isFinite(day) && day > 0 ? day : null,
                }
              : null,
          );
        }

        // Guests do not see finance; skip SF ledger loads so RLS denials do not surface as errors.
        if (access.isGuest) {
          setSupportLedger([]);
          setSupportAssessments([]);
          setSupportAllocations([]);
        } else {
          const ledRes = await supabase
            .from('support_fee_ledger')
            .select('*')
            .in('property_id', ids)
            .order('created_at', { ascending: false })
            .limit(50);
          if (ledRes.error) {
            if (!isMissingRelation(ledRes.error, 'support_fee_ledger')) throw ledRes.error;
            setSupportLedger([]);
          } else {
            setSupportLedger((ledRes.data as SupportFeeEntry[]) ?? []);
          }

          const assRes = await supabase
            .from('support_fee_assessments')
            .select('*')
            .in('property_id', ids)
            .order('billing_year', { ascending: false });
          if (assRes.error) {
            if (!isMissingRelation(assRes.error, 'support_fee_assessments')) throw assRes.error;
            setSupportAssessments([]);
          } else {
            setSupportAssessments((assRes.data as SupportFeeAssessment[]) ?? []);
          }

          const allocRes = await supabase
            .from('support_fee_allocations')
            .select('*')
            .order('created_at', { ascending: true });
          if (allocRes.error) {
            if (!isMissingRelation(allocRes.error, 'support_fee_allocations')) throw allocRes.error;
            setSupportAllocations([]);
          } else {
            setSupportAllocations((allocRes.data as SupportFeeAllocation[]) ?? []);
          }
        }
      } catch (e: any) {
        setError(ownerVisibleError(e, t('err.load'), t));
      } finally {
        if (!redirecting) setLoading(false);
      }
    }
    load();
  }, [devEmail]); // eslint-disable-line react-hooks/exhaustive-deps

  // Platform-core adoption heartbeat (throttled server-side; ignore failures).
  useEffect(() => {
    if (!accessProfile || (!accessProfile.isOwner && !accessProfile.isGuest)) return;
    let cancelled = false;
    const beat = () => {
      void touchUserActivationActivity(supabase).catch(() => {
        /* optional until migration applied */
      });
    };
    beat();
    const ms = USER_ACTIVATION_ACTIVITY_THROTTLE_MINUTES * 60 * 1000;
    const id = window.setInterval(() => {
      if (!cancelled) beat();
    }, ms);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [accessProfile, supabase]);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const nav = parseOwnerNav(url);
      let nextMenu = nav.menu;
      let appliedMenu = false;
      let appliedOther = false;

      const fromFinance = url.searchParams.get('financeTab');
      const financeTabFromUrl =
        fromFinance === 'overview'
        || fromFinance === 'support'
        || fromFinance === 'water'
        || fromFinance === 'electricity'
        || fromFinance === 'capital'
        || fromFinance === 'internet'
        || fromFinance === 'deposit'
        || fromFinance === 'tariffs'
          ? fromFinance
          : null;

      // Deep-link recovery: financeTab alone (no section) opens Finance.
      // Do NOT override an explicit section=overview — leftover financeTab after
      // leaving Finance used to yank the user back when searchParams re-synced.
      if (financeTabFromUrl && !nextMenu && !url.searchParams.get('section')) {
        nextMenu = 'финансы';
      }

      if (nextMenu) {
        setActiveMenu(nextMenu);
        appliedMenu = true;
      }
      if (nav.mgmt) {
        setManagementTab(nav.mgmt);
        appliedOther = true;
        if (!nextMenu) {
          setActiveMenu(nav.mgmt === 'расходы' ? 'работа_ук' : 'ук');
          appliedMenu = true;
        }
      }
      const facilityFromUrl =
        nav.facility ?? parseOwnerFacilityTab(url.searchParams.get('serviceTab'));
      if (facilityFromUrl) {
        setFacilityServiceTab(facilityFromUrl);
        appliedOther = true;
        if (
          !nextMenu ||
          nextMenu === 'охрана' ||
          nextMenu === 'уборка' ||
          nextMenu === 'интернет'
        ) {
          nextMenu = 'услуги';
          setActiveMenu('услуги');
          appliedMenu = true;
        }
      }
      const ukWorkFromUrl =
        nav.ukWork ?? parseOwnerUkWorkTab(url.searchParams.get('ukWorkTab'));
      if (ukWorkFromUrl) {
        setUkWorkTab(ukWorkFromUrl);
        appliedOther = true;
        // Only remaps when section is missing or legacy «бюджет» leaf — never override
        // an explicit other section just because ukWorkTab=documents is still in the URL.
        if (!nextMenu || nextMenu === 'бюджет') {
          nextMenu = 'работа_ук';
          setActiveMenu('работа_ук');
          appliedMenu = true;
        }
      }
      if (financeTabFromUrl) {
        setFinanceTab(financeTabFromUrl);
        appliedOther = true;
      } else if (!searchParams.toString()) {
        const storedFinance = sessionStorage.getItem('amadeus-finance-tab');
        if (
          storedFinance === 'overview'
          || storedFinance === 'support'
          || storedFinance === 'water'
          || storedFinance === 'electricity'
          || storedFinance === 'capital'
          || storedFinance === 'internet'
          || storedFinance === 'deposit'
          || storedFinance === 'tariffs'
        ) {
          setFinanceTab(storedFinance as FinanceTab);
        }
      }
      const fromMeter = url.searchParams.get('meterTab');
      if (fromMeter === 'water' || fromMeter === 'electricity') {
        setMeterTab(fromMeter);
        appliedOther = true;
      } else if (!searchParams.get('meterTab')) {
        const storedMeter = sessionStorage.getItem('amadeus-meter-tab');
        if (storedMeter === 'water' || storedMeter === 'electricity') {
          setMeterTab(storedMeter);
        }
      }
      const pollFromUrl = parseOwnerPollId(url.searchParams.get('poll'));
      if (pollFromUrl != null) {
        setFocusPollId(pollFromUrl);
        setManagementTab(OWNER_ATTENTION_TARGETS.poll_unvoted.mgmtTab!);
        if (!nextMenu || nextMenu === 'опросы' || nextMenu === 'документы') {
          nextMenu = OWNER_ATTENTION_TARGETS.poll_unvoted.menu;
          setActiveMenu(OWNER_ATTENTION_TARGETS.poll_unvoted.menu);
          appliedMenu = true;
        }
        appliedOther = true;
      }
      const docsTabRaw = String(url.searchParams.get('docsTab') ?? '').trim().toLowerCase();
      if (docsTabRaw === 'meetings' || docsTabRaw === 'decisions') {
        setDocsSubTab(docsTabRaw);
        appliedOther = true;
        if (!nextMenu || nextMenu === 'собрания' || nextMenu === 'решения') {
          nextMenu = OWNER_ATTENTION_TARGETS.meeting.menu;
          setActiveMenu(OWNER_ATTENTION_TARGETS.meeting.menu);
          appliedMenu = true;
        }
      }
      // Only suppress the echo-write when URL section already matches the menu we applied.
      // A blanket skip used to drop the next user click (Финансы), leaving section=overview.
      if (appliedMenu) {
        const expected = ownerSectionParam(nextMenu!);
        skipNavPersistRef.current = url.searchParams.get('section') === expected;
      } else if (appliedOther) {
        skipNavPersistRef.current = false;
      }
    } catch {
      /* ignore */
    }
  }, [searchParams]);

  const reloadMeterReadings = useCallback(async (propertyId: number) => {
    if (guestContext) {
      const { data: guestMeters, error: guestErr } = await supabase.rpc('guest_list_meters_for_submit', {
        p_property_id: propertyId,
        p_utility: 'electricity',
      });
      // Guest meter RPC may deny when permissions omit meters — soft-fail, keep empty lists.
      if (guestErr) {
        const msg = String(guestErr.message ?? '');
        if (/not authorized|permission denied|forbidden|42501|P0001/i.test(msg)) {
          setElectricityMeters([]);
          setMeterReadings({
            electricity_day: [],
            electricity_night: [],
            cold_water: [],
          });
          return;
        }
        throw guestErr;
      }
      const list = (Array.isArray(guestMeters) ? guestMeters : []) as Array<{
        meter_id?: string;
        meter_number?: string;
        initial_day_reading?: number | null;
        initial_night_reading?: number | null;
        last_day_value?: number | null;
        last_night_value?: number | null;
      }>;
      const meters: ElectricityMeter[] = list
        .filter((m) => m.meter_id)
        .map((m) => ({
          id: String(m.meter_id),
          property_id: propertyId,
          meter_number: String(m.meter_number ?? ''),
          initial_day_reading: Number(m.initial_day_reading ?? 0),
          initial_night_reading: Number(m.initial_night_reading ?? 0),
          installed_at: new Date().toISOString().slice(0, 10),
          retired_at: null,
          replacement_reason: null,
          assigned_by_email: 'guest',
          created_at: new Date().toISOString(),
        })) as ElectricityMeter[];
      setElectricityMeters(meters);
      const dayRows: MeterReading[] = [];
      const nightRows: MeterReading[] = [];
      for (const m of list) {
        if (!m.meter_id) continue;
        if (m.last_day_value != null) {
          dayRows.push({
            id: `guest-day-${m.meter_id}`,
            property_id: propertyId,
            electricity_meter_id: String(m.meter_id),
            meter_type: 'electricity_day',
            value: Number(m.last_day_value),
            reading_date: new Date().toISOString().slice(0, 10),
            status: 'active',
            created_at: new Date().toISOString(),
            submitted_by: 'guest',
          } as unknown as MeterReading);
        }
        if (m.last_night_value != null) {
          nightRows.push({
            id: `guest-night-${m.meter_id}`,
            property_id: propertyId,
            electricity_meter_id: String(m.meter_id),
            meter_type: 'electricity_night',
            value: Number(m.last_night_value),
            reading_date: new Date().toISOString().slice(0, 10),
            status: 'active',
            created_at: new Date().toISOString(),
            submitted_by: 'guest',
          } as unknown as MeterReading);
        }
      }
      setMeterReadings({
        electricity_day: dayRows,
        electricity_night: nightRows,
        cold_water: [],
      });
      return;
    }

    const [dayRes, nightRes, waterRes, metersRes] = await Promise.all([
      supabase
        .from('meter_readings')
        .select('*')
        .eq('property_id', propertyId)
        .eq('meter_type', 'electricity_day')
        .order('reading_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('meter_readings')
        .select('*')
        .eq('property_id', propertyId)
        .eq('meter_type', 'electricity_night')
        .order('reading_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(40),
      supabase
        .from('meter_readings')
        .select('*')
        .eq('property_id', propertyId)
        .eq('meter_type', 'cold_water')
        .order('reading_date', { ascending: false })
        .limit(2),
      supabase
        .from('electricity_meters')
        .select('*')
        .eq('property_id', propertyId)
        .order('created_at', { ascending: false }),
    ]);
    if (dayRes.error) throw dayRes.error;
    if (nightRes.error) throw nightRes.error;
    if (waterRes.error) throw waterRes.error;
    if (metersRes.error) {
      if (!isMissingRelation(metersRes.error, 'electricity_meters')) throw metersRes.error;
      setElectricityMeters([]);
    } else {
      setElectricityMeters((metersRes.data as ElectricityMeter[]) ?? []);
    }
    setMeterReadings({
      electricity_day: (dayRes.data as MeterReading[]) ?? [],
      electricity_night: (nightRes.data as MeterReading[]) ?? [],
      cold_water: (waterRes.data as MeterReading[]) ?? [],
    });
  }, [supabase, guestContext]);

  useEffect(() => {
    async function loadPropertyScoped() {
      if (!property) return;
      setPetInfo(property.pet_info ?? '');
      setOccupantForm({
        name: property.occupant_name ?? '',
        phone: property.occupant_phone ?? '',
        email: property.occupant_email ?? '',
        until: property.occupant_until ? String(property.occupant_until).slice(0, 10) : '',
      });
      try {
        const { data: guestData, error: guestErr } = await supabase
          .from('apartment_guests')
          .select('*')
          .eq('property_id', property.id)
          .order('created_at', { ascending: true });
        if (guestErr) throw guestErr;
        setGuests((guestData as ApartmentGuest[]) ?? []);

        const petsRes = await supabase
          .from('apartment_pets')
          .select('*')
          .eq('property_id', property.id)
          .order('created_at', { ascending: true });
        if (petsRes.error) {
          if (!isMissingRelation(petsRes.error, 'apartment_pets')) {
            setPetsLoadFailed(true);
            setPets([]);
          } else {
            setPetsLoadFailed(false);
            setPets([]);
          }
        } else {
          setPetsLoadFailed(false);
          setPets((petsRes.data as ApartmentPet[]) ?? []);
        }

        const peopleRes = await supabase
          .from('property_registry_people')
          .select('*')
          .eq('property_id', property.id)
          .order('created_at', { ascending: true });
        if (peopleRes.error) {
          if (!isMissingRelation(peopleRes.error, 'property_registry_people')) throw peopleRes.error;
          setRegistryPeople([]);
        } else {
          setRegistryPeople((peopleRes.data as PropertyRegistryPerson[]) ?? []);
        }

        if (!guestContext) {
          const clarRes = await supabase.rpc('owner_property_book_clarification_status', {
            p_property_id: property.id,
          });
          if (clarRes.error) {
            if (!isMissingRelation(clarRes.error, 'owner_property_book_clarification_status')) {
              console.warn('owner_property_book_clarification_status:', clarRes.error.message);
            }
            setBookClarification(null);
          } else {
            const clar = (clarRes.data ?? {}) as {
              needs_clarification?: boolean;
              owner_can_complete?: boolean;
              owner_issues?: Array<{ code?: string; field?: string }>;
            };
            setBookClarification({
              needsClarification: clar.needs_clarification === true,
              ownerCanComplete: clar.owner_can_complete === true,
              ownerIssues: Array.isArray(clar.owner_issues) ? clar.owner_issues : [],
            });
          }
        } else {
          setBookClarification(null);
        }

        if (!guestContext) {
          const openChangeRes = (await supabase.rpc(
            'owner_get_open_book_card_change' as never,
            { p_property_id: property.id } as never,
          )) as unknown as { data: unknown; error: { message?: string } | null };
          if (openChangeRes.error) {
            if (!isMissingRelation(openChangeRes.error, 'owner_get_open_book_card_change')) {
              console.warn('owner_get_open_book_card_change:', openChangeRes.error.message);
            }
            setBookCardChangePending(false);
          } else {
            setBookCardChangePending(
              openChangeRes.data != null && openChangeRes.data !== 'null',
            );
          }
        } else {
          setBookCardChangePending(false);
        }

        const absenceRes = await supabase
          .from('property_absence_periods')
          .select('*')
          .eq('property_id', property.id)
          .order('from_date', { ascending: false });
        if (absenceRes.error) {
          if (!isMissingRelation(absenceRes.error, 'property_absence_periods')) throw absenceRes.error;
          setAbsences([]);
        } else {
          setAbsences((absenceRes.data as PropertyAbsencePeriod[]) ?? []);
        }

        await reloadMeterReadings(property.id);

        const { data: chatData, error: chatErr } = await supabase
          .from('chat_messages')
          .select('*')
          .eq('property_id', property.id)
          .order('created_at', { ascending: true });
        if (chatErr) throw chatErr;
        const allMsgs = (chatData as ChatMessage[]) ?? [];
        setChatMessages(allMsgs);
        setUnreadChatCount(allMsgs.filter((m) => m.sender === 'uk' && !m.read_by_owner).length);

        if (cleaningEnabled && !guestContext) {
          const { data: unseenCleaning, error: unseenErr } = await supabase.rpc(
            'owner_count_unseen_done_cleaning_orders',
            { p_property_id: property.id },
          );
          if (unseenErr && !isMissingRelation(unseenErr, 'owner_count_unseen_done_cleaning_orders')) {
            setUnseenCleaningDoneCount(0);
          } else {
            setUnseenCleaningDoneCount(Math.max(0, Number(unseenCleaning) || 0));
          }
        } else {
          setUnseenCleaningDoneCount(0);
        }
      } catch (e: any) {
        setError(ownerVisibleError(e, t('err.loadApt'), t));
      }
    }
    loadPropertyScoped();
  }, [property?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    async function loadServiceLock() {
      if (!property?.id || !serviceLockEnabled) {
        if (!cancelled) setServiceLockScopes([]);
        return;
      }
      try {
        const { data, error: rpcErr } = await supabase.rpc('get_property_service_lock', {
          p_property_id: property.id,
        });
        if (cancelled) return;
        if (rpcErr) {
          setServiceLockScopes([]);
          return;
        }
        const lock = firstServiceLock(data as PropertyServiceLockView[] | null);
        setServiceLockScopes(lock.active ? lock.scopes : []);
      } catch {
        if (!cancelled) setServiceLockScopes([]);
      }
    }
    void loadServiceLock();
    // Admin may lock/unlock while the owner keeps the tab open — poll + refresh on focus.
    const intervalId = window.setInterval(() => {
      void loadServiceLock();
    }, 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void loadServiceLock();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [property?.id, serviceLockEnabled, supabase]);

  useEffect(() => {
    if (!buildingModulesReady) return;
    if (!waterEnabled && !electricityEnabled) return;
    if (!waterEnabled && meterTab === 'water') {
      setMeterTab('electricity');
      persistQueryTab('meterTab', 'electricity', 'water', 'amadeus-meter-tab');
    }
    if (!electricityEnabled && meterTab === 'electricity') {
      setMeterTab('water');
      persistQueryTab('meterTab', 'water', 'water', 'amadeus-meter-tab');
    }
  }, [buildingModulesReady, electricityEnabled, waterEnabled, meterTab]);

  useEffect(() => {
    if (!buildingModulesReady) return;
    if (activeMenu === 'счётчики' && !waterEnabled && !electricityEnabled) {
      setActiveMenu('обзор');
    }
  }, [buildingModulesReady, activeMenu, waterEnabled, electricityEnabled]);

  useEffect(() => {
    // Until modules are loaded, emptyBuildingModulesState() reports everything off —
    // do not strip financeTab / rewrite URL during that window.
    if (!buildingModulesReady) return;
    const fallback = (): FinanceTab => 'overview';
    if (!waterEnabled && financeTab === 'water') {
      setFinanceTab(fallback());
      persistQueryTab('financeTab', fallback(), 'overview', 'amadeus-finance-tab');
    }
    if (!electricityEnabled && financeTab === 'electricity') {
      setFinanceTab(fallback());
      persistQueryTab('financeTab', fallback(), 'overview', 'amadeus-finance-tab');
    }
    if (!capitalEnabled && financeTab === 'capital') {
      setFinanceTab(fallback());
      persistQueryTab('financeTab', fallback(), 'overview', 'amadeus-finance-tab');
    }
    if (!internetEnabled && financeTab === 'internet') {
      setFinanceTab(fallback());
      persistQueryTab('financeTab', fallback(), 'overview', 'amadeus-finance-tab');
    }
    if (!supportFeeEnabled && financeTab === 'support') {
      setFinanceTab(fallback());
      persistQueryTab('financeTab', fallback(), 'overview', 'amadeus-finance-tab');
    }
  }, [
    buildingModulesReady,
    waterEnabled,
    electricityEnabled,
    capitalEnabled,
    internetEnabled,
    supportFeeEnabled,
    financeTab,
  ]);

  const [aptTab, setAptTab] = useState<AptTab>('object');
  const [docsSubTab, setDocsSubTab] = useState<'meetings' | 'decisions'>('meetings');
  useEffect(() => {
    setError(null);
    setListingError(null);
  }, [activeMenu]);

  useEffect(() => {
    const allowed = new Set(MENU_ITEMS.map((item) => item.key));
    if (activeMenu === 'жильцы') {
      setActiveMenu('квартира');
      setAptTab('residency');
      return;
    }
    if (
      activeMenu === 'охрана' ||
      activeMenu === 'уборка' ||
      activeMenu === 'интернет'
    ) {
      if (activeMenu === 'охрана' && guestContext && !facilityServicesEnabled) {
        // Guest without facility section — fall through to allow check.
      } else if (
        (activeMenu === 'охрана' && securityEnabled && (!guestContext || guestCanSecurity)) ||
        (activeMenu === 'уборка' && cleaningEnabled && !guestContext) ||
        (activeMenu === 'интернет' && internetEnabled && !guestContext)
      ) {
        setFacilityServiceTab(activeMenu);
        setActiveMenu('услуги');
        return;
      }
    }
    if (activeMenu === 'бюджет') {
      // Budget/expenses live under Работа УК — no separate leaf.
      if (budgetEnabled) setUkWorkTab('budget');
      setActiveMenu('работа_ук');
      return;
    }
    if (activeMenu === 'опросы') {
      if (!guestContext && pollsEnabled && appealsNavEnabled) {
        setManagementTab('опросы');
        setActiveMenu('ук');
        return;
      }
      setActiveMenu(appealsNavEnabled ? 'ук' : 'обзор');
      return;
    }
    // While modules are still loading, finance/meters/services may be absent from MENU_ITEMS
    // even though the URL targets them — do not bounce to Home.
    if (
      !buildingModulesReady
      && (activeMenu === 'финансы' || activeMenu === 'счётчики' || activeMenu === 'услуги')
    ) {
      return;
    }
    // Legacy guest «Документы и информация» → Работа УК / Документы.
    if (guestContext && activeMenu === 'документы') {
      if (guestUkWorkEnabled) {
        setUkWorkTab('documents');
        setActiveMenu('работа_ук');
      } else {
        setActiveMenu('обзор');
      }
      return;
    }
    // RC8+: Meetings/decisions deep-links → «Собрания» (former Documents & info).
    if (activeMenu === 'собрания' || activeMenu === 'решения') {
      if (guestContext || !generalMeetingEnabled) {
        setActiveMenu('обзор');
        return;
      }
      setDocsSubTab(activeMenu === 'решения' ? 'decisions' : 'meetings');
      setActiveMenu(meetingsNavEnabled ? 'документы' : 'обзор');
      return;
    }
    if (!allowed.has(activeMenu)) setActiveMenu('обзор');
  }, [
    MENU_ITEMS,
    activeMenu,
    guestContext,
    meetingsNavEnabled,
    guestUkWorkEnabled,
    generalMeetingEnabled,
    buildingModulesReady,
    facilityServicesEnabled,
    securityEnabled,
    cleaningEnabled,
    internetEnabled,
    guestCanSecurity,
    appealsNavEnabled,
    pollsEnabled,
    budgetEnabled,
  ]);

  useEffect(() => {
    if (!facilityServicesEnabled) return;
    const allowed: OwnerFacilityTab[] = [];
    if (securityEnabled && (!guestContext || guestCanSecurity)) allowed.push('охрана');
    if (cleaningEnabled && !guestContext) allowed.push('уборка');
    if (internetEnabled && !guestContext) allowed.push('интернет');
    if (allowed.length === 0) return;
    if (!allowed.includes(facilityServiceTab)) {
      setFacilityServiceTab(allowed[0]!);
    }
  }, [
    facilityServicesEnabled,
    facilityServiceTab,
    securityEnabled,
    cleaningEnabled,
    internetEnabled,
    guestContext,
    guestCanSecurity,
  ]);

  useEffect(() => {
    // Guests cannot use announcements/polls. Keep a single fallback path so
    // module flags and guest restrictions cannot bounce managementTab forever.
    const announcementsOk = !guestContext && announcementsEnabled;
    const pollsOk = !guestContext && pollsEnabled;
    const reqOk = guestContext ? requestsEnabled && guestCanRequests : requestsEnabled;
    const chatOk = guestContext ? chatEnabled && guestCanChat : chatEnabled;
    const allowed: ManagementTab[] = [];
    if (reqOk) allowed.push('заявки');
    if (announcementsOk) allowed.push('объявления');
    if (chatOk) allowed.push('чат');
    if (pollsOk) allowed.push('опросы');

    if (allowed.includes(managementTab)) return;

    const fallback: ManagementTab = reqOk
      ? 'заявки'
      : announcementsOk
        ? 'объявления'
        : chatOk
          ? 'чат'
          : pollsOk
            ? 'опросы'
            : 'заявки';

    if (managementTab !== fallback) {
      setManagementTab(fallback);
    }
  }, [
    managementTab,
    requestsEnabled,
    announcementsEnabled,
    chatEnabled,
    pollsEnabled,
    guestContext,
    guestCanRequests,
    guestCanChat,
  ]);

  // ===================================================================
  // ЧАТ — ПОЛИНГ
  // ===================================================================
  const loadChatMessages = useCallback(async () => {
    if (!property) return;
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .select('*')
        .eq('property_id', property.id)
        .order('created_at', { ascending: true })
        .limit(500);
      if (error) return;
      const msgs = (data as ChatMessage[]) ?? [];
      const unread = msgs.filter((m) => m.sender === 'uk' && !m.read_by_owner).length;
      // Avoid re-renders (and tab-scroll side effects) when the poll payload is unchanged.
      setChatMessages((prev) => {
        if (
          prev.length === msgs.length &&
          prev.every(
            (m, i) =>
              m.id === msgs[i]?.id &&
              m.read_by_owner === msgs[i]?.read_by_owner &&
              m.message === msgs[i]?.message,
          )
        ) {
          return prev;
        }
        return msgs;
      });
      setUnreadChatCount((prev) => (prev === unread ? prev : unread));
    } catch {}
  }, [property]);

  useEffect(() => {
    if (!property) return;
    loadChatMessages();
    chatPollRef.current = setInterval(loadChatMessages, 5000);
    return () => {
      if (chatPollRef.current) clearInterval(chatPollRef.current);
    };
  }, [property, loadChatMessages]);

  const refreshOwnerRequests = useCallback(async () => {
    if (properties.length === 0) return;
    const ids = properties.map((p) => p.id);
    try {
      const { data, error } = await supabase
        .from('requests')
        .select('*')
        .in('property_id', ids)
        .order('created_at', { ascending: false });
      if (error) return;
      const next = data ?? [];
      setRequests((prev) => {
        if (
          prev.length === next.length &&
          prev.every(
            (r, i) => r.id === next[i]?.id && r.status === next[i]?.status,
          )
        ) {
          return prev;
        }
        return next;
      });
    } catch {
      /* ignore poll errors */
    }
  }, [properties, supabase]);

  useEffect(() => {
    if (properties.length === 0) return;
    void refreshOwnerRequests();
    requestsPollRef.current = setInterval(() => {
      void refreshOwnerRequests();
    }, 8000);
    return () => {
      if (requestsPollRef.current) clearInterval(requestsPollRef.current);
    };
  }, [properties, refreshOwnerRequests]);

  const refreshOwnerTransfers = useCallback(async () => {
    if (!accessProfile?.isOwner || properties.length === 0) return;
    const ids = properties.map((p) => p.id);
    try {
      const { data, error } = await supabase
        .from('owner_transfers')
        .select('*')
        .in('property_id', ids)
        .order('created_at', { ascending: false });
      if (error) {
        if (!isMissingRelation(error, 'owner_transfers')) return;
        setTransfers([]);
        return;
      }
      const next = (data as OwnerTransfer[]) ?? [];
      setTransfers((prev) => {
        if (
          prev.length === next.length &&
          prev.every(
            (tr, i) =>
              tr.id === next[i]?.id &&
              tr.status === next[i]?.status &&
              tr.decided_at === next[i]?.decided_at &&
              tr.cancelled_at === next[i]?.cancelled_at,
          )
        ) {
          return prev;
        }
        return next;
      });
    } catch {
      /* ignore poll errors */
    }
  }, [accessProfile?.isOwner, properties, supabase]);

  useEffect(() => {
    if (!accessProfile?.isOwner || properties.length === 0) return;
    void refreshOwnerTransfers();
    transfersPollRef.current = setInterval(() => {
      void refreshOwnerTransfers();
    }, 12000);
    return () => {
      if (transfersPollRef.current) clearInterval(transfersPollRef.current);
    };
  }, [accessProfile?.isOwner, properties, refreshOwnerTransfers]);

  useEffect(() => {
    if (!inMgmtChat || !property) return;
    void markOwnerMessagesRead(property.id);
  }, [inMgmtChat, property?.id]); // eslint-disable-line

  async function markOwnerMessagesRead(propertyId: number) {
    const { error } = await supabase
      .from('chat_messages')
      .update({ read_by_owner: true })
      .eq('property_id', propertyId)
      .eq('sender', 'uk')
      .eq('read_by_owner', false);
    if (error) return;
    setChatMessages((prev) =>
      prev.map((m) => (m.sender === 'uk' ? { ...m, read_by_owner: true } : m)),
    );
    setUnreadChatCount(0);
  }

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!property) return;
    if (scopeLocked('chat')) {
      setError(t('account.serviceLockBanner'));
      return;
    }
    const msg = chatInput.trim();
    if (!msg && !chatFile) return;
    if (chatFile && chatFile.size > MAX_CHAT_FILE_BYTES) {
      setError(t('account.fileTooBig'));
      return;
    }
    setChatSending(true);
    setError(null);
    try {
      await markOwnerMessagesRead(property.id);
      let photoUrl: string | null = null;
      if (chatFile) {
        const path = chatFilePath(property.id, chatFile.name);
        photoUrl = await uploadPrivateFile(supabase, CHAT_FILES_BUCKET, path, chatFile);
      }
      const payload: Database['public']['Tables']['chat_messages']['Insert'] = {
        property_id: property.id,
        sender: guestContext ? 'guest' : 'owner',
        message: msg,
        read_by_owner: true,
      };
      if (photoUrl) {
        payload.photo_url = photoUrl;
        payload.file_name = chatFile?.name ?? null;
      }
      if (guestContext) {
        let accessId = activeGuestAccess?.access_id ?? null;
        let senderEmail = activeGuestAccess?.email ?? devEmail ?? null;
        if (!accessId) {
          const { data: accessRow, error: accessErr } = await supabase.rpc(
            'get_my_active_guest_access',
            { p_property_id: property.id },
          );
          if (accessErr) throw accessErr;
          accessId = (accessRow as { id: string } | null)?.id ?? null;
          senderEmail =
            (accessRow as { email?: string } | null)?.email ?? senderEmail;
        }
        if (!accessId) {
          throw new Error(t('account.guestModeNoActiveAccess'));
        }
        payload.guest_access_id = accessId;
        payload.sender_email = senderEmail;
      }
      const { data: inserted, error: insertErr } = await supabase
        .from('chat_messages')
        .insert(payload)
        .select('*')
        .single();
      if (insertErr) {
        if (insertErr.message?.includes('photo_url') || insertErr.message?.includes('file_name')) {
          throw new Error(t('err.chatFileSql'));
        }
        throw insertErr;
      }
      const row = inserted as ChatMessage;
      setChatMessages((prev) => [...prev, row]);
      setChatInput('');
      setChatFile(null);
      if (chatFileRef.current) chatFileRef.current.value = '';
      void import('@/lib/email/eventProducers')
        .then(({ notifyTicketNewMessage }) =>
          notifyTicketNewMessage(supabase, {
            propertyId: property.id,
            messageId: row.id,
            sender: guestContext ? 'guest' : 'owner',
            senderEmail: guestContext
              ? (activeGuestAccess?.email ?? devEmail ?? null)
              : (devEmail ?? null),
          })
        )
        .catch(() => undefined);
    } catch (e: any) {
      setError(
        messageForUploadError(e, t('err.uploadType'), t('err.uploadSize')) ??
          toUserFacingMessage(e, t, { fallback: t('err.send') }),
      );
    } finally {
      setChatSending(false);
    }
  }

  // ===================================================================
  // ЖИЛЬЦЫ — ФУНКЦИИ
  // ===================================================================
  async function handleUpdateOccupantKind(kind: OccupantKind) {
    if (!property) return;
    if (scopeLocked('occupancy')) {
      setError(t('account.serviceLockBanner'));
      return;
    }
    setOccupancySaving(true);
    try {
      // Direct UPDATE on properties is denied to authenticated (42501).
      const { data, error: rpcErr } = await supabase.rpc('owner_update_own_occupancy', {
        p_property_id: property.id,
        p_patch: { occupant_kind: kind },
      });
      if (rpcErr) throw rpcErr;
      const savedKind =
        data && typeof data === 'object' && 'occupant_kind' in (data as object)
          ? String((data as { occupant_kind?: string }).occupant_kind ?? kind)
          : kind;
      setProperties((prev) =>
        prev.map((p) =>
          p.id === property.id ? { ...p, occupant_kind: savedKind as OccupantKind } : p,
        ),
      );
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('err.status') }));
    } finally {
      setOccupancySaving(false);
    }
  }

  async function handleClarifyBookContact(patch: {
    email?: string;
    first_name?: string;
    middle_name?: string;
    last_name?: string;
  }) {
    if (!property) throw new Error(t('err.save'));
    if (guestContext) throw new Error(t('account.guestNoBookClarify'));
    const { data, error } = await supabase.rpc('owner_update_own_registry_contact', {
      p_property_id: property.id,
      p_patch: patch,
    });
    if (error) throw error;
    const clar = (data as { clarification?: Record<string, unknown> } | null)?.clarification;
    if (clar) {
      setBookClarification({
        needsClarification: clar.needs_clarification === true,
        ownerCanComplete: clar.owner_can_complete === true,
        ownerIssues: Array.isArray(clar.owner_issues)
          ? (clar.owner_issues as Array<{ code?: string; field?: string }>)
          : [],
      });
    }
    const peopleRes = await supabase
      .from('property_registry_people')
      .select('*')
      .eq('property_id', property.id)
      .order('created_at', { ascending: true });
    if (!peopleRes.error) {
      setRegistryPeople((peopleRes.data as PropertyRegistryPerson[]) ?? []);
    }
  }

  async function handleReportBookChange(
    patchOrMessage: Record<string, string> | string,
    message = '',
  ) {
    if (!property) throw new Error(t('err.save'));
    if (scopeLocked('occupancy')) throw new Error(t('account.serviceLockBanner'));
    const patch =
      typeof patchOrMessage === 'string' ? ({} as Record<string, string>) : patchOrMessage;
    const note = typeof patchOrMessage === 'string' ? patchOrMessage : message;

    const { data: cardData, error: cardErr } = await supabase.rpc(
      'owner_submit_book_card_changes' as never,
      {
        p_property_id: property.id,
        p_patch: patch,
        p_message: note || null,
      } as never,
    );
    if (cardErr) {
      if (!isMissingRelation(cardErr, 'owner_submit_book_card_changes')) {
        const msg = String(cardErr.message ?? '');
        if (/no changes/i.test(msg)) throw new Error(t('book.changeNoDiff'));
        throw cardErr;
      }
      // Fallback for stands without the new RPC: legacy free-text request.
      if (note.trim().length < 8) throw new Error(t('book.changeTooShort'));
      const { error } = await supabase.rpc('submit_property_book_change', {
        p_property_id: property.id,
        p_message: note,
        p_payload: { source: 'owner_apartment', patch },
      });
      if (error) {
        if (isMissingRelation(error, 'submit_property_book_change')) {
          const { error: insertErr } = await supabase.from('requests').insert({
            property_id: property.id,
            subject: t('book.aptTitle', { n: String(property.apartment_number ?? '') }),
            description: note,
            status: 'новая',
            priority: 'средний',
            category: 'книга',
            owner_name: property.owner_name,
            owner_phone: property.owner_phone,
          });
          if (insertErr) throw insertErr;
        } else {
          throw error;
        }
      }
    } else {
      setBookCardChangePending(true);
    }
    const { data: reqData, error: reqErr } = await supabase
      .from('requests')
      .select('*')
      .in('property_id', properties.map((p) => p.id))
      .order('created_at', { ascending: false });
    if (reqErr) throw reqErr;
    const nextRequests = (reqData as Request[] | null) ?? [];
    setRequests(nextRequests);
    await refreshRequestWorkFinance(nextRequests);
  }

  async function handleSaveOccupantDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!property) return;
    setOccupancySaving(true);
    setError(null);
    try {
      const payload = {
        occupant_name: occupantForm.name.trim() || null,
        occupant_phone: occupantForm.phone.trim() || null,
        occupant_email: occupantForm.email.trim() || null,
        occupant_until: occupantForm.until || null,
      };
      const { data, error: rpcErr } = await supabase.rpc('owner_update_own_occupancy', {
        p_property_id: property.id,
        p_patch: payload,
      });
      if (rpcErr) throw rpcErr;
      const saved =
        data && typeof data === 'object'
          ? (data as {
              occupant_name?: string | null;
              occupant_phone?: string | null;
              occupant_email?: string | null;
              occupant_until?: string | null;
            })
          : null;
      const next = {
        occupant_name: saved?.occupant_name ?? payload.occupant_name,
        occupant_phone: saved?.occupant_phone ?? payload.occupant_phone,
        occupant_email: saved?.occupant_email ?? payload.occupant_email,
        occupant_until: saved?.occupant_until ?? payload.occupant_until,
      };
      setProperties((prev) =>
        prev.map((p) => (p.id === property.id ? { ...p, ...next } : p)),
      );
      setOccupantForm({
        name: next.occupant_name ?? '',
        phone: next.occupant_phone ?? '',
        email: next.occupant_email ?? '',
        until: next.occupant_until ? String(next.occupant_until).slice(0, 10) : '',
      });
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { fallback: t('err.save') }));
    } finally {
      setOccupancySaving(false);
    }
  }

  async function handleSaveOccupancy(payload: OccupancySavePayload) {
    if (!property) throw new Error(t('err.status'));
    if (scopeLocked('occupancy')) throw new Error(t('account.serviceLockBanner'));
    setOccupancySaving(true);
    try {
      const prevStatus = property.occupancy_status;
      // Direct UPDATE on properties is denied to authenticated (42501).
      // SECURITY DEFINER RPC checks owns_property before writing residence fields.
      const { data, error: rpcErr } = await supabase.rpc('owner_update_own_occupancy', {
        p_property_id: property.id,
        p_patch: {
          occupancy_status: payload.occupancy_status,
          occupant_kind: payload.occupant_kind,
          occupant_name: payload.occupant_name,
          occupant_phone: payload.occupant_phone,
          occupant_email: payload.occupant_email,
          occupant_from: payload.occupant_from,
          occupant_until: payload.occupant_until,
        },
      });
      if (rpcErr) throw rpcErr;
      const saved =
        data && typeof data === 'object'
          ? (data as {
              occupancy_status?: string | null;
              occupant_kind?: string | null;
              occupant_name?: string | null;
              occupant_phone?: string | null;
              occupant_email?: string | null;
              occupant_from?: string | null;
              occupant_until?: string | null;
            })
          : null;
      const nextStatus = (saved?.occupancy_status ?? payload.occupancy_status) as OccupancyStatus;
      const nextKind = (saved?.occupant_kind ?? payload.occupant_kind) as OccupantKind;
      const nextName = saved?.occupant_name ?? payload.occupant_name;
      const nextPhone = saved?.occupant_phone ?? payload.occupant_phone;
      const nextEmail = saved?.occupant_email ?? payload.occupant_email;
      const nextFrom = saved?.occupant_from ?? payload.occupant_from;
      const nextUntil = saved?.occupant_until ?? payload.occupant_until;
      setProperties((prev) =>
        prev.map((p) =>
          p.id === property.id
            ? {
                ...p,
                occupancy_status: nextStatus,
                occupant_kind: nextKind,
                occupant_name: nextName,
                occupant_phone: nextPhone,
                occupant_email: nextEmail,
                occupant_from: nextFrom,
                occupant_until: nextUntil,
              }
            : p,
        ),
      );
      setOccupantForm({
        name: nextName ?? '',
        phone: nextPhone ?? '',
        email: nextEmail ?? '',
        until: nextUntil ? String(nextUntil).slice(0, 10) : '',
      });
      if (prevStatus !== nextStatus) {
        void import('@/lib/email/eventProducers')
          .then(({ notifyPropertyOwnersEvent }) =>
            notifyPropertyOwnersEvent(supabase, {
              eventKey: 'residence_status_changed',
              propertyId: property.id,
              entityId: `residence:${property.id}:${nextStatus}`,
              payload: {
                occupancy_status: nextStatus,
                previous_status: prevStatus,
              },
            })
          )
          .catch(() => undefined);
      }
    } finally {
      setOccupancySaving(false);
    }
  }

  async function handleUpdateOccupancy(status: OccupancyStatus) {
    await handleSaveOccupancy({
      occupancy_status: status,
      occupant_kind: occupantKind,
      occupant_name: occupantForm.name.trim() || null,
      occupant_phone: occupantForm.phone.trim() || null,
      occupant_email: occupantForm.email.trim() || null,
      occupant_from: property?.occupant_from
        ? String(property.occupant_from).slice(0, 10)
        : null,
      occupant_until: occupantForm.until || null,
    });
  }

  async function handleUpdateListing(next: 'в собственности' | 'на продаже') {
    if (!property) return;
    // Listing status is not occupancy data — block only when the whole cabinet is locked.
    if (serviceLockScopes.includes('all')) {
      setListingError(t('account.serviceLockBanner'));
      return;
    }
    if (listingStatus(property.status) === next) {
      setListingError(null);
      return;
    }
    setListingSaving(true);
    setListingError(null);
    try {
      // Direct UPDATE on properties is denied to authenticated (42501).
      // SECURITY DEFINER RPC checks owns_property before writing status only.
      const { data, error: rpcErr } = await supabase.rpc('owner_update_own_listing_status', {
        p_property_id: property.id,
        p_status: next,
      });
      if (rpcErr) throw rpcErr;
      const saved =
        data && typeof data === 'object' && 'status' in (data as object)
          ? listingStatus(String((data as { status?: string }).status))
          : next;
      setProperties((prev) =>
        prev.map((p) => (p.id === property.id ? { ...p, status: saved } : p)),
      );
      setListingError(null);
    } catch (e: unknown) {
      setListingError(toUserFacingMessage(e, t, { fallback: t('err.listing') }));
    } finally {
      setListingSaving(false);
    }
  }

  async function handleAddGuest(payload: GuestInsertPayload) {
    if (!property) throw new Error(t('err.addGuest'));
    if (scopeLocked('occupancy')) throw new Error(t('account.serviceLockBanner'));
    const fn = payload.first_name.trim();
    const ln = payload.last_name.trim();
    if (!fn || !ln) throw new Error(t('err.addGuest'));
    if (
      !payload.is_permanent &&
      payload.check_in &&
      payload.check_out &&
      payload.check_out < payload.check_in
    ) {
      throw new Error(t('account.guestCheckoutBeforeCheckin'));
    }
    setGuestAdding(true);
    try {
      const row = {
        property_id: property.id,
        first_name: fn,
        last_name: ln,
        birth_year: payload.birth_year,
        is_child: payload.is_child,
        is_permanent: payload.is_permanent,
        check_in: payload.check_in,
        check_out: payload.check_out,
      };
      let { data: inserted, error: insErr } = await supabase
        .from('apartment_guests')
        .insert(row)
        .select('*')
        .single();
      if (insErr && (insErr.message.includes('is_permanent') || insErr.message.includes('schema cache'))) {
        const { is_permanent: _ignored, ...legacy } = row;
        const retry = await supabase.from('apartment_guests').insert(legacy).select('*').single();
        inserted = retry.data;
        insErr = retry.error;
      }
      if (insErr) throw insErr;
      setGuests((prev) => [...prev, inserted as ApartmentGuest]);
    } finally {
      setGuestAdding(false);
    }
  }

  async function handleUpdateGuest(id: number, payload: GuestInsertPayload) {
    if (scopeLocked('occupancy')) {
      setError(t('account.serviceLockBanner'));
      return;
    }
    const fn = payload.first_name.trim();
    const ln = payload.last_name.trim();
    if (!fn || !ln) throw new Error(t('err.updateGuest'));
    setGuestAdding(true);
    try {
      const { data, error } = await supabase.rpc('update_apartment_guest', {
        p_guest_id: id,
        p_first_name: fn,
        p_last_name: ln,
        p_birth_year: payload.birth_year,
        p_is_child: payload.is_child,
        p_is_permanent: payload.is_permanent,
        p_check_in: payload.check_in,
        p_check_out: payload.is_permanent ? null : payload.check_out,
      });
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as ApartmentGuest | null;
      if (!row) throw new Error(t('err.updateGuest'));
      setGuests((prev) => prev.map((g) => (g.id === id ? { ...g, ...row } : g)));
    } finally {
      setGuestAdding(false);
    }
  }

  async function handleRemoveGuest(id: number) {
    if (scopeLocked('occupancy')) {
      setError(t('account.serviceLockBanner'));
      return;
    }
    const { error: delErr } = await supabase.from('apartment_guests').delete().eq('id', id);
    if (delErr) throw delErr;
    setGuests((prev) => prev.filter((g) => g.id !== id));
  }

  async function handleAddPet(payload: PetInsertPayload) {
    if (!property) throw new Error(t('err.save'));
    if (scopeLocked('occupancy')) throw new Error(t('account.serviceLockBanner'));
    setPetSaving(true);
    try {
      const full = {
        property_id: property.id,
        species: payload.species,
        name: payload.name,
        chip_no: payload.chip_no,
        passport_no: payload.passport_no,
        is_taken_to_public_places: payload.is_taken_to_public_places,
      };
      let { data, error } = await supabase.from('apartment_pets').insert(full).select('*').single();
      if (error && (error.message.includes('is_taken_to_public_places') || error.message.includes('schema cache'))) {
        const { is_taken_to_public_places: _ignored, ...legacy } = full;
        const retry = await supabase.from('apartment_pets').insert(legacy).select('*').single();
        data = retry.data;
        error = retry.error;
      }
      if (error) {
        if (error.message.includes('apartment_pets')) throw new Error(t('err.registrySql'));
        throw error;
      }
      setPets((prev) => [...prev, data as ApartmentPet]);
    } finally {
      setPetSaving(false);
    }
  }

  async function handleRemovePet(id: number) {
    if (scopeLocked('occupancy')) {
      setError(t('account.serviceLockBanner'));
      return;
    }
    const { error } = await supabase.from('apartment_pets').delete().eq('id', id);
    if (error) throw error;
    setPets((prev) => prev.filter((p) => p.id !== id));
  }

  async function handleSavePetInfo() {
    if (!property) return;
    if (scopeLocked('occupancy')) {
      setError(t('account.serviceLockBanner'));
      return;
    }
    setOccupancySaving(true);
    try {
      const nextPet = petInfo.trim() || null;
      const { data, error: rpcErr } = await supabase.rpc('owner_update_own_occupancy', {
        p_property_id: property.id,
        p_patch: { pet_info: nextPet },
      });
      if (rpcErr) throw rpcErr;
      const savedPet =
        data && typeof data === 'object' && 'pet_info' in (data as object)
          ? ((data as { pet_info?: string | null }).pet_info ?? nextPet)
          : nextPet;
      setProperties((prev) =>
        prev.map((p) => (p.id === property.id ? { ...p, pet_info: savedPet } : p)),
      );
      setPetInfo(savedPet ?? '');
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('err.save') }));
    } finally {
      setOccupancySaving(false);
    }
  }

  async function handleClearAllGuests() {
    if (!property) return;
    const ok = await confirm({
      title: t('confirm.clearGuests'),
      confirmLabel: t('common.delete'),
      cancelLabel: t('common.cancel'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const { error: delErr } = await supabase
        .from('apartment_guests')
        .delete()
        .eq('property_id', property.id);
      if (delErr) throw delErr;
      setGuests([]);
    } catch (e: any) {
      setError(toUserFacingMessage(e, t, { fallback: t('err.clear') }));
    }
  }

  // ===================================================================
  // ЗАЯВКИ
  // ===================================================================
  async function uploadRequestPhoto(file: File | null) {
    if (!file || !property) return null;
    const path = requestPhotoPath(property.id, file.name);
    return uploadPrivateFile(supabase, REQUEST_PHOTOS_BUCKET, path, file);
  }

  async function markAnnouncementRead(id: number) {
    if (!Number.isFinite(id) || id <= 0) return;
    if (announcementReadIds.has(id)) return;
    setAnnouncementReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    const { error } = await supabase.rpc('owner_mark_announcement_read', {
      p_announcement_id: id,
    });
    if (error) {
      if (!isMissingRelation(error, 'owner_mark_announcement_read')) {
        console.warn('owner_mark_announcement_read', error.message);
      }
      setAnnouncementReadIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!property || !devEmail) return;
    if (scopeLocked('requests')) {
      setError(t('account.serviceLockBanner'));
      return;
    }
    const sub = subject.trim();
    const desc = description.trim();
    if (!sub || !desc) return;
    setCreating(true);
    setError(null);
    try {
      let photoUrl: string | null = null;
      if (photo) photoUrl = await uploadRequestPhoto(photo);

      const requestPayload: Database['public']['Tables']['requests']['Insert'] = {
        property_id: property.id,
        subject: sub,
        description: desc,
        status: 'новая',
        priority,
        category,
        owner_name: guestContext
          ? (activeGuestAccess?.email ?? devEmail ?? property.owner_name)
          : property.owner_name,
        owner_phone: guestContext ? null : property.owner_phone,
        photo_url: photoUrl,
      };
      if (guestContext) {
        requestPayload.created_by_role = 'guest';
        requestPayload.created_by_email = activeGuestAccess?.email ?? devEmail ?? null;
        if (activeGuestAccess?.access_id) {
          requestPayload.guest_access_id = activeGuestAccess.access_id;
        }
      } else {
        requestPayload.created_by_role = 'owner';
        requestPayload.created_by_email = devEmail ?? null;
      }
      const { error: insertErr } = await supabase.from('requests').insert(requestPayload);
      if (insertErr) {
        // Pre-migration DBs lack created_by_* columns — retry owner-shaped insert only.
        if (
          !guestContext &&
          (insertErr.message?.includes('created_by_role') ||
            insertErr.message?.includes('created_by_email'))
        ) {
          const { error: retryErr } = await supabase.from('requests').insert({
            property_id: property.id,
            subject: sub,
            description: desc,
            status: 'новая',
            priority,
            category,
            owner_name: property.owner_name,
            owner_phone: property.owner_phone,
            photo_url: photoUrl,
          });
          if (retryErr) throw retryErr;
        } else {
          throw insertErr;
        }
      }

      const { data: reqData, error: reqErr } = await supabase
        .from('requests')
        .select('*')
        .in('property_id', properties.map((p) => p.id))
        .order('created_at', { ascending: false });
      if (reqErr) throw reqErr;
      const nextRequests = (reqData as Request[] | null) ?? [];
      setRequests(nextRequests);
      await refreshRequestWorkFinance(nextRequests);
      setSubject('');
      setDescription('');
      setCategory('другое');
      setPriority('средний');
      setPhoto(null);
      setShowRequestForm(false);
    } catch (e: any) {
      setError(
        messageForUploadError(e, t('err.uploadType'), t('err.uploadSize')) ??
          toUserFacingMessage(e, t, { fallback: t('err.createRequest') }),
      );
    } finally {
      setCreating(false);
    }
  }

  function persistSearchParam(param: string, value: string | null) {
    try {
      const url = new URL(window.location.href);
      if (!value) url.searchParams.delete(param);
      else url.searchParams.set(param, value);
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      /* ignore */
    }
  }

  function persistQueryTab(
    param: 'financeTab' | 'meterTab' | 'serviceTab' | 'ukWorkTab',
    value: string,
    defaultValue: string,
    storageKey: string,
  ) {
    try {
      sessionStorage.setItem(storageKey, value);
      persistSearchParam(param, value === defaultValue ? null : value);
    } catch {
      persistSearchParam(param, value === defaultValue ? null : value);
    }
  }

  useEffect(() => {
    const expectedSection = ownerSectionParam(activeMenu);
    if (skipNavPersistRef.current) {
      skipNavPersistRef.current = false;
      try {
        const url = new URL(window.location.href);
        // If URL already matches, this was an echo from searchParams sync — skip write.
        // If it does not match, the user changed the menu after sync; write section now.
        if (url.searchParams.get('section') === expectedSection) {
          persistSearchParam('tab', activeMenu === 'ук' ? ownerMgmtParam(managementTab) : null);
          if (activeMenu === 'услуги') {
            persistSearchParam('serviceTab', ownerFacilityParam(facilityServiceTab));
          } else {
            persistSearchParam('serviceTab', null);
          }
          if (activeMenu === 'работа_ук') {
            const defaultUk: OwnerUkWorkTab = guestContext ? 'documents' : 'expenses';
            persistSearchParam(
              'ukWorkTab',
              ukWorkTab === defaultUk ? null : ownerUkWorkParam(ukWorkTab),
            );
          } else {
            persistSearchParam('ukWorkTab', null);
          }
          if (activeMenu !== 'финансы') persistSearchParam('financeTab', null);
          if (activeMenu !== 'счётчики') persistSearchParam('meterTab', null);
          if (activeMenu !== 'ук') persistSearchParam('poll', null);
          if (activeMenu !== 'документы') persistSearchParam('docsTab', null);
          return;
        }
      } catch {
        /* fall through and persist */
      }
    }
    persistSearchParam('section', expectedSection);
    persistSearchParam('tab', activeMenu === 'ук' ? ownerMgmtParam(managementTab) : null);
    if (activeMenu === 'услуги') {
      persistSearchParam('serviceTab', ownerFacilityParam(facilityServiceTab));
    } else {
      persistSearchParam('serviceTab', null);
    }
    if (activeMenu === 'работа_ук') {
      const defaultUk: OwnerUkWorkTab = guestContext ? 'documents' : 'expenses';
      persistSearchParam(
        'ukWorkTab',
        ukWorkTab === defaultUk ? null : ownerUkWorkParam(ukWorkTab),
      );
    } else {
      persistSearchParam('ukWorkTab', null);
    }
    // Drop section-scoped params when leaving — prevents URL sync from yanking
    // the user back to Finance / UK work / polls after they opened another menu.
    if (activeMenu !== 'финансы') persistSearchParam('financeTab', null);
    if (activeMenu !== 'счётчики') persistSearchParam('meterTab', null);
    if (activeMenu !== 'ук') persistSearchParam('poll', null);
    if (activeMenu !== 'документы') persistSearchParam('docsTab', null);
  }, [activeMenu, managementTab, facilityServiceTab, ukWorkTab, guestContext]);

  function selectCommTab(tab: OwnerCommTab, opts?: { pollId?: number | null }) {
    const reqOk = guestContext ? requestsEnabled && guestCanRequests : requestsEnabled;
    const annOk = !guestContext && announcementsEnabled;
    const chatOk = guestContext ? chatEnabled && guestCanChat : chatEnabled;
    const pollsOk = !guestContext && pollsEnabled;
    let next: OwnerCommTab = tab;
    if (tab === 'заявки' && !reqOk) {
      next = annOk ? 'объявления' : chatOk ? 'чат' : pollsOk ? 'опросы' : 'заявки';
    } else if (tab === 'объявления' && !annOk) {
      next = reqOk ? 'заявки' : chatOk ? 'чат' : pollsOk ? 'опросы' : 'объявления';
    } else if (tab === 'чат' && !chatOk) {
      next = reqOk ? 'заявки' : annOk ? 'объявления' : pollsOk ? 'опросы' : 'чат';
    } else if (tab === 'опросы' && !pollsOk) {
      next = reqOk ? 'заявки' : annOk ? 'объявления' : chatOk ? 'чат' : 'опросы';
    }
    const main =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-workplace-work-area="true"]') as HTMLElement | null)
        : null;
    const keepScroll = activeMenu === 'ук' ? main?.scrollTop ?? null : null;
    setManagementTab(next);
    setActiveMenu('ук');
    if (opts && 'pollId' in opts) {
      setFocusPollId(opts.pollId ?? null);
      persistSearchParam('poll', opts.pollId != null ? String(opts.pollId) : null);
    } else if (next !== 'опросы') {
      setFocusPollId(null);
      persistSearchParam('poll', null);
    }
    persistSearchParam('section', ownerSectionParam('ук'));
    const defaultTab: OwnerCommTab = reqOk
      ? 'заявки'
      : annOk
        ? 'объявления'
        : chatOk
          ? 'чат'
          : 'опросы';
    persistSearchParam('tab', ownerMgmtParam(next) === ownerMgmtParam(defaultTab) ? null : ownerMgmtParam(next));
    if (keepScroll != null && main) {
      requestAnimationFrame(() => {
        main.scrollTop = keepScroll;
      });
    }
  }

  function openPollsAttention(pollId?: number) {
    selectCommTab(OWNER_ATTENTION_TARGETS.poll_unvoted.mgmtTab!, {
      pollId: pollId ?? null,
    });
  }

  function selectFacilityServiceTab(tab: OwnerFacilityTab) {
    let next = tab;
    const canSecurity = securityEnabled && (!guestContext || guestCanSecurity);
    const canCleaning = cleaningEnabled && !guestContext;
    const canInternet = internetEnabled && !guestContext;
    if (tab === 'охрана' && !canSecurity) {
      next = canCleaning ? 'уборка' : canInternet ? 'интернет' : 'охрана';
    }
    if (tab === 'уборка' && !canCleaning) {
      next = canSecurity ? 'охрана' : canInternet ? 'интернет' : 'уборка';
    }
    if (tab === 'интернет' && !canInternet) {
      next = canSecurity ? 'охрана' : canCleaning ? 'уборка' : 'интернет';
    }
    const main =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-workplace-work-area="true"]') as HTMLElement | null)
        : null;
    const keepScroll = activeMenu === 'услуги' ? main?.scrollTop ?? null : null;
    setFacilityServiceTab(next);
    setActiveMenu('услуги');
    persistSearchParam('section', 'services');
    const defaultTab: OwnerFacilityTab = canSecurity
      ? 'охрана'
      : canCleaning
        ? 'уборка'
        : 'интернет';
    persistQueryTab('serviceTab', ownerFacilityParam(next), ownerFacilityParam(defaultTab), 'amadeus-service-tab');
    if (keepScroll != null && main) {
      requestAnimationFrame(() => {
        main.scrollTop = keepScroll;
      });
    }
  }

  function selectUkWorkTab(tab: OwnerUkWorkTab) {
    let next = tab;
    if (guestContext) {
      next = buildingDocumentsEnabled && guestCanDocs ? 'documents' : 'expenses';
    } else if (tab === 'documents' && !buildingDocumentsEnabled) {
      next = 'expenses';
    } else if ((tab === 'budget' || tab === 'execution') && !budgetEnabled) {
      next = 'expenses';
    }
    const main =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-workplace-work-area="true"]') as HTMLElement | null)
        : null;
    const keepScroll = activeMenu === 'работа_ук' ? main?.scrollTop ?? null : null;
    setUkWorkTab(next);
    setActiveMenu('работа_ук');
    persistSearchParam('section', 'uk-work');
    const defaultUk: OwnerUkWorkTab = guestContext ? 'documents' : 'expenses';
    persistQueryTab(
      'ukWorkTab',
      ownerUkWorkParam(next),
      ownerUkWorkParam(defaultUk),
      'amadeus-uk-work-tab',
    );
    if (keepScroll != null && main) {
      requestAnimationFrame(() => {
        main.scrollTop = keepScroll;
      });
    }
  }

  function selectFinanceTab(tab: FinanceTab) {
    let next = tab;
    const fallback = (): FinanceTab => 'overview';
    if (tab === 'water' && !waterEnabled) next = fallback();
    if (tab === 'electricity' && !electricityEnabled) next = fallback();
    if (tab === 'capital' && !capitalEnabled) next = fallback();
    if (tab === 'internet' && !internetEnabled) next = fallback();
    if (tab === 'support' && !supportFeeEnabled) next = fallback();
    // When already on Finance, keep the work-area scroll so the tab bar does not jump.
    const main =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-workplace-work-area="true"]') as HTMLElement | null)
        : null;
    const keepScroll = activeMenu === 'финансы' ? main?.scrollTop ?? null : null;
    setFinanceTab(next);
    // Keep the owner on Finance whenever a finance sub-tab is chosen (URL + menu).
    setActiveMenu('финансы');
    persistSearchParam('section', 'finance');
    persistQueryTab('financeTab', next, 'overview', 'amadeus-finance-tab');
    if (keepScroll != null && main) {
      requestAnimationFrame(() => {
        main.scrollTop = keepScroll;
      });
    }
  }

  function selectMeterTab(tab: MeterTab) {
    let next = tab;
    if (tab === 'electricity' && !electricityEnabled) next = waterEnabled ? 'water' : 'electricity';
    if (tab === 'water' && !waterEnabled) next = electricityEnabled ? 'electricity' : 'water';
    const main =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-workplace-work-area="true"]') as HTMLElement | null)
        : null;
    const keepScroll = activeMenu === 'счётчики' ? main?.scrollTop ?? null : null;
    setMeterTab(next);
    persistQueryTab('meterTab', next, waterEnabled ? 'water' : 'electricity', 'amadeus-meter-tab');
    if (keepScroll != null && main) {
      requestAnimationFrame(() => {
        main.scrollTop = keepScroll;
      });
    }
  }

  function selectAptTab(next: AptTab) {
    // Keep work-area scroll so the shared apartment tab bar does not jump.
    const main =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-workplace-work-area="true"]') as HTMLElement | null)
        : null;
    const keepScroll = activeMenu === 'квартира' ? main?.scrollTop ?? null : null;
    setAptTab(next);
    if (keepScroll != null && main) {
      requestAnimationFrame(() => {
        main.scrollTop = keepScroll;
      });
    }
  }

  function openFinanceFromOverview(tab: FinanceTab) {
    selectFinanceTab(tab);
    setActiveMenu('финансы');
  }

  function openMetersFromOverview(tab: MeterTab) {
    selectMeterTab(tab);
    setActiveMenu('счётчики');
  }

  async function refreshPolls() {
    const [pollsRes, optRes, voteRes, tallyRes] = await Promise.all([
      supabase.from('polls').select('*').order('created_at', { ascending: false }),
      supabase.from('poll_options').select('*').order('sort_order', { ascending: true }),
      supabase.from('poll_votes').select('*'),
      supabase.rpc('get_poll_tallies'),
    ]);
    if (!pollsRes.error) setPolls((pollsRes.data as Poll[]) ?? []);
    if (!optRes.error) setPollOptions((optRes.data as PollOption[]) ?? []);
    if (!voteRes.error) setPollVotes((voteRes.data as PollVote[]) ?? []);
    if (!tallyRes.error) setPollTallies((tallyRes.data as PollTallyAggregate[]) ?? []);
  }

  async function handleVote(poll: Poll, optionId: number) {
    if (!property?.id) return;
    if (scopeLocked('polls')) {
      setError(t('account.serviceLockBanner'));
      return;
    }
    if (!isPollAcceptingVotes(poll)) return;
    const party: OwnerPollBallotParty = {
      property_id: property.id,
      registry_people_id: selectedPollBallot?.registry_people_id ?? null,
    };
    // One ballot per co-owner party on this apartment (not “first vote wins”).
    if (ownerHasVotedOnPoll(pollVotes, poll.id, party)) return;
    setVotingPollId(poll.id);
    setError(null);
    try {
      const { error } = await supabase.rpc('cast_poll_vote', {
        p_poll_id: poll.id,
        p_option_id: optionId,
        p_property_id: property.id,
      });
      if (error) throw error;
      // Refresh votes so overview attention / unanswered counts drop immediately.
      // Owner SELECT on poll_votes is required; also merge locally if the round-trip lags.
      await refreshPolls();
      setPollVotes((prev) => {
        if (findOwnerPollVote(prev, poll.id, party)) return prev;
        const now = new Date().toISOString();
        return [
          ...prev,
          {
            id: -1 * (poll.id * 1000 + property.id),
            created_at: now,
            poll_id: poll.id,
            option_id: optionId,
            property_id: property.id,
            registry_people_id: party.registry_people_id,
            weight: null,
          },
        ];
      });
    } catch (e: unknown) {
      const probe = toUserFacingMessage(e, t, { fallback: t('err.vote') });
      const parts =
        e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string'
          ? (e as { message: string }).message.toLowerCase()
          : '';
      if (
        parts.includes('already voted') ||
        parts.includes('duplicate key') ||
        parts.includes('poll_votes_poll_id_property_id') ||
        parts.includes('poll_votes_poll_party')
      ) {
        setError(t('err.voteAlready'));
        await refreshPolls();
      } else {
        setError(probe);
      }
    } finally {
      setVotingPollId(null);
    }
  }

  // ===================================================================
  // MEMO
  // ===================================================================
  /** Apartment area summary only — not poll weight. */
  const myAreaSqm = useMemo(
    () => properties.reduce((sum, p) => sum + (Number(p.area_sqm ?? 0) > 0 ? Number(p.area_sqm) : 0), 0),
    [properties],
  );
  const selectedPollBallot = useMemo(() => {
    if (!property?.id) return null;
    return pollBallotPreview.find((row) => row.property_id === property.id) ?? null;
  }, [pollBallotPreview, property?.id]);
  const votingParty = useMemo((): OwnerPollBallotParty | null => {
    if (!property?.id) return null;
    return {
      property_id: property.id,
      registry_people_id: selectedPollBallot?.registry_people_id ?? null,
    };
  }, [property?.id, selectedPollBallot?.registry_people_id]);
  const myPollVoteWeight = useMemo(
    () => accountPollVoteWeight(selectedPollBallot ? [selectedPollBallot.vote_weight] : []),
    [selectedPollBallot],
  );
  const pollVoteExclusion = useMemo(() => {
    if (!selectedPollBallot) return { excluded: false, reason: null as string | null };
    if (selectedPollBallot.exclusion_reason || !(Number(selectedPollBallot.vote_weight) > 0)) {
      return {
        excluded: true,
        reason: selectedPollBallot.exclusion_reason ?? 'missing_apartment_ideal_parts',
      };
    }
    return { excluded: false, reason: null as string | null };
  }, [selectedPollBallot]);

  const publishedUkExpenses = useMemo(
    () => ukExpenses.filter(isExpensePublished),
    [ukExpenses]
  );
  const ukExpensesTotal = useMemo(
    () => publishedUkExpenses.reduce((sum, e) => sum + Number(e.amount ?? 0), 0),
    [publishedUkExpenses]
  );

  const unansweredPollsCount = useMemo(() => {
    // Count polls where this owner (party) still needs to vote on the selected apartment.
    if (!votingParty) return 0;
    return polls.filter((p) => {
      if (!isPollAcceptingVotes(p)) return false;
      return !ownerHasVotedOnPoll(pollVotes, p.id, votingParty);
    }).length;
  }, [polls, pollVotes, votingParty]);

  const currentCalendarYear = new Date().getFullYear();
  /** Years from complex launch through the current calendar year (no future years). */
  const expenseYears = useMemo(() => {
    let start = complexLaunchYear;
    if (start == null || !Number.isFinite(start) || start > currentCalendarYear) {
      let earliest: number | null = null;
      for (const e of publishedUkExpenses) {
        const y = expenseYearOf(e.expense_date);
        if (!y || y > currentCalendarYear) continue;
        if (earliest == null || y < earliest) earliest = y;
      }
      start = earliest ?? currentCalendarYear;
    }
    const years: number[] = [];
    for (let y = currentCalendarYear; y >= start; y -= 1) years.push(y);
    return years;
  }, [complexLaunchYear, currentCalendarYear, publishedUkExpenses]);

  useEffect(() => {
    if (!expenseYears.includes(expenseYearFilter)) {
      setExpenseYearFilter(currentCalendarYear);
    }
  }, [expenseYears, expenseYearFilter, currentCalendarYear]);

  const expensesByYear = useMemo(() => {
    const map = new Map<number, { items: UkExpense[]; total: number }>();
    for (const e of publishedUkExpenses) {
      const y = expenseYearOf(e.expense_date);
      if (!y) continue;
      const cur = map.get(y) ?? { items: [], total: 0 };
      cur.items.push(e);
      cur.total += Number(e.amount ?? 0);
      map.set(y, cur);
    }
    return map;
  }, [publishedUkExpenses]);

  const occupancyStatus = (property?.occupancy_status ?? 'owner') as OccupancyStatus;
  const occupantKind = normalizeOccupantKind(property?.occupant_kind);
  const currentListing = listingStatus(property?.status);
  const pendingTransfer = useMemo(
    () =>
      property
        ? transfers.find((t) => t.property_id === property.id && t.status === 'ожидает')
        : undefined,
    [transfers, property]
  );
  const cabinetOwnerName = useMemo(
    () => (property ? sessionOwnerDisplayName(registryPeople, devEmail) : null),
    [property, registryPeople, devEmail],
  );
  const electricityHistory = useMemo(
    () => pairElectricityReadings([...meterReadings.electricity_day, ...meterReadings.electricity_night], electricityMeters),
    [meterReadings.electricity_day, meterReadings.electricity_night, electricityMeters],
  );
  const activeElMeter = useMemo(() => activeElectricityMeter(electricityMeters), [electricityMeters]);
  const latestElectric = useMemo(
    () => electricityActiveMeterReadings(electricityHistory, activeElMeter),
    [electricityHistory, activeElMeter],
  );

  // ===================================================================
  // ВСПОМОГАТЕЛЬНАЯ ФУНКЦИЯ ДЛЯ СЧЁТЧИКА
  // ===================================================================
  function renderMeterBlock(label: string, unit: string, readings: MeterReading[]) {
    const current = readings[0] ?? null;
    const previous = readings[1] ?? null;
    const consumption = current && previous ? current.value - previous.value : null;

    return (
      <div className="rounded-xl border border-border bg-surface p-4">
        <div className="text-sm text-secondary">{label}</div>
        <div className="mt-3 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-sm text-secondary">{t('account.currentReading')}</span>
            <span className="text-2xl font-semibold text-accent">
              {current ? current.value : '—'} {unit}
            </span>
          </div>
          {previous && (
            <div className="flex items-center justify-between text-sm text-muted">
              <span>{t('account.previousReading')}</span>
              <span>{previous.value} {unit}</span>
            </div>
          )}
          {consumption !== null && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-secondary">{t('account.consumption')}</span>
              <span className="text-warning font-medium">{consumption.toFixed(2)} {unit}</span>
            </div>
          )}
          {current && (
            <div className="text-xs text-muted mt-1">
              {t('account.fromDate', { d: formatOwnerDate(current.reading_date, dateLocale) })}
            </div>
          )}
          {previous && (
            <div className="text-xs text-muted">
              {t('account.prevDate', { d: formatOwnerDate(previous.reading_date, dateLocale) })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ===================================================================
  // КОНТЕНТ ПО СЕКЦИЯМ
  // ===================================================================
  function renderContent() {
    switch (activeMenu) {
      case 'обзор': {
        const openRequestsCount = requests.filter(
          (r) => r.property_id === property?.id && isOpenOwnerRequest(r.status),
        ).length;
        return (
          <OwnerOverview
            supabase={supabase}
            property={property!}
            waterEnabled={waterEnabled}
            electricityEnabled={electricityEnabled}
            capitalEnabled={capitalEnabled}
            internetEnabled={internetEnabled}
            supportFeeEnabled={supportFeeEnabled}
            pollsEnabled={pollsEnabled}
            announcementsEnabled={
              guestContext ? announcementsEnabled && guestCanAnnounce : announcementsEnabled
            }
            requestsEnabled={requestsEnabled}
            chatEnabled={chatEnabled}
            supportDebt={
              property
                ? displaySupportOutstanding({
                    assessmentsLoaded: true,
                    assessments: supportAssessments,
                    propertyId: property.id,
                    portalDebt: property.debt,
                  })
                : 0
            }
            supportOver={supportOverpayment(property?.overpayment)}
            supportAssessment={supportAssessments.find((a) => a.property_id === property?.id) ?? null}
            occupancyStatus={occupancyStatus}
            polls={polls}
            pollVotes={pollVotes}
            votingParty={votingParty}
            announcements={announcements}
            announcementReadIds={announcementReadIds}
            openRequestsCount={openRequestsCount}
            unreadChatCount={unreadChatCount}
            electricMeter={activeElMeter ?? null}
            onOpenFinance={openFinanceFromOverview}
            onOpenMeters={openMetersFromOverview}
            onOpenPolls={openPollsAttention}
            onOpenAnnouncements={() => selectCommTab('объявления')}
            onOpenRequests={() => selectCommTab('заявки')}
            onOpenChat={() => selectCommTab('чат')}
            guestLimited={guestContext}
            guestRelationLabel={guestRelationLabel}
          />
        );
      }
      // ===========================================================
      // КВАРТИРА
      // ===========================================================
      case 'квартира': {
        const bookRequestOpen =
          bookCardChangePending ||
          requests.some(
            (r) =>
              r.property_id === property?.id &&
              r.category === 'книга' &&
              r.status !== 'выполнена' &&
              r.status !== 'отклонена',
          );
        const occupancyShared = {
          apartmentNumber: String(property?.apartment_number ?? ''),
          propertyId: property?.id ?? null,
          occupancyStatus,
          occupantKind,
          occupantName: property?.occupant_name ?? null,
          occupantPhone: property?.occupant_phone ?? null,
          occupantEmail: property?.occupant_email ?? null,
          occupantUntil: property?.occupant_until
            ? String(property.occupant_until).slice(0, 10)
            : null,
          occupantFrom: property?.occupant_from
            ? String(property.occupant_from).slice(0, 10)
            : null,
          ownerName: property?.owner_name ?? null,
          ownerEmail: property?.owner_email ?? null,
          sessionEmail: devEmail,
          registryPeople,
          bookRequestOpen,
          guests,
          pets,
          occupancySaving,
          guestAdding,
          petSaving,
          petsLoadFailed,
          onSaveStatus: handleSaveOccupancy,
          onAddGuest: handleAddGuest,
          onUpdateGuest: handleUpdateGuest,
          onRemoveGuest: handleRemoveGuest,
          onAddPet: handleAddPet,
          onRemovePet: handleRemovePet,
          onReportChange: handleReportBookChange,
        };
        return (
          <OwnerWorkPanel
            tabs={
              <PillTabs
                aria-label={t('account.apt')}
                items={[
                  { id: 'object' as const, label: t('book.tabObject') },
                  { id: 'people' as const, label: t('book.tabOwners') },
                  { id: 'residency' as const, label: t('book.tabResidency') },
                  { id: 'animals' as const, label: t('book.tabAnimals') },
                  { id: 'guests' as const, label: t('book.tabGuestAccess') },
                  { id: 'transfer' as const, label: t('book.tabOwnerChange') },
                ]}
                value={aptTab}
                onChange={selectAptTab}
              />
            }
          >
            <OwnerApartment
              property={property!}
              occupancyStatus={occupancyStatus}
              guests={guests}
              pets={pets}
              people={registryPeople}
              absences={absences}
              sessionEmail={devEmail}
              bookRequestOpen={bookRequestOpen}
              clarification={guestContext ? null : bookClarification}
              tab={aptTab}
              onReportChange={handleReportBookChange}
              onClarifyContact={guestContext ? undefined : handleClarifyBookContact}
              listingSaving={listingSaving}
              listingError={listingError}
              onUpdateListing={handleUpdateListing}
              residencyPanel={<OwnerOccupancy {...occupancyShared} mode="residency" />}
              animalsPanel={<OwnerOccupancy {...occupancyShared} mode="pets" />}
              guestsPanel={
                guestModeEnabled && property && !guestContext ? (
                  <OwnerGuestMode
                    supabase={supabase}
                    propertyId={property.id}
                    apartmentLabel={formatOwnerApartmentContext(property, t)}
                    buildingModules={buildingModules}
                  />
                ) : (
                  <p className="text-sm text-secondary">{t('account.guestModeEmpty')}</p>
                )
              }
              transferPanel={
                property && !guestContext ? (
                  <OwnerOwnershipPanel
                    supabase={supabase}
                    propertyId={property.id}
                    idealPartsPercent={Number(property.ideal_parts_percent ?? 0)}
                    transfers={transfers}
                    pendingTransfer={pendingTransfer ?? null}
                    sessionEmail={devEmail}
                    scopeLocked={scopeLocked('occupancy')}
                    showExtracts={false}
                    onTransfersChanged={(rows) => {
                      setTransfers((prev) => {
                        const others = prev.filter((tr) => tr.property_id !== property.id);
                        return [...rows, ...others].sort(
                          (a, b) =>
                            new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
                        );
                      });
                    }}
                    onError={setError}
                  />
                ) : (
                  <p className="text-sm text-secondary">{t('account.ownerTransferHint')}</p>
                )
              }
            />
          </OwnerWorkPanel>
        );
      }


      case 'жильцы':
        // Deep-link alias → квартира/occupancy (handled by menu effect).
        return null;

      case 'интернет':
      case 'уборка':
      case 'бюджет':
      case 'охрана':
        // Deep-link aliases → услуги / ук (handled by menu effect).
        return null;

      case 'собрания':
      case 'решения':
        // Deep-link aliases → документы (handled by menu effect).
        return null;

      case 'финансы': {
        const totalDebt = property
          ? displaySupportOutstanding({
              assessmentsLoaded: true,
              assessments: supportAssessments,
              propertyId: property.id,
              portalDebt: property.debt,
            })
          : 0;
        const totalOver = supportOverpayment(property?.overpayment);
        const propertyLedger = property
          ? supportLedger.filter((row) => row.property_id === property.id)
          : supportLedger;
        const resolvedFinanceTab: FinanceTab =
          (financeTab === 'support' && !supportFeeEnabled)
          || (financeTab === 'water' && !waterEnabled)
          || (financeTab === 'electricity' && !electricityEnabled)
          || (financeTab === 'capital' && !capitalEnabled)
          || (financeTab === 'internet' && !internetEnabled)
            ? 'overview'
            : financeTab;
        const moduleFinanceTab =
          resolvedFinanceTab === 'water'
          || resolvedFinanceTab === 'electricity'
          || resolvedFinanceTab === 'capital'
          || resolvedFinanceTab === 'internet';
        return (
          <OwnerWorkPanel
            tabs={
              <PillTabs
                aria-label={t('account.finance')}
                items={[
                  { id: 'overview' as const, label: t('account.financeTabOverview') },
                  ...(supportFeeEnabled ? [{ id: 'support' as const, label: t('account.financeTabSupport') }] : []),
                  ...(waterEnabled ? [{ id: 'water' as const, label: t('account.financeTabWater') }] : []),
                  ...(electricityEnabled ? [{ id: 'electricity' as const, label: t('account.financeTabElectricity') }] : []),
                  ...(capitalEnabled ? [{ id: 'capital' as const, label: t('account.financeTabCapital') }] : []),
                  ...(internetEnabled ? [{ id: 'internet' as const, label: t('account.financeTabInternet') }] : []),
                  { id: 'deposit' as const, label: t('account.financeTabDeposit') },
                  { id: 'tariffs' as const, label: t('account.financeTabTariffs') },
                ]}
                value={resolvedFinanceTab}
                onChange={selectFinanceTab}
              />
            }
          >
            <div className="space-y-4">
            {properties.length > 1 ? (
              <p className="text-sm text-secondary">
                {t('account.summaryApts', { count: properties.length, area: myAreaSqm.toFixed(1) })}
              </p>
            ) : null}

            {resolvedFinanceTab === 'overview' && property ? (
              <OwnerFinanceOverview
                supabase={supabase}
                propertyId={property.id}
                supportDebt={totalDebt}
                supportOver={totalOver}
                supportFeeEnabled={supportFeeEnabled}
                waterEnabled={waterEnabled}
                electricityEnabled={electricityEnabled}
                capitalEnabled={capitalEnabled}
                internetEnabled={internetEnabled}
                onOpenTab={(tab) => selectFinanceTab(tab)}
              />
            ) : null}

            {resolvedFinanceTab === 'tariffs' ? (
              <OwnerFinanceTariffs
                supportFeeEnabled={supportFeeEnabled}
                waterEnabled={waterEnabled}
                electricityEnabled={electricityEnabled}
                capitalEnabled={capitalEnabled}
                internetEnabled={internetEnabled}
                supportRate={supportRate}
                waterTariff={waterTariff}
                electricityTariff={electricityTariff}
                capitalTariff={capitalTariff}
                internetTariff={internetTariff}
              />
            ) : null}

            {property && moduleFinanceTab ? (
              <OwnerUtilities
                key={`finance-${property.id}-${resolvedFinanceTab}`}
                supabase={supabase}
                propertyId={property.id}
                variant="finance"
                currentTariff={waterTariff}
                financeTab={resolvedFinanceTab}
                onSelectFinanceTab={selectFinanceTab}
                supportDebt={totalDebt}
                supportOver={totalOver}
                waterEnabled={waterEnabled}
                electricityEnabled={electricityEnabled}
                capitalEnabled={capitalEnabled}
                internetEnabled={internetEnabled}
                serviceLocked={scopeLocked('water')}
              />
            ) : null}

            {supportFeeEnabled && resolvedFinanceTab === 'support' ? (
              <OwnerSupportFee
                debt={totalDebt}
                overpayment={totalOver}
                ledger={propertyLedger}
              />
            ) : null}

            {resolvedFinanceTab === 'deposit' && property ? (
              <OwnerDepositWallet
                key={`deposit-${property.id}`}
                supabase={supabase}
                propertyId={property.id}
              />
            ) : null}
            </div>
          </OwnerWorkPanel>
        );
      }

      // ===========================================================
      // Связь и новости — Заявки / Объявления / Чат / Опросы
      // ===========================================================
      case 'ук': {
        const reqOk = guestContext ? requestsEnabled && guestCanRequests : requestsEnabled;
        const annOk = guestContext
          ? announcementsEnabled && guestCanAnnounce
          : announcementsEnabled;
        const chatOk = guestContext ? chatEnabled && guestCanChat : chatEnabled;
        const pollsOk = !guestContext && pollsEnabled;
        const commTabs: Array<{ id: OwnerCommTab; label: string; count?: number }> = [
          ...(reqOk ? [{ id: 'заявки' as const, label: t('account.requests') }] : []),
          ...(annOk ? [{ id: 'объявления' as const, label: t('account.announcements') }] : []),
          ...(chatOk
            ? [{
                id: 'чат' as const,
                label: t('account.tabChat'),
                count: unreadChatCount || undefined,
              }]
            : []),
          ...(pollsOk
            ? [{
                id: 'опросы' as const,
                label: t('account.docsTabPolls'),
                count: unansweredPollsCount || undefined,
              }]
            : []),
        ];
        const shownComm: OwnerCommTab =
          isOwnerCommTab(managementTab) && commTabs.some((tab) => tab.id === managementTab)
            ? managementTab
            : (commTabs[0]?.id ?? 'заявки');
        // One shared shell for all four tabs: same top edge, width, padding, tab bar.
        // Only the inner pane scrolls / swaps; chat keeps composer pinned.
        const mgmtTab =
          shownComm === 'опросы' ? lastNonPollCommTabRef.current : shownComm;
        return (
          <OwnerWorkPanel
            fillHeight
            tabs={
              commTabs.length > 1 ? (
                <PillTabs
                  aria-label={t('account.navServices')}
                  items={commTabs}
                  value={shownComm}
                  onChange={(id) => selectCommTab(id as OwnerCommTab)}
                />
              ) : undefined
            }
          >
            {pollsOk ? (
              <div
                data-owner-pane-scroll={shownComm === 'опросы' ? 'true' : undefined}
                className={
                  shownComm === 'опросы'
                    ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain'
                    : 'hidden'
                }
                aria-hidden={shownComm !== 'опросы'}
              >
                <OwnerPolls
                  polls={polls}
                  pollOptions={pollOptions}
                  pollVotes={pollVotes}
                  pollTallies={pollTallies}
                  votingPropertyId={property?.id ?? null}
                  votingParty={votingParty}
                  myVoteWeight={myPollVoteWeight}
                  voteExcluded={pollVoteExclusion.excluded}
                  voteExclusionReason={pollVoteExclusion.reason}
                  votingPollId={votingPollId}
                  focusPollId={focusPollId}
                  onVote={handleVote}
                />
              </div>
            ) : null}
            {reqOk || annOk || chatOk ? (
              <div
                data-owner-pane-scroll={
                  shownComm !== 'опросы' && shownComm !== 'чат' ? 'true' : undefined
                }
                className={
                  shownComm === 'опросы'
                    ? 'hidden'
                    : shownComm === 'чат'
                      ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
                      : 'min-h-0 flex-1 overflow-y-auto overscroll-contain'
                }
                aria-hidden={shownComm === 'опросы'}
              >
                <OwnerManagement
                  tab={mgmtTab}
                  onTab={(id) => {
                    if (isOwnerCommTab(id)) selectCommTab(id);
                  }}
                  properties={properties}
                  requests={requests}
                  requestWorkFinance={requestWorkFinance}
                  announcements={announcements}
                  announcementReadIds={announcementReadIds}
                  onMarkAnnouncementRead={markAnnouncementRead}
                  expenseYears={expenseYears}
                  expensesByYear={expensesByYear}
                  expenseYear={expenseYearFilter}
                  onExpenseYear={setExpenseYearFilter}
                  requestFormOpen={showRequestForm}
                  onRequestFormOpen={setShowRequestForm}
                  unreadChatCount={unreadChatCount}
                  requestsEnabled={reqOk}
                  announcementsEnabled={annOk}
                  chatEnabled={chatOk}
                  expensesEnabled={false}
                  embedded
                  guestContext={guestContext}
                  guestRelationLabel={guestRelationLabel}
                  requestForm={
                    <form onSubmit={handleCreateRequest} className="space-y-3 rounded-[14px] border border-border bg-surface px-4 py-3">
                      <h3 className="text-sm font-semibold">
                        {t('account.newRequest')}
                        {property ? ` · ${formatPropertyIdentity(property, t)}` : ''}
                      </h3>
                      <div>
                        <label className="mb-1 block text-sm text-secondary">{t('account.subject')}</label>
                        <input
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                          value={subject}
                          onChange={(e) => setSubject(e.target.value)}
                          placeholder={t('account.phReqTitle')}
                          required
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm text-secondary">{t('account.description')}</label>
                        <textarea
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          placeholder={t('account.phReqBody')}
                          rows={4}
                          required
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-sm text-secondary">{t('account.category')}</label>
                          <select
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                            value={category}
                            onChange={(e) => setCategory(e.target.value as Category)}
                          >
                            {REQUEST_WORK_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {labelCategory(cat, t)}
                              </option>
                            ))}
                          </select>
                          {category === 'уборка' ? (
                            <p className="mt-1 text-xs text-secondary">{t('account.reqCatCleaningHint')}</p>
                          ) : null}
                        </div>
                        <div>
                          <label className="mb-1 block text-sm text-secondary">{t('account.priority')}</label>
                          <select
                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                            value={priority}
                            onChange={(e) => setPriority(e.target.value as Priority)}
                          >
                            <option value="низкий">{t('status.prioLow')}</option>
                            <option value="средний">{t('status.prioMid')}</option>
                            <option value="высокий">{t('status.prioHigh')}</option>
                          </select>
                        </div>
                      </div>
                      <AppFilePicker
                        label={t('account.photoOpt')}
                        accept="image/*"
                        files={photo ? [photo] : []}
                        hint={t('common.fileHintFormats', {
                          formats: formatAcceptHint('image/*', t),
                        })}
                        onChange={(picked) => setPhoto(picked[0] ?? null)}
                      />
                      <button
                        type="submit"
                        disabled={creating}
                        className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
                      >
                        {creating ? t('account.sending') : t('account.submitRequest')}
                      </button>
                    </form>
                  }
                  chat={{
                    messages: chatMessages,
                    input: chatInput,
                    setInput: setChatInput,
                    file: chatFile,
                    setFile: setChatFile,
                    sending: chatSending,
                    onSend: handleSendChat,
                    fileRef: chatFileRef,
                    scrollRef: chatScrollRef,
                    apartmentNumber: property?.apartment_number,
                    sectionCode: property?.section_code,
                    blockCode: property?.block_code,
                    ownerName: property?.owner_name,
                  }}
                />
              </div>
            ) : null}
          </OwnerWorkPanel>
        );
      }

      // ===========================================================
      // Услуги — Охрана / Уборка / Интернет
      // ===========================================================
      case 'услуги': {
        const facilityTabs = (
          [
            ...(securityEnabled && (!guestContext || guestCanSecurity)
              ? ([{ id: 'охрана' as const, label: t('account.navSecurity') }] as const)
              : []),
            ...(cleaningEnabled && !guestContext
              ? ([
                  {
                    id: 'уборка' as const,
                    label: t('account.navCleaning'),
                    count: unseenCleaningDoneCount || undefined,
                  },
                ] as const)
              : []),
            ...(internetEnabled && !guestContext
              ? ([{ id: 'интернет' as const, label: t('account.navInternet') }] as const)
              : []),
          ] as const
        );
        const shownFacility =
          facilityTabs.some((tab) => tab.id === facilityServiceTab)
            ? facilityServiceTab
            : (facilityTabs[0]?.id ?? 'охрана');
        return (
          <OwnerWorkPanel
            tabs={
              facilityTabs.length > 1 ? (
                <PillTabs
                  aria-label={t('account.navFacilityServices')}
                  items={facilityTabs.map((tab) => ({
                    id: tab.id,
                    label: tab.label,
                    count: 'count' in tab ? tab.count : undefined,
                  }))}
                  value={shownFacility}
                  onChange={(id) => selectFacilityServiceTab(id as OwnerFacilityTab)}
                />
              ) : undefined
            }
          >
            <div className="space-y-4">
              {securityEnabled && (!guestContext || guestCanSecurity) ? (
                <div hidden={shownFacility !== 'охрана'}>
                  {property ? (
                    <OwnerSecurity
                      supabase={supabase}
                      propertyId={property.id}
                      serviceLocked={scopeLocked('security')}
                    />
                  ) : null}
                </div>
              ) : null}
              {cleaningEnabled && !guestContext && property && shownFacility === 'уборка' ? (
                <OwnerCleaning
                  supabase={supabase}
                  propertyId={property.id}
                  serviceLocked={scopeLocked('cleaning')}
                  onUnseenDoneCleared={clearUnseenCleaningDone}
                />
              ) : null}
              {internetEnabled && !guestContext ? (
                <div hidden={shownFacility !== 'интернет'}>
                  {property ? (
                    <OwnerInternet
                      supabase={supabase}
                      propertyId={property.id}
                      serviceLocked={scopeLocked('internet')}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          </OwnerWorkPanel>
        );
      }

      // ===========================================================
      // СЧЁТЧИКИ
      // ===========================================================
      case 'работа_ук': {
        const ukWorkTabItems: { id: OwnerUkWorkTab; label: string }[] = guestContext
          ? buildingDocumentsEnabled && guestCanDocs
            ? [{ id: 'documents', label: t('account.docsTabDocuments') }]
            : []
          : [
              { id: 'expenses', label: t('account.ukWorkTabExpenses') },
              { id: 'budget', label: t('account.ukWorkTabBudget') },
              { id: 'execution', label: t('account.ukWorkTabExecution') },
              ...(buildingDocumentsEnabled
                ? [{ id: 'documents' as const, label: t('account.docsTabDocuments') }]
                : []),
            ];
        let shownUkWork: OwnerUkWorkTab = ukWorkTab;
        if (guestContext) {
          shownUkWork = 'documents';
        } else if (ukWorkTab === 'documents' && !buildingDocumentsEnabled) {
          shownUkWork = 'expenses';
        } else if (
          (ukWorkTab === 'budget' || ukWorkTab === 'execution') &&
          !budgetEnabled
        ) {
          shownUkWork = 'expenses';
        }
        if (
          ukWorkTabItems.length > 0 &&
          !ukWorkTabItems.some((item) => item.id === shownUkWork)
        ) {
          shownUkWork = ukWorkTabItems[0]!.id;
        }
        const showUkYear = !guestContext;
        return (
          <OwnerWorkPanel
            tabs={
              ukWorkTabItems.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <PillTabs
                      aria-label={t('account.navUkWork')}
                      items={ukWorkTabItems}
                      value={shownUkWork}
                      onChange={(id) => selectUkWorkTab(id as OwnerUkWorkTab)}
                    />
                  </div>
                  {showUkYear ? (
                    <label className="flex shrink-0 items-center gap-2 text-xs text-secondary">
                      <span className="whitespace-nowrap">{t('account.budgetYear')}</span>
                      <select
                        className="min-h-9 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm tabular-nums text-foreground"
                        aria-label={t('account.budgetYear')}
                        value={expenseYearFilter}
                        onChange={(e) => setExpenseYearFilter(Number(e.target.value))}
                      >
                        {expenseYears.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </div>
              ) : undefined
            }
          >
            <div className="space-y-4">
              {!guestContext ? (
                <div hidden={shownUkWork !== 'expenses'}>
                  <OwnerManagement
                    tab="расходы"
                    onTab={() => undefined}
                    properties={properties}
                    requests={[]}
                    announcements={[]}
                    expenseYears={expenseYears}
                    expensesByYear={expensesByYear}
                    expenseYear={expenseYearFilter}
                    onExpenseYear={setExpenseYearFilter}
                    requestFormOpen={false}
                    onRequestFormOpen={() => undefined}
                    unreadChatCount={0}
                    requestsEnabled={false}
                    announcementsEnabled={false}
                    chatEnabled={false}
                    expensesEnabled
                    expensesOnly
                    hideYearPicker
                    requestForm={null}
                    chat={{
                      messages: [],
                      input: '',
                      setInput: () => undefined,
                      file: null,
                      setFile: () => undefined,
                      sending: false,
                      onSend: (e) => e.preventDefault(),
                      scrollRef: { current: null },
                      apartmentNumber: property?.apartment_number,
                      sectionCode: property?.section_code,
                      blockCode: property?.block_code,
                      ownerName: null,
                    }}
                  />
                </div>
              ) : null}
              {!guestContext ? (
                <div hidden={shownUkWork !== 'budget' && shownUkWork !== 'execution'}>
                  {budgetEnabled ? (
                    <OwnerBudget
                      supabase={supabase}
                      calendarYear={expenseYearFilter}
                      mode={shownUkWork === 'execution' ? 'execution' : 'plan'}
                      hideYearPicker
                      embedded
                    />
                  ) : (
                    <p className="text-sm text-secondary">{t('account.budgetUnavailable')}</p>
                  )}
                </div>
              ) : null}
              {buildingDocumentsEnabled && (!guestContext || guestCanDocs) ? (
                <div hidden={shownUkWork !== 'documents'}>
                  <OwnerDocumentsDecisions
                    supabase={supabase}
                    mode="documents"
                    meetingsEnabled={false}
                    decisionsEnabled={false}
                    documentsEnabled
                  />
                </div>
              ) : null}
            </div>
          </OwnerWorkPanel>
        );
      }

      case 'счётчики': {
        const metersUnused = !waterEnabled && !electricityEnabled;
        const meterTabs = (
          [
            ...(waterEnabled ? ([['water', t('account.meterTabWater')]] as const) : []),
            ...(electricityEnabled ? ([['electricity', t('account.meterTabElectricity')]] as const) : []),
          ]
        );
        const shownMeterTab = !waterEnabled && electricityEnabled ? 'electricity' : !electricityEnabled && waterEnabled ? 'water' : meterTab;
        if (metersUnused) {
          return (
            <OwnerWorkPanel>
              <p className="text-sm text-secondary">{t('account.metersUnused')}</p>
            </OwnerWorkPanel>
          );
        }
        return (
          <OwnerWorkPanel
            tabs={
              meterTabs.length > 1 ? (
                <PillTabs
                  aria-label={t('account.meters')}
                  items={meterTabs.map(([id, label]) => ({ id, label }))}
                  value={shownMeterTab}
                  onChange={selectMeterTab}
                />
              ) : undefined
            }
          >
            <div className="space-y-4">
            {property && shownMeterTab === 'water' && (guestContext ? guestCanWater && waterEnabled : waterEnabled) ? (
              <OwnerUtilities
                key={`meters-${property.id}`}
                supabase={supabase}
                propertyId={property.id}
                variant="meters"
                currentTariff={waterTariff}
                meterTab="water"
                onSelectMeterTab={selectMeterTab}
                waterMode={waterMode}
                waterEnabled
                electricityEnabled={guestContext ? guestCanElectricity && electricityEnabled : electricityEnabled}
                serviceLocked={scopeLocked('water')}
                guestMode={Boolean(guestContext)}
              />
            ) : null}

            {electricityEnabled && shownMeterTab === 'electricity' && property && (!guestContext || guestCanElectricity) && (
              <OwnerElectricity
                supabase={supabase}
                propertyId={property.id}
                mode={electricityMode}
                rows={[...meterReadings.electricity_day, ...meterReadings.electricity_night]}
                meters={electricityMeters}
                onSubmitted={() => reloadMeterReadings(property.id)}
                serviceLocked={scopeLocked('electricity')}
                guestMode={Boolean(guestContext)}
                waterModuleEnabled={guestContext ? guestCanWater && waterEnabled : waterEnabled}
              />
            )}
            </div>
          </OwnerWorkPanel>
        );
      }

      case 'потвърждения':
        return <OwnerLegalAcknowledgements supabase={supabase} />;

      // ===========================================================
      // СОБРАНИЯ (общие собрания + решения)
      // ===========================================================
      case 'документы': {
        const meetingsOk = generalMeetingEnabled && !guestContext;
        const docTabs = meetingsOk
          ? [
              { id: 'meetings' as const, label: t('docs.tabMeetings') },
              { id: 'decisions' as const, label: t('docs.tabDecisions') },
            ]
          : [];
        const shownDocs =
          docTabs.some((tab) => tab.id === docsSubTab)
            ? docsSubTab
            : (docTabs[0]?.id ?? 'meetings');
        if (docTabs.length === 0) {
          return <p className="text-sm text-muted">{t('account.aptNotFound')}</p>;
        }
        return (
          <OwnerWorkPanel
            tabs={
              docTabs.length > 1 ? (
                <PillTabs
                  aria-label={t('account.navMeetings')}
                  items={docTabs}
                  value={shownDocs}
                  onChange={(id) => setDocsSubTab(id as 'meetings' | 'decisions')}
                />
              ) : undefined
            }
          >
            <div className="space-y-4">
              {meetingsOk ? (
                <div hidden={shownDocs !== 'meetings'}>
                  <OwnerDocumentsDecisions
                    supabase={supabase}
                    mode="meetings"
                    meetingsEnabled
                    decisionsEnabled={false}
                    documentsEnabled={false}
                  />
                </div>
              ) : null}
              {meetingsOk ? (
                <div hidden={shownDocs !== 'decisions'}>
                  <OwnerDocumentsDecisions
                    supabase={supabase}
                    mode="decisions"
                    meetingsEnabled
                    decisionsEnabled
                    documentsEnabled={false}
                  />
                </div>
              ) : null}
            </div>
          </OwnerWorkPanel>
        );
      }

      case 'опросы':
        // Deep-link alias → Связь и новости / опросы (handled by menu effect).
        return null;

      case 'настройки':
        return (
          <OwnerWorkPanel>
            <OwnerPersonalSettings supabase={supabase} t={t} />
          </OwnerWorkPanel>
        );

      default:
        return null;
    }
  }

  // ===================================================================
  // ЭКРАН ВХОДА
  // ===================================================================
  if (!authReady || !devEmail) {
    return (
      <div className="relative min-h-dvh bg-background text-foreground flex items-center justify-center px-4">
        <div className="rounded-2xl border border-border bg-surface px-6 py-5 text-center text-secondary">
          {t('common.loading')}
        </div>
      </div>
    );
  }

  // Bottom primary slots always derive from MENU_ITEMS so guestContext and
  // module flags stay a single authorization policy (sidebar + mobile).
  const bottomNavKeys: MenuSection[] = guestContext
    ? ['обзор', 'ук', 'услуги']
    : ['обзор', 'финансы', 'ук', 'документы'];
  const menuBadgeCounts = {
    // Guests have no polls workplace — never surface poll badges on Связь и новости.
    unansweredPolls: guestContext || !pollsEnabled ? 0 : unansweredPollsCount,
    unreadChat: (guestContext ? guestCanChat && chatEnabled : chatEnabled)
      ? unreadChatCount
      : 0,
    unseenCleaningDone:
      cleaningEnabled && !guestContext ? unseenCleaningDoneCount : 0,
  };
  const bottomNavItems = bottomNavKeys
    .map((key) => MENU_ITEMS.find((item) => item.key === key))
    .filter((item): item is (typeof MENU_ITEMS)[number] => Boolean(item))
    .map((item) => ({
      key: item.key,
      label: item.label,
      icon: item.icon,
      badge: ownerMenuBadgeCount(item.key, menuBadgeCounts) || undefined,
    }));
  const bottomNavKeySet = new Set(bottomNavItems.map((item) => item.key));

  // ===================================================================
  // ОСНОВНОЙ LAYOUT
  // ===================================================================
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
        className={`fixed inset-y-0 left-0 flex h-dvh w-[min(18rem,88vw)] flex-col overflow-hidden border-r border-border bg-surface transition-transform duration-300 md:pointer-events-auto md:static md:h-full md:w-auto md:flex-shrink-0 ${
          sidebarOpen
            ? 'translate-x-0 md:w-64'
            : 'pointer-events-none -translate-x-full md:pointer-events-auto md:w-16 md:translate-x-0'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border p-3">
          {sidebarOpen && <BrandMark compact />}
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
            aria-label={sidebarOpen ? t('common.collapse') : t('common.expand')}
          >
            {sidebarOpen ? '◀' : '▶'}
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-2">
          {MENU_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                // Always open the clicked section. Badge deep-links stay on overview
                // cards / attention CTAs — hijacking sidebar clicks made it feel like
                // the menu jumped to a different item (e.g. Связь → Опросы).
                setActiveMenu(item.key);
                if (window.matchMedia('(max-width: 767px)').matches) setSidebarOpen(false);
              }}
              className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                activeMenu === item.key
                  ? 'border-accent/35 bg-accent-bg text-foreground shadow-[inset_3px_0_0_0_var(--accent)]'
                  : 'border-transparent text-secondary hover:bg-hover hover:text-foreground'
              }`}
              title={item.label}
              aria-current={activeMenu === item.key ? 'page' : undefined}
            >
              <span className="text-lg flex-shrink-0 leading-none">{item.icon}</span>
              {sidebarOpen && (
                <span className="flex min-w-0 flex-1 items-center gap-2 text-left leading-tight">
                  <span className={`min-w-0 truncate ${activeMenu === item.key ? 'font-semibold text-accent' : ''}`}>
                    {item.label}
                  </span>
                  {(() => {
                    const n = ownerMenuBadgeCount(item.key, menuBadgeCounts);
                    const tone = ownerMenuBadgeTone(item.key, menuBadgeCounts);
                    if (n <= 0 || !tone) return null;
                    return (
                      <span
                        className={`ml-auto text-xs rounded-full px-1.5 py-0.5 min-w-[20px] text-center ${
                          tone === 'danger'
                            ? 'bg-danger text-white'
                            : 'bg-warning text-gray-900'
                        }`}
                      >
                        {n}
                      </span>
                    );
                  })()}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="shrink-0 space-y-2 border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-[640px]:space-y-1.5 max-[640px]:p-2">
          {sidebarOpen ? (
            <div className="space-y-2 max-[640px]:space-y-1.5">
              <LanguageSwitcher compact />
              <div className="truncate text-xs text-muted">{devEmail}</div>
              <div className="flex flex-col gap-2">
                {hasUkWorkplace || hasGuardWorkplace ? (
                  <div className="flex flex-wrap gap-2">
                    {hasUkWorkplace ? (
                      <Link
                        href="/admin"
                        className="min-w-0 flex-1 text-center text-xs rounded-lg border border-accent/25 bg-accent-bg px-2 py-1.5 text-accent"
                      >
                        {labelStaffCabinet(primaryUkStaffRole(accessProfile?.staff), t)}
                      </Link>
                    ) : null}
                    {hasGuardWorkplace ? (
                      <Link
                        href="/guard"
                        className="min-w-0 flex-1 text-center text-xs rounded-lg border border-accent/25 bg-accent-bg px-2 py-1.5 text-accent"
                      >
                        {t('admin.navCabinetGuard')}
                      </Link>
                    ) : null}
                  </div>
                ) : isStaff ? (
                  <Link
                    href={staffWorkplaceHref}
                    className="text-center text-xs rounded-lg border border-accent/25 bg-accent-bg px-2 py-1.5 text-accent"
                  >
                    {staffWorkplaceHref === '/guard'
                      ? t('admin.navCabinetGuard')
                      : labelStaffCabinet(primaryUkStaffRole(accessProfile?.staff), t)}
                  </Link>
                ) : null}
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  disabled={logoutBusy}
                  className="min-h-11 w-full rounded-xl border border-border bg-hover px-2 text-sm hover:bg-hover disabled:opacity-60 max-[640px]:min-h-10"
                >
                  {logoutBusy ? t('common.loggingOut') : t('common.logout')}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <LanguageSwitcher compact />
              {hasUkWorkplace ? (
                <Link
                  href="/admin"
                  className="rounded-lg bg-accent-bg p-1.5 text-accent"
                  title={labelStaffCabinet(primaryUkStaffRole(accessProfile?.staff), t)}
                >
                  {navSectionIcon('настройки')}
                </Link>
              ) : null}
              {hasGuardWorkplace ? (
                <Link
                  href="/guard"
                  className="rounded-lg bg-accent-bg p-1.5 text-accent"
                  title={t('admin.navCabinetGuard')}
                >
                  {navSectionIcon('охрана')}
                </Link>
              ) : null}
              {!hasUkWorkplace && !hasGuardWorkplace && isStaff ? (
                <Link
                  href={staffWorkplaceHref}
                  className="rounded-lg bg-accent-bg p-1.5 text-accent"
                  title={
                    staffWorkplaceHref === '/guard'
                      ? t('admin.navCabinetGuard')
                      : labelStaffCabinet(primaryUkStaffRole(accessProfile?.staff), t)
                  }
                >
                  {navSectionIcon('настройки')}
                </Link>
              ) : null}
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={logoutBusy}
                className="rounded-lg bg-hover p-1.5 text-secondary hover:text-foreground disabled:opacity-60"
                title={t('common.logout')}
              >
                {navLogoutIcon()}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* ===== ОСНОВНОЙ КОНТЕНТ ===== */}
      <main
        data-workplace-work-area="true"
        className={`h-full min-h-0 min-w-0 flex-1 ${
        /* «Связь и новости»: one locked outer shell for all tabs — scroll only inside the pane.
           Elsewhere: page-level scroll on <main> (root is h-dvh overflow-hidden). */
        inCommSection
          ? 'flex flex-col overflow-hidden pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0'
          : 'overflow-y-auto overscroll-contain pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0'
      }`}>
        <div className="sticky top-0 z-10 shrink-0 border-b border-border bg-surface">
          <div className="flex items-center justify-between gap-3 px-3 py-2 md:px-6 md:py-3 max-[640px]:py-1.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold tracking-[0.02em] text-foreground">
                {complexBranding.complexName.trim() || (complexBranding.loading ? '…' : '—')}
              </p>
              <h1 className="truncate text-base font-semibold md:text-lg">
                {MENU_ITEMS.find((m) => m.key === activeMenu)?.label
                  ?? (property ? formatOwnerApartmentContext(property, t) : t('account.navHome'))}
                {cabinetOwnerName ? ` · ${cabinetOwnerName}` : ''}
              </h1>
              {property && MENU_ITEMS.find((m) => m.key === activeMenu)?.label ? (
                <p className="whitespace-normal break-words text-xs text-secondary">
                  {formatOwnerApartmentContext(property, t)}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void handleLogout()}
                disabled={logoutBusy}
                className="min-h-10 rounded-lg border border-border px-3 text-sm text-secondary disabled:opacity-60 md:hidden"
              >
                {logoutBusy ? t('common.loggingOut') : t('common.logout')}
              </button>
              <div className="hidden shrink-0 items-center gap-3 md:flex">
                <LanguageSwitcher compact />
                <Link href="/" className="text-sm text-secondary hover:text-foreground">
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
          {properties.length > 1 ? (
            <div className="border-t border-border px-3 py-2 md:px-6">
              <ApartmentPicker
                properties={properties}
                selectedId={property?.id ?? null}
                onSelect={setSelectedPropertyId}
              />
            </div>
          ) : null}
        </div>

        {/* Comm section: fixed chrome + fill height. Inner panes own scrolling. */}
        <div
          data-comm-scroll={inCommSection ? 'true' : undefined}
          className={
            inCommSection
              ? 'mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-hidden p-2 sm:p-3 md:px-6 md:py-5 max-[640px]:p-2'
              : 'mx-auto w-full max-w-6xl p-3 md:px-6 md:py-5'
          }
        >
          {loading && (
            <OwnerWorkPanel>
              <p className="text-center text-secondary">{t('common.loading')}</p>
            </OwnerWorkPanel>
          )}

          {error && (
            <div className={`rounded-xl border border-danger/25 bg-danger-bg p-4 text-danger ${inCommSection ? 'mb-3 shrink-0' : 'mb-4'}`}>
              {error}
              <button
                onClick={() => setError(null)}
                className="ml-3 text-xs text-danger hover:text-danger"
              >
                ✕
              </button>
            </div>
          )}

          {!loading && property && serviceLocked ? (
            <div
              className={`rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground ${
                inCommSection ? 'mb-3 shrink-0' : 'mb-4'
              }`}
              role="status"
            >
              {t('account.serviceLockBanner')}
            </div>
          ) : null}

          {!loading && (property || activeMenu === 'потвърждения') && (
            inCommSection
              ? <div className="flex min-h-0 flex-1 flex-col">{renderContent()}</div>
              : activeMenu === 'обзор' ? (
                  <OwnerWorkPanel>{renderContent()}</OwnerWorkPanel>
                ) : (
                  renderContent()
                )
          )}

          {!loading && !property && activeMenu !== 'потвърждения' && !error && (
            <OwnerWorkPanel>
              <p className="text-center text-secondary">{t('account.aptNotFound')}</p>
            </OwnerWorkPanel>
          )}
        </div>
      </main>
      <MobileBottomNav
        items={bottomNavItems}
        activeKey={activeMenu}
        moreActive={!bottomNavKeySet.has(activeMenu)}
        onSelect={(key) => setActiveMenu(key as MenuSection)}
        onMore={() => setSidebarOpen(true)}
        hidden={sidebarOpen}
      />
    </div>
  );
}
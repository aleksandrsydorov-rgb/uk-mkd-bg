'use client';

import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { LucideIcon } from 'lucide-react';
import {
  Building2,
  ClipboardList,
  Download,
  Droplets,
  FileSpreadsheet,
  Hammer,
  Info,
  LayoutGrid,
  Wallet,
  Zap,
} from 'lucide-react';
import type { Database } from '@/lib/database.types';
import { categoryLabel, type BudgetCategory } from '@/lib/budget';
import { isExpensePublished } from '@/lib/expenses';
import { annualSupportFee, type SupportFeeEntry } from '@/lib/finance';
import {
  displaySupportOutstanding,
  supportOverpayment,
  type SupportAssessmentBalanceRow,
} from '@/lib/supportFeeBalance';
import {
  apartmentCategoryBreakdown,
  buildCapitalReportSnapshot,
  buildSupportFeeReportSnapshot,
  buildUtilitiesReportSnapshot,
  outstandingFromUtilityBalance,
  type FundTotalsLike,
} from '@/lib/financeReporting';
import {
  buildHouseSummaryExcelRows,
  debtOverpaymentFromUtilityBalance,
  downloadApartmentRegistryExcel,
  downloadDomainBalanceExcel,
  downloadHouseSummaryExcel,
  type DomainBalanceExcelRow,
} from '@/lib/reportExcelExport';
import { useComplexBranding } from '@/components/ComplexBrandingProvider';
import {
  filterBalanceMapByPropertyScope,
  filterExpenseRowsByCategoryScope,
  filterPropertiesByScope,
  filterRowsByPropertyScope,
  parseReportPropertyScope,
  reportFilterFingerprint,
  type ReportExpenseCategoryScope,
  type ReportGroupScope,
  type ReportPropertyScope,
} from '@/lib/reportScope';
import { downloadHtmlAsPdf } from '@/lib/pdfDownload';
import {
  sumCapitalOperationalCharges,
  sumCapitalOperationalReceipts,
} from '@/lib/capitalRepairUi';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import {
  labelListing,
  labelOccupancy,
  labelOccupantKind,
  labelOwnerType,
  labelPriority,
  labelRequestStatus,
  labelStaffRole,
} from '@/i18n/labels';
import type { Translate } from '@/i18n/translate';
import {
  AdminInlineAlert,
  AdminSecondaryButton,
  adminCardClass,
  adminFieldClass,
} from '@/components/admin/AdminUi';
import { formatOwnerDateTime } from '@/lib/ownerFormat';
import { emptyBalance, formatEur, type UtilityBalance } from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  formatPropertyIdentity,
  propertyBlockCode,
  propertySectionCode,
} from '@/lib/propertyIdentity';

const REPORT_NAV_ORDER = [
  'summary',
  'sf-balance',
  'capital-balance',
  'water-balance',
  'electricity-balance',
  'apts',
  'requests',
] as const;

type ReportId = (typeof REPORT_NAV_ORDER)[number];

const DOMAIN_BALANCE_REPORT_IDS = [
  'sf-balance',
  'capital-balance',
  'water-balance',
  'electricity-balance',
] as const;

type DomainBalanceReportId = (typeof DOMAIN_BALANCE_REPORT_IDS)[number];

function isDomainBalanceReportId(id: string): id is DomainBalanceReportId {
  return (DOMAIN_BALANCE_REPORT_IDS as readonly string[]).includes(id);
}

const REPORT_ICONS: Record<ReportId, LucideIcon> = {
  summary: Building2,
  'sf-balance': Wallet,
  'capital-balance': Hammer,
  'water-balance': Droplets,
  'electricity-balance': Zap,
  apts: LayoutGrid,
  requests: ClipboardList,
};

function reportShowsApartmentFilter(_id: ReportId) {
  return true;
}

function reportShowsExpenseCategoryFilter(_id: ReportId) {
  return false;
}

function reportShowsGroupFilter(id: ReportId) {
  return id === 'summary' || id === 'apts';
}

function reportShowsDebtSeparationNote(id: ReportId) {
  return id === 'summary' || id === 'apts';
}

function reportShowsExcelDownload(id: ReportId) {
  return id === 'summary' || id === 'apts' || isDomainBalanceReportId(id);
}

type Property = Database['public']['Tables']['properties']['Row'];
type Request = Database['public']['Tables']['requests']['Row'];
type UkExpense = Database['public']['Tables']['uk_expenses']['Row'];
type CapitalLedger = Database['public']['Tables']['capital_repair_ledger']['Row'];
type StaffRow = {
  name: string;
  role: string;
  salary_eur: number | null;
  active: boolean;
};

function escapeHtml(value: string | number | null | undefined) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function dateInPeriod(iso: string, year: number, quarter: number) {
  const y = Number(iso.slice(0, 4));
  if (y !== year) return false;
  if (quarter === 0) return true;
  const m = Number(iso.slice(5, 7));
  if (!Number.isFinite(m) || m < 1) return false;
  return Math.ceil(m / 3) === quarter;
}

function sortApts(properties: Property[]) {
  return [...properties].sort((a, b) => {
    const na = Number(a.apartment_number);
    const nb = Number(b.apartment_number);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return String(a.apartment_number).localeCompare(String(b.apartment_number), undefined, { numeric: true });
  });
}

function wrapReport(
  t: Translate,
  title: string,
  generated: string,
  body: string,
  categoryNote?: string,
  buildingName?: string,
) {
  const note = categoryNote
    ? `<div style="margin:0 0 14px;padding:8px 10px;border-left:3px solid #94a3b8;background:#f8fafc;color:#475569;font-size:11px;">${escapeHtml(categoryNote)}</div>`
    : '';
  const building = String(buildingName ?? '').trim() || t('admin.pdfBuilding');
  return `<div style="font-family:'Segoe UI',Arial,sans-serif;padding:28px 32px 40px;color:#111;font-size:12px;line-height:1.45;background:#fff;">
    <div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#667;">${escapeHtml(building)}</div>
    <h1 style="margin:6px 0 4px;font-size:22px;font-weight:700;">${escapeHtml(title)}</h1>
    <div style="margin-bottom:12px;color:#666;font-size:11px;">${escapeHtml(generated)}</div>
    ${note}
    ${body}
  </div>`;
}

function table(headers: string[], rows: string[][], footer?: string[]) {
  const head = headers
    .map((h) => `<th style="text-align:left;padding:7px 8px;border-bottom:1px solid #ccc;font-size:11px;color:#444;">${escapeHtml(h)}</th>`)
    .join('');
  const body = rows.length
    ? rows
        .map(
          (r, i) =>
            `<tr style="background:${i % 2 ? '#f6f7f7' : '#fff'};">${r
              .map((c) => `<td style="padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top;">${c}</td>`)
              .join('')}</tr>`,
        )
        .join('')
    : `<tr><td colspan="${headers.length}" style="padding:16px 8px;color:#888;">—</td></tr>`;
  const foot = footer
    ? `<tr>${footer
        .map(
          (c, i) =>
            `<td style="padding:8px;border-top:2px solid #111;font-weight:700;">${i === 0 ? escapeHtml(c) : c}</td>`,
        )
        .join('')}</tr>`
    : '';
  return `<table style="width:100%;border-collapse:collapse;">${head ? `<thead><tr>${head}</tr></thead>` : ''}<tbody>${body}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ''}</table>`;
}

function kpiGrid(items: { label: string; value: string }[]) {
  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:18px;">${items
    .map(
      (item) =>
        `<div style="border:1px solid #e5e7e6;border-radius:10px;padding:10px 12px;"><div style="font-size:10px;color:#777;text-transform:uppercase;letter-spacing:.06em;">${escapeHtml(item.label)}</div><div style="font-size:16px;font-weight:700;margin-top:4px;">${escapeHtml(item.value)}</div></div>`,
    )
    .join('')}</div>`;
}

function firstBalance(data: UtilityBalance[] | UtilityBalance | null | undefined): UtilityBalance {
  if (Array.isArray(data)) return data[0] ?? emptyBalance();
  return data ?? emptyBalance();
}

function moneyOrDash(n: number | null | undefined, money: (v: number) => string, dash: string) {
  if (n == null || !Number.isFinite(n)) return dash;
  return money(n);
}

type ReportCard = {
  id: ReportId;
  category: Exclude<ReportGroupScope, 'all'>;
  title: string;
  navLabel: string;
  hint: string;
  preview: { label: string; value: string }[];
  build: () => string;
};

export function AdminReports({
  supabase,
  properties,
  requests,
  ukExpenses,
  ledger,
  staff,
  supportRate,
  years,
  showSalary = false,
  supportAssessments = [],
  supportAssessmentsLoaded = false,
  budgetCategories = [],
  enabledUtilityModules = { water: true, electricity: true, internet: true },
}: {
  supabase: SupabaseClient<Database>;
  properties: Property[];
  requests: Request[];
  ukExpenses: UkExpense[];
  ledger: SupportFeeEntry[];
  staff: StaffRow[];
  supportRate: number | null;
  years: number[];
  showSalary?: boolean;
  supportAssessments?: SupportAssessmentBalanceRow[];
  supportAssessmentsLoaded?: boolean;
  budgetCategories?: BudgetCategory[];
  /** When a utility module is off, skip its balance RPCs and unavailable warnings. */
  enabledUtilityModules?: {
    water?: boolean;
    electricity?: boolean;
    internet?: boolean;
  };
}) {
  const { t, locale } = useI18n();
  const complexBranding = useComplexBranding();
  const reportBuilding = complexBranding.complexName.trim() || t('admin.pdfBuilding');
  const money = (n: number) => formatEur(n, locale);
  const dash = t('admin.reportUnavailable');
  const [selectedReportId, setSelectedReportId] = useState<ReportId>('summary');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [quarter, setQuarter] = useState(0);
  const [propertyScopeRaw, setPropertyScopeRaw] = useState('all');
  const [expenseCategoryScope, setExpenseCategoryScope] =
    useState<ReportExpenseCategoryScope>('all');
  const [groupScope, setGroupScope] = useState<ReportGroupScope>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const propertyScope: ReportPropertyScope = parseReportPropertyScope(propertyScopeRaw);

  const [capitalFund, setCapitalFund] = useState<FundTotalsLike | null>(null);
  const [capitalLoaded, setCapitalLoaded] = useState(false);
  const [capitalLedger, setCapitalLedger] = useState<CapitalLedger[]>([]);
  const [capitalByProperty, setCapitalByProperty] = useState<Map<number, UtilityBalance> | null>(null);
  const [waterByProperty, setWaterByProperty] = useState<Map<number, UtilityBalance> | null>(null);
  const [electricityByProperty, setElectricityByProperty] = useState<Map<number, UtilityBalance> | null>(null);
  const [internetByProperty, setInternetByProperty] = useState<Map<number, UtilityBalance> | null>(null);
  const [domainLoadNote, setDomainLoadNote] = useState<string | null>(null);

  const yearOptions = useMemo(() => {
    const set = new Set(years);
    set.add(new Date().getFullYear());
    for (const e of ledger) {
      const fromPeriod = Number(String(e.period ?? '').slice(0, 4));
      const fromCreated = Number(e.created_at.slice(0, 4));
      if (fromPeriod) set.add(fromPeriod);
      if (fromCreated) set.add(fromCreated);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [years, ledger]);
  const allApts = useMemo(() => sortApts(properties), [properties]);
  const apts = useMemo(
    () => filterPropertiesByScope(allApts, propertyScope),
    [allApts, propertyScope],
  );
  const yearNum = Number(year);
  const filterKey = reportFilterFingerprint({
    year,
    quarter,
    propertyScope,
    expenseCategoryScope,
  });
  const quarterLabels = [t('admin.reportsYearly'), t('admin.reportsQ1'), t('admin.reportsQ2'), t('admin.reportsQ3'), t('admin.reportsQ4')];
  const periodLabel = quarter === 0 ? `${quarterLabels[0]} ${year}` : `${year} · ${quarterLabels[quarter]}`;
  const aptFilterLabel =
    propertyScope === 'all'
      ? t('admin.reportsAptAll')
      : (() => {
          const hit = allApts.find((p) => p.id === propertyScope);
          return hit ? formatPropertyIdentity(hit, t) : String(propertyScope);
        })();
  const expenseCategoryOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const e of ukExpenses) {
      if (e.budget_category_id) ids.add(String(e.budget_category_id));
    }
    return Array.from(ids).sort();
  }, [ukExpenses]);
  function expenseCategoryName(id: string) {
    const cat = budgetCategories.find((c) => c.id === id);
    return cat ? categoryLabel(cat, locale) : id.slice(0, 8);
  }
  const groupLabel =
    groupScope === 'all'
      ? t('admin.reportsGroupAll')
      : groupScope === 'overview'
        ? t('admin.reportGroupOverview')
        : groupScope === 'support_fee'
          ? t('admin.reportCatSupportFee')
          : groupScope === 'capital'
            ? t('admin.reportCatCapital')
            : groupScope === 'utilities'
              ? t('admin.reportCatUtilities')
              : t('admin.reportGroupOps');
  const scopeNote = `${periodLabel} · ${t('admin.reportsApt')}: ${aptFilterLabel} · ${t('admin.reportsGroup')}: ${groupLabel}`;
  const byId = useMemo(() => new Map(allApts.map((p) => [p.id, p])), [allApts]);
  const scopedLedger = useMemo(
    () => filterRowsByPropertyScope(ledger, propertyScope, (e) => e.property_id),
    [ledger, propertyScope],
  );
  const scopedAssessments = useMemo(
    () => filterRowsByPropertyScope(supportAssessments, propertyScope, (a) => a.property_id),
    [supportAssessments, propertyScope],
  );
  const scopedWater = useMemo(
    () => filterBalanceMapByPropertyScope(waterByProperty, propertyScope),
    [waterByProperty, propertyScope],
  );
  const scopedElectricity = useMemo(
    () => filterBalanceMapByPropertyScope(electricityByProperty, propertyScope),
    [electricityByProperty, propertyScope],
  );
  const scopedInternet = useMemo(
    () => filterBalanceMapByPropertyScope(internetByProperty, propertyScope),
    [internetByProperty, propertyScope],
  );
  const scopedCapitalByProperty = useMemo(
    () => filterBalanceMapByPropertyScope(capitalByProperty, propertyScope),
    [capitalByProperty, propertyScope],
  );
  const scopedCapitalLedger = useMemo(
    () => filterRowsByPropertyScope(capitalLedger, propertyScope, (e) => e.property_id),
    [capitalLedger, propertyScope],
  );
  const scopedRequests = useMemo(
    () => filterRowsByPropertyScope(requests, propertyScope, (r) => r.property_id),
    [requests, propertyScope],
  );
  const scopedExpenses = useMemo(
    () => filterExpenseRowsByCategoryScope(ukExpenses, expenseCategoryScope),
    [ukExpenses, expenseCategoryScope],
  );

  useEffect(() => {
    let cancelled = false;
    async function loadDomains() {
      const notes: string[] = [];
      const ids = properties.map((p) => p.id);

      const capitalRes = await supabase.rpc('get_capital_repair_fund_totals');
      if (!cancelled) {
        if (capitalRes.error) {
          setCapitalFund(null);
          setCapitalLoaded(false);
          notes.push(t('admin.reportCapitalUnavailable'));
        } else {
          const row = Array.isArray(capitalRes.data) ? capitalRes.data[0] : capitalRes.data;
          setCapitalFund((row as FundTotalsLike) ?? { charged_eur: 0, paid_eur: 0, balance_eur: 0, apartments_with_debt: 0 });
          setCapitalLoaded(true);
        }
      }

      const capLedRes = await supabase
        .from('capital_repair_ledger')
        .select('id, property_id, kind, amount_eur, created_at, note')
        .order('created_at', { ascending: false })
        .limit(200);
      if (!cancelled) {
        if (!capLedRes.error) setCapitalLedger((capLedRes.data as CapitalLedger[]) ?? []);
      }

      async function loadBalances(
        rpcName: 'get_water_balance' | 'get_electricity_balance' | 'get_internet_balance'
      ) {
        const map = new Map<number, UtilityBalance>();
        const results = await Promise.all(
          ids.map(async (id) => {
            const res = await supabase.rpc(rpcName, { p_property_id: id });
            return { id, res };
          })
        );
        let ok = 0;
        for (const { id, res } of results) {
          if (res.error) continue;
          map.set(id, firstBalance(res.data as UtilityBalance[] | null));
          ok += 1;
        }
        return { map: ok > 0 ? map : null, ok, total: ids.length };
      }

      const waterOn = enabledUtilityModules.water !== false;
      const elecOn = enabledUtilityModules.electricity !== false;
      const netOn = enabledUtilityModules.internet !== false;

      const [water, elec, net] = await Promise.all([
        waterOn ? loadBalances('get_water_balance') : Promise.resolve({ map: new Map<number, UtilityBalance>(), ok: 0, total: 0 }),
        elecOn ? loadBalances('get_electricity_balance') : Promise.resolve({ map: new Map<number, UtilityBalance>(), ok: 0, total: 0 }),
        netOn ? loadBalances('get_internet_balance') : Promise.resolve({ map: new Map<number, UtilityBalance>(), ok: 0, total: 0 }),
      ]);
      if (cancelled) return;

      setWaterByProperty(waterOn ? water.map : new Map());
      setElectricityByProperty(elecOn ? elec.map : new Map());
      setInternetByProperty(netOn ? net.map : new Map());
      if (waterOn && !water.map) notes.push(t('admin.reportWaterUnavailable'));
      if (elecOn && !elec.map) notes.push(t('admin.reportElectricityUnavailable'));
      if (netOn && !net.map) notes.push(t('admin.reportInternetUnavailable'));

      if (!cancelled) {
        setDomainLoadNote(notes.length ? notes.join(' · ') : null);
      }
    }
    void loadDomains();
    return () => {
      cancelled = true;
    };
  }, [properties, supabase, t, enabledUtilityModules.water, enabledUtilityModules.electricity, enabledUtilityModules.internet]);

  useEffect(() => {
    let cancelled = false;
    async function loadCapApt() {
      const map = new Map<number, UtilityBalance>();
      const results = await Promise.all(
        properties.map(async (p) => {
          const res = await supabase.rpc('get_capital_repair_balance', { p_property_id: p.id });
          return { id: p.id, res };
        })
      );
      let ok = 0;
      for (const { id, res } of results) {
        if (res.error) continue;
        map.set(id, firstBalance(res.data as UtilityBalance[] | null));
        ok += 1;
      }
      if (!cancelled) setCapitalByProperty(ok > 0 ? map : null);
    }
    void loadCapApt();
    return () => {
      cancelled = true;
    };
  }, [properties, supabase]);

  async function run(id: string, filename: string, html: string) {
    setBusy(id);
    setPdfError(null);
    try {
      await downloadHtmlAsPdf(filename, html);
    } catch (e: unknown) {
      setPdfError(toUserFacingMessage(e, t, { fallback: t('err.sendShort') }));
    } finally {
      setBusy(null);
    }
  }

  function apartmentExcelLabel(p: Property) {
    return formatPropertyIdentity(p, t);
  }

  function sectionBlockExcelLabel(p: Property) {
    const section = propertySectionCode(p);
    const block = propertyBlockCode(p);
    if (section && block) return `${section} / ${block}`;
    if (section) return section;
    if (block) return t('property.identityBlockShort', { block });
    return '';
  }

  function domainBalanceExcelRowsFor(
    id: DomainBalanceReportId,
  ): DomainBalanceExcelRow[] {
    return apts.map((p) => {
      let debt = 0;
      let overpayment = 0;
      if (id === 'sf-balance') {
        debt = sfDebt(p);
        overpayment = supportOverpayment(p.overpayment);
      } else if (id === 'capital-balance') {
        const pair = debtOverpaymentFromUtilityBalance(
          scopedCapitalByProperty?.get(p.id),
          Boolean(scopedCapitalByProperty),
        );
        debt = pair.debt;
        overpayment = pair.overpayment;
      } else if (id === 'water-balance') {
        const pair = debtOverpaymentFromUtilityBalance(
          scopedWater?.get(p.id),
          Boolean(scopedWater),
        );
        debt = pair.debt;
        overpayment = pair.overpayment;
      } else {
        const pair = debtOverpaymentFromUtilityBalance(
          scopedElectricity?.get(p.id),
          Boolean(scopedElectricity),
        );
        debt = pair.debt;
        overpayment = pair.overpayment;
      }
      return {
        apartmentLabel: apartmentExcelLabel(p),
        sectionBlock: sectionBlockExcelLabel(p),
        owner: String(p.owner_name ?? '').trim(),
        phone: String(p.owner_phone ?? '').trim(),
        debt,
        overpayment,
      };
    });
  }

  function domainBalanceTitle(id: DomainBalanceReportId) {
    if (id === 'sf-balance') return t('admin.reportCatSupportFee');
    if (id === 'capital-balance') return t('admin.reportCatCapital');
    if (id === 'water-balance') return t('admin.water');
    return t('admin.electricityFinance');
  }

  function runHouseSummaryExcel() {
    setBusy('summary-xlsx');
    setPdfError(null);
    try {
      const rows = buildHouseSummaryExcelRows({
        apartments: apts.map((p) => ({
          id: p.id,
          label: formatPropertyIdentity(p, t),
          supportDebt: sfDebt(p),
          supportOverpayment: supportOverpayment(p.overpayment),
        })),
        capitalByProperty: scopedCapitalByProperty,
        waterByProperty: scopedWater,
        electricityByProperty: scopedElectricity,
      });
      downloadHouseSummaryExcel({
        rows,
        labels: {
          apartment: t('account.apt'),
          supportFee: t('admin.reportCatSupportFee'),
          capital: t('admin.reportCatCapital'),
          water: t('admin.water'),
          electricity: t('admin.electricityFinance'),
          debt: t('account.debt'),
          overpayment: t('account.overpay'),
          total: t('admin.pdfTotal'),
          sheetName: t('admin.reportSummary'),
        },
        fileBaseName: `mkd-summary-${filterKey}.xlsx`,
      });
    } catch (e: unknown) {
      setPdfError(toUserFacingMessage(e, t, { fallback: t('err.sendShort') }));
    } finally {
      setBusy(null);
    }
  }

  function runDomainBalanceExcel(id: DomainBalanceReportId) {
    setBusy(`${id}-xlsx`);
    setPdfError(null);
    try {
      const domain = domainBalanceTitle(id);
      downloadDomainBalanceExcel({
        rows: domainBalanceExcelRowsFor(id),
        labels: {
          apartment: t('account.apt'),
          sectionBlock: t('admin.reportColSectionBlock'),
          owner: t('form.colOwner'),
          phone: t('book.changeField_phone'),
          domain,
          debt: t('account.debt'),
          overpayment: t('account.overpay'),
          total: t('admin.pdfTotal'),
          sheetName: domain,
        },
        fileBaseName: `mkd-${id}-${filterKey}.xlsx`,
      });
    } catch (e: unknown) {
      setPdfError(toUserFacingMessage(e, t, { fallback: t('err.sendShort') }));
    } finally {
      setBusy(null);
    }
  }

  function buildDomainBalancePdf(id: DomainBalanceReportId) {
    const domain = domainBalanceTitle(id);
    const rows = domainBalanceExcelRowsFor(id);
    const debtTotal = rows.reduce((s, r) => s + r.debt, 0);
    const overTotal = rows.reduce((s, r) => s + r.overpayment, 0);
    const body =
      `<p style="margin:0 0 12px;color:#64748b;font-size:11px;">${escapeHtml(cardFilterNote(id))}</p>` +
      table(
        [
          t('account.apt'),
          t('admin.reportColSectionBlock'),
          t('form.colOwner'),
          t('book.changeField_phone'),
          `${domain} · ${t('account.debt')}`,
          `${domain} · ${t('account.overpay')}`,
        ],
        rows.map((r) => [
          escapeHtml(r.apartmentLabel),
          escapeHtml(r.sectionBlock || '—'),
          escapeHtml(r.owner || '—'),
          escapeHtml(r.phone || '—'),
          escapeHtml(money(r.debt)),
          escapeHtml(money(r.overpayment)),
        ]),
        rows.length
          ? [
              t('admin.pdfTotal'),
              '',
              '',
              '',
              escapeHtml(money(debtTotal)),
              escapeHtml(money(overTotal)),
            ]
          : undefined,
      );
    return wrapReport(
      t,
      `${domain} · ${periodLabel}`,
      generatedLine(),
      body,
      t('admin.reportCategoryScopeNote'),
      reportBuilding,
    );
  }

  function generatedLine() {
    return `${t('admin.pdfGenerated')}: ${formatOwnerDateTime(new Date().toISOString(), locale)} · ${scopeNote}`;
  }

  function cardFilterNote(cardId: string) {
    const lines = [scopeNote];
    lines.push(t('admin.reportsExpenseFilterNa'));
    if (cardId === 'summary' && propertyScope !== 'all') {
      lines.push(t('admin.reportsStaffFilterNa'));
    }
    if (cardId === 'capital-balance') {
      lines.push(
        propertyScope === 'all' ? t('admin.reportsCapitalNotCash') : t('admin.reportsCapitalAptNotFund'),
      );
    }
    if (cardId !== 'requests') {
      lines.push(t('admin.reportsBalancesNotPeriod'));
    }
    if (cardId === 'sf-balance') {
      lines.push(t('admin.reportsFeeGrossNote'));
    }
    return lines.join(' · ');
  }

  function apartmentRegistryExcelPayload() {
    const headers = [
      t('account.apt'),
      t('form.colApt'),
      t('admin.reportColSectionBlock'),
      t('form.colFloor'),
      t('form.colArea'),
      t('admin.reportLivingArea'),
      t('form.colOwner'),
      t('book.changeField_phone'),
      t('book.changeField_email'),
      t('form.colStatus'),
      t('admin.reportOwnerType'),
      t('admin.reportCompanyName'),
      t('account.occupancy'),
      t('registry.occupantKind'),
      t('registry.occupantName'),
      t('registry.occupantPhone'),
      t('registry.occupantEmail'),
      t('book.purpose'),
      t('book.idealParts'),
      t('admin.reportOwnershipType'),
      t('admin.meterNumber'),
      t('account.pets'),
      `${t('admin.reportCatSupportFee')} · ${t('account.debt')}`,
      `${t('admin.reportCatSupportFee')} · ${t('account.overpay')}`,
      `${t('admin.reportCatCapital')} · ${t('account.debt')}`,
      `${t('admin.reportCatCapital')} · ${t('account.overpay')}`,
      `${t('admin.water')} · ${t('account.debt')}`,
      `${t('admin.water')} · ${t('account.overpay')}`,
      `${t('admin.electricityFinance')} · ${t('account.debt')}`,
      `${t('admin.electricityFinance')} · ${t('account.overpay')}`,
      `${t('admin.internet')} · ${t('account.debt')}`,
      `${t('admin.internet')} · ${t('account.overpay')}`,
    ];
    const rows = apts.map((p) => {
      const capital = debtOverpaymentFromUtilityBalance(
        scopedCapitalByProperty?.get(p.id),
        Boolean(scopedCapitalByProperty),
      );
      const water = debtOverpaymentFromUtilityBalance(scopedWater?.get(p.id), Boolean(scopedWater));
      const electricity = debtOverpaymentFromUtilityBalance(
        scopedElectricity?.get(p.id),
        Boolean(scopedElectricity),
      );
      const internet = debtOverpaymentFromUtilityBalance(
        scopedInternet?.get(p.id),
        Boolean(scopedInternet),
      );
      const section = propertySectionCode(p);
      const block = propertyBlockCode(p);
      return [
        formatPropertyIdentity(p, t),
        String(p.apartment_number ?? ''),
        section && block ? `${section} / ${block}` : section || block || '',
        p.floor ?? '',
        p.area_sqm ?? '',
        p.living_area_sqm ?? '',
        String(p.owner_name ?? ''),
        String(p.owner_phone ?? ''),
        String(p.owner_email ?? ''),
        labelListing(p.status, t),
        labelOwnerType(p.owner_type, t),
        String(p.company_name ?? ''),
        labelOccupancy(p.occupancy_status, t),
        labelOccupantKind(p.occupant_kind, t),
        String(p.occupant_name ?? ''),
        String(p.occupant_phone ?? ''),
        String(p.occupant_email ?? ''),
        String(p.purpose ?? ''),
        p.ideal_parts_percent ?? '',
        String(p.ownership_type ?? ''),
        String(p.electricity_meter_number ?? ''),
        String(p.pet_info ?? ''),
        sfDebt(p),
        supportOverpayment(p.overpayment),
        capital.debt,
        capital.overpayment,
        water.debt,
        water.overpayment,
        electricity.debt,
        electricity.overpayment,
        internet.debt,
        internet.overpayment,
      ] as (string | number)[];
    });
    return { headers, rows };
  }

  function runApartmentRegistryExcel() {
    setBusy('apts-xlsx');
    setPdfError(null);
    try {
      const { headers, rows } = apartmentRegistryExcelPayload();
      downloadApartmentRegistryExcel({
        headers,
        rows,
        sheetName: t('admin.reportApts'),
        fileBaseName: `mkd-apts-${filterKey}.xlsx`,
      });
    } catch (e: unknown) {
      setPdfError(toUserFacingMessage(e, t, { fallback: t('err.sendShort') }));
    } finally {
      setBusy(null);
    }
  }

  function sfDebt(p: Property) {
    return displaySupportOutstanding({
      assessmentsLoaded: supportAssessmentsLoaded,
      assessments: scopedAssessments,
      propertyId: p.id,
      portalDebt: p.debt,
    });
  }

  const sfSnap = useMemo(
    () =>
      buildSupportFeeReportSnapshot({
        properties: apts,
        assessments: scopedAssessments,
        assessmentsLoaded: supportAssessmentsLoaded,
        ledger: scopedLedger,
      }),
    [apts, scopedAssessments, supportAssessmentsLoaded, scopedLedger]
  );
  const capitalSnap = useMemo(() => {
    const charged = sumCapitalOperationalCharges(scopedCapitalLedger);
    const paid = sumCapitalOperationalReceipts(scopedCapitalLedger);
    if (propertyScope === 'all') {
      const base = buildCapitalReportSnapshot(capitalFund, capitalLoaded);
      if (base.reliability === 'unavailable') return base;
      return { ...base, charged, paid };
    }
    if (!scopedCapitalByProperty) {
      return buildCapitalReportSnapshot(null, false);
    }
    const bal = scopedCapitalByProperty.get(propertyScope);
    const outstanding = outstandingFromUtilityBalance(bal);
    return {
      ...buildCapitalReportSnapshot(
        {
          charged_eur: charged,
          paid_eur: paid,
          balance_eur: outstanding,
          apartments_with_debt: outstanding > 0 ? 1 : 0,
        },
        true,
      ),
      charged,
      paid,
    };
  }, [propertyScope, capitalFund, capitalLoaded, scopedCapitalByProperty, scopedCapitalLedger]);
  const utilitiesSnap = useMemo(
    () =>
      buildUtilitiesReportSnapshot({
        waterByProperty: scopedWater,
        electricityByProperty: scopedElectricity,
        internetByProperty: scopedInternet,
      }),
    [scopedWater, scopedElectricity, scopedInternet]
  );

  const periodExpenseRows = useMemo(
    () =>
      scopedExpenses
        .filter((e) => dateInPeriod(e.expense_date, yearNum, quarter))
        .sort((a, b) => a.expense_date.localeCompare(b.expense_date)),
    [scopedExpenses, yearNum, quarter],
  );
  const periodExpensePublishedTotal = useMemo(
    () =>
      periodExpenseRows
        .filter(isExpensePublished)
        .reduce((s, e) => s + Number(e.amount ?? 0), 0),
    [periodExpenseRows],
  );
  const periodRequestRows = useMemo(
    () =>
      [...scopedRequests]
        .filter((r) => dateInPeriod(r.created_at, yearNum, quarter))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [scopedRequests, yearNum, quarter],
  );

  const cards: ReportCard[] = [
    {
      id: 'summary',
      category: 'overview',
      title: t('admin.reportSummary'),
      navLabel: t('admin.reportSummary'),
      hint: t('admin.reportSummaryDesc'),
      preview: [
        { label: t('admin.apts'), value: String(apts.length) },
        { label: t('admin.sfOutstandingLabel'), value: money(sfSnap.outstanding) },
        { label: t('admin.ukSpend'), value: money(periodExpensePublishedTotal) },
      ],
      build: () => {
        const area = apts.reduce((s, p) => s + Number(p.area_sqm ?? 0), 0);
        const salary = showSalary
          ? staff.filter((s) => s.active).reduce((s, x) => s + Number(x.salary_eur ?? 0), 0)
          : 0;
        const activeReq = periodRequestRows.filter(
          (r) => r.status !== 'выполнена' && r.status !== 'отклонена',
        ).length;
        const summaryKpis = [
          { label: t('admin.apts'), value: String(apts.length) },
          { label: t('form.colArea'), value: `${area.toFixed(1)} ${t('common.sqm')}` },
          { label: t('admin.sfOutstandingLabel'), value: money(sfSnap.outstanding) },
          { label: t('admin.sfOverpaymentLabel'), value: money(sfSnap.overpayment) },
          { label: t('admin.reportCatCapital'), value: moneyOrDash(capitalSnap.outstanding, money, dash) },
          {
            label: t('admin.reportCatUtilities'),
            value: moneyOrDash(utilitiesSnap.combinedDomainOutstanding, money, dash),
          },
          {
            label: t('admin.feeYear'),
            value: (() => {
              const fee = annualSupportFee(area, supportRate);
              return fee == null ? '—' : money(fee);
            })(),
          },
          { label: t('admin.ukSpend'), value: money(periodExpensePublishedTotal) },
          { label: t('admin.activeReq'), value: String(activeReq) },
        ];
        if (showSalary) summaryKpis.push({ label: t('admin.staff'), value: money(salary) });
        const body =
          `<p style="margin:0 0 12px;color:#64748b;font-size:11px;">${escapeHtml(t('admin.reportNoCombinedDebtNote'))}</p>` +
          `<p style="margin:0 0 12px;color:#64748b;font-size:11px;">${escapeHtml(cardFilterNote('summary'))}</p>` +
          kpiGrid(summaryKpis) +
          table(
            showSalary
              ? [t('admin.pdfStaff'), t('admin.pdfRole'), t('admin.pdfSalary')]
              : [t('admin.pdfStaff'), t('admin.pdfRole'), t('admin.status')],
            staff.map((s) =>
              showSalary
                ? [
                    escapeHtml(s.name),
                    escapeHtml(labelStaffRole(s.role, t)),
                    escapeHtml(`${money(Number(s.salary_eur ?? 0))} · ${s.active ? t('admin.pdfActive') : t('admin.pdfInactive')}`),
                  ]
                : [
                    escapeHtml(s.name),
                    escapeHtml(labelStaffRole(s.role, t)),
                    escapeHtml(s.active ? t('admin.pdfActive') : t('admin.pdfInactive')),
                  ]
            )
          );
        return wrapReport(
          t,
          `${t('admin.reportSummary')} · ${periodLabel}`,
          generatedLine(),
          body,
          t('admin.reportCategoryScopeNote'),
          reportBuilding,
        );
      },
    },
    {
      id: 'sf-balance',
      category: 'support_fee',
      title: t('admin.reportCatSupportFee'),
      navLabel: t('admin.reportNavSfBalance'),
      hint: t('admin.reportDomainBalanceHint'),
      preview: (() => {
        const rows = domainBalanceExcelRowsFor('sf-balance');
        return [
          { label: t('admin.apts'), value: String(rows.length) },
          {
            label: t('account.debt'),
            value: money(rows.reduce((s, r) => s + r.debt, 0)),
          },
          {
            label: t('account.overpay'),
            value: money(rows.reduce((s, r) => s + r.overpayment, 0)),
          },
        ];
      })(),
      build: () => buildDomainBalancePdf('sf-balance'),
    },
    {
      id: 'capital-balance',
      category: 'capital',
      title: t('admin.reportCatCapital'),
      navLabel: t('admin.reportNavCapitalBalance'),
      hint: t('admin.reportDomainBalanceHint'),
      preview: (() => {
        const rows = domainBalanceExcelRowsFor('capital-balance');
        return [
          { label: t('admin.apts'), value: String(rows.length) },
          {
            label: t('account.debt'),
            value: money(rows.reduce((s, r) => s + r.debt, 0)),
          },
          {
            label: t('account.overpay'),
            value: money(rows.reduce((s, r) => s + r.overpayment, 0)),
          },
        ];
      })(),
      build: () => buildDomainBalancePdf('capital-balance'),
    },
    {
      id: 'water-balance',
      category: 'utilities',
      title: t('admin.water'),
      navLabel: t('admin.reportNavWaterBalance'),
      hint: t('admin.reportDomainBalanceHint'),
      preview: (() => {
        const rows = domainBalanceExcelRowsFor('water-balance');
        return [
          { label: t('admin.apts'), value: String(rows.length) },
          {
            label: t('account.debt'),
            value: money(rows.reduce((s, r) => s + r.debt, 0)),
          },
          {
            label: t('account.overpay'),
            value: money(rows.reduce((s, r) => s + r.overpayment, 0)),
          },
        ];
      })(),
      build: () => buildDomainBalancePdf('water-balance'),
    },
    {
      id: 'electricity-balance',
      category: 'utilities',
      title: t('admin.electricityFinance'),
      navLabel: t('admin.reportNavElectricityBalance'),
      hint: t('admin.reportDomainBalanceHint'),
      preview: (() => {
        const rows = domainBalanceExcelRowsFor('electricity-balance');
        return [
          { label: t('admin.apts'), value: String(rows.length) },
          {
            label: t('account.debt'),
            value: money(rows.reduce((s, r) => s + r.debt, 0)),
          },
          {
            label: t('account.overpay'),
            value: money(rows.reduce((s, r) => s + r.overpayment, 0)),
          },
        ];
      })(),
      build: () => buildDomainBalancePdf('electricity-balance'),
    },
    {
      id: 'apts',
      category: 'overview',
      title: t('admin.reportApts'),
      navLabel: t('admin.reportNavApts'),
      hint: t('admin.reportAptsExcelHint'),
      preview: [
        { label: t('admin.apts'), value: String(apts.length) },
        { label: t('admin.sfOutstandingLabel'), value: money(sfSnap.outstanding) },
      ],
      build: () => {
        const body =
          `<p style="margin:0 0 12px;color:#64748b;font-size:11px;">${escapeHtml(t('admin.reportNoCombinedDebtNote'))}</p>` +
          `<p style="margin:0 0 12px;color:#64748b;font-size:11px;">${escapeHtml(cardFilterNote('apts'))}</p>` +
          table(
            [
              t('form.colApt'),
              t('form.colOwner'),
              t('admin.reportCatSupportFee'),
              t('admin.reportCatCapital'),
              t('admin.water'),
              t('admin.electricityFinance'),
              t('admin.internet'),
            ],
            apts.map((p) => {
              const br = apartmentCategoryBreakdown({
                supportOutstanding: sfDebt(p),
                capitalOutstanding: scopedCapitalByProperty
                  ? outstandingFromUtilityBalance(scopedCapitalByProperty.get(p.id))
                  : null,
                waterOutstanding: scopedWater
                  ? outstandingFromUtilityBalance(scopedWater.get(p.id))
                  : null,
                electricityOutstanding: scopedElectricity
                  ? outstandingFromUtilityBalance(scopedElectricity.get(p.id))
                  : null,
                internetOutstanding: scopedInternet
                  ? outstandingFromUtilityBalance(scopedInternet.get(p.id))
                  : null,
              });
              return [
                escapeHtml(formatPropertyIdentity(p, t)),
                `<div style="white-space:pre-line;">${escapeHtml(p.owner_name || '—')}</div>`,
                escapeHtml(money(br.supportFee)),
                escapeHtml(moneyOrDash(br.capital, money, dash)),
                escapeHtml(moneyOrDash(br.utilities.water, money, dash)),
                escapeHtml(moneyOrDash(br.utilities.electricity, money, dash)),
                escapeHtml(moneyOrDash(br.utilities.internet, money, dash)),
              ];
            })
          );
        return wrapReport(
          t,
          `${t('admin.reportApts')} · ${periodLabel}`,
          generatedLine(),
          body,
          t('admin.reportCategoryScopeNote'),
          reportBuilding,
        );
      },
    },
    {
      id: 'requests',
      category: 'ops',
      title: t('admin.reportRequests'),
      navLabel: t('admin.reportRequests'),
      hint: t('admin.reportRequestsHint'),
      preview: [{ label: t('admin.pdfRows'), value: String(periodRequestRows.length) }],
      build: () => {
        const rows = periodRequestRows;
        const body =
          `<p style="margin:0 0 12px;color:#64748b;font-size:11px;">${escapeHtml(cardFilterNote('requests'))}</p>` +
          table(
            [t('admin.pdfDate'), t('form.colApt'), t('admin.pdfSubject'), t('form.colStatus'), t('admin.pdfPriority')],
            rows.map((r) => {
              const apt = r.property_id != null ? byId.get(r.property_id) : undefined;
              return [
                escapeHtml(formatOwnerDate(r.created_at)),
                escapeHtml(apt?.apartment_number ?? '—'),
                escapeHtml(r.subject || r.description),
                escapeHtml(labelRequestStatus(r.status, t)),
                escapeHtml(labelPriority(r.priority, t)),
              ];
            })
          );
        return wrapReport(
          t,
          `${t('admin.reportRequests')} · ${periodLabel}`,
          generatedLine(),
          rows.length
            ? body
            : `<p>${escapeHtml(cardFilterNote('requests'))}</p><p>${escapeHtml(t('admin.pdfNoRows'))}</p>`,
          undefined,
          reportBuilding,
        );
      },
    },
  ];

  const cardsById = new Map(cards.map((c) => [c.id, c] as const));
  const selectedCard = cardsById.get(selectedReportId) ?? cards[0]!;
  const groupOptions: Array<{ key: Exclude<ReportGroupScope, 'all'>; title: string }> = [
    { key: 'overview', title: t('admin.reportGroupOverview') },
    { key: 'support_fee', title: t('admin.reportCatSupportFee') },
    { key: 'capital', title: t('admin.reportCatCapital') },
    { key: 'utilities', title: t('admin.reportCatUtilities') },
    { key: 'ops', title: t('admin.reportGroupOps') },
  ];

  return (
    <div className="space-y-3">
      {pdfError ? <AdminInlineAlert tone="danger">{pdfError}</AdminInlineAlert> : null}
      {domainLoadNote ? <AdminInlineAlert tone="warning">{domainLoadNote}</AdminInlineAlert> : null}

      <section className={`${adminCardClass} overflow-hidden`}>
        <div className="flex flex-col lg:flex-row lg:min-h-[36rem]">
          <nav
            className="shrink-0 border-b border-border lg:w-56 lg:border-b-0 lg:border-r"
            aria-label={t('admin.reportsNavHeading')}
          >
            <p className="px-3 pb-1 pt-3 text-[10px] font-medium uppercase tracking-[0.16em] text-muted">
              {t('admin.reportsNavHeading')}
            </p>
            <ul className="flex gap-1 overflow-x-auto px-2 pb-2 lg:flex-col lg:overflow-visible lg:px-2 lg:pb-3">
              {REPORT_NAV_ORDER.map((id) => {
                const card = cardsById.get(id);
                if (!card) return null;
                const Icon = REPORT_ICONS[id];
                const active = selectedReportId === id;
                return (
                  <li key={id} className="shrink-0 lg:w-full">
                    <button
                      type="button"
                      onClick={() => setSelectedReportId(id)}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                        active
                          ? 'bg-accent/10 font-medium text-accent ring-1 ring-inset ring-accent/20 lg:rounded-l-none lg:border-l-2 lg:border-accent lg:ring-0'
                          : 'text-secondary hover:bg-hover/60 hover:text-foreground'
                      }`}
                      aria-current={active ? 'page' : undefined}
                    >
                      <Icon className="h-4 w-4 shrink-0 opacity-80" strokeWidth={1.75} aria-hidden />
                      <span className="truncate">{card.navLabel}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="min-w-0 flex-1 p-4 md:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-foreground">{selectedCard.title}</h2>
                <p className="mt-1 text-sm text-muted">{selectedCard.hint}</p>
              </div>
              <div className="flex flex-wrap gap-2 self-start">
                {reportShowsExcelDownload(selectedCard.id) ? (
                  <AdminSecondaryButton
                    type="button"
                    disabled={busy !== null}
                    className="!shrink-0 gap-1.5"
                    onClick={() => {
                      if (selectedCard.id === 'summary') runHouseSummaryExcel();
                      else if (selectedCard.id === 'apts') runApartmentRegistryExcel();
                      else if (isDomainBalanceReportId(selectedCard.id)) {
                        runDomainBalanceExcel(selectedCard.id);
                      }
                    }}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                    {busy === `${selectedCard.id}-xlsx` ||
                    (selectedCard.id === 'summary' && busy === 'summary-xlsx')
                      ? t('common.preparingExcel')
                      : t('common.downloadExcel')}
                  </AdminSecondaryButton>
                ) : null}
                <AdminSecondaryButton
                  type="button"
                  disabled={busy !== null}
                  className="!shrink-0 gap-1.5"
                  onClick={() =>
                    void run(
                      selectedCard.id,
                      `mkd-${selectedCard.id}-${filterKey}.pdf`,
                      selectedCard.build(),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />
                  {busy === selectedCard.id ? t('common.preparingPdf') : t('common.downloadPdf')}
                </AdminSecondaryButton>
              </div>
            </div>

            {reportShowsDebtSeparationNote(selectedCard.id) ? (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-accent/15 bg-accent/5 px-3 py-2 text-xs text-secondary">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={1.75} aria-hidden />
                <span>{t('admin.reportNoCombinedDebtNote')}</span>
              </div>
            ) : null}

            <div className="mt-4 space-y-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
                {t('admin.reportsDisplaySettings')}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm text-secondary">
                  <span>{t('admin.reportsYear')}</span>
                  <select
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    className={adminFieldClass}
                  >
                    {yearOptions.map((n) => (
                      <option key={n} value={String(n)}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-col gap-1 text-sm text-secondary">
                  <span>{t('admin.reportsScope')}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {[0, 1, 2, 3, 4].map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setQuarter(q)}
                        className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                          quarter === q
                            ? 'border-accent/30 bg-accent-bg text-accent'
                            : 'border-border bg-surface text-secondary hover:bg-hover'
                        }`}
                      >
                        {q === 0
                          ? t('admin.reportsYearly')
                          : t(`admin.reportsQ${q}` as 'admin.reportsQ1')}
                      </button>
                    ))}
                  </div>
                </div>
                {reportShowsApartmentFilter(selectedCard.id) ? (
                  <label className="flex flex-col gap-1 text-sm text-secondary sm:col-span-2">
                    <span>{t('admin.reportsApt')}</span>
                    <select
                      value={propertyScopeRaw}
                      onChange={(e) => setPropertyScopeRaw(e.target.value)}
                      className={adminFieldClass}
                    >
                      <option value="all">{t('admin.reportsAptAll')}</option>
                      {allApts.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {formatPropertyIdentity(p, t)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {reportShowsGroupFilter(selectedCard.id) ? (
                  <label className="flex flex-col gap-1 text-sm text-secondary sm:col-span-2">
                    <span>{t('admin.reportsGroup')}</span>
                    <select
                      value={groupScope}
                      onChange={(e) => setGroupScope(e.target.value as ReportGroupScope)}
                      className={adminFieldClass}
                    >
                      <option value="all">{t('admin.reportsGroupAll')}</option>
                      {groupOptions.map((g) => (
                        <option key={g.key} value={g.key}>
                          {g.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {reportShowsExpenseCategoryFilter(selectedCard.id) ? (
                  <label className="flex flex-col gap-1 text-sm text-secondary sm:col-span-2">
                    <span>{t('admin.expBudgetCategory')}</span>
                    <select
                      value={expenseCategoryScope}
                      onChange={(e) =>
                        setExpenseCategoryScope(e.target.value as ReportExpenseCategoryScope)
                      }
                      className={adminFieldClass}
                    >
                      <option value="all">{t('admin.expCategoryAll')}</option>
                      <option value="none">{t('admin.expBudgetCategoryNone')}</option>
                      {expenseCategoryOptions.map((id) => (
                        <option key={id} value={id}>
                          {expenseCategoryName(id)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
              <p className="text-[11px] leading-snug text-muted">{cardFilterNote(selectedCard.id)}</p>
            </div>

            <div className="mt-5 space-y-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
                {t('admin.reportsIndicators')}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {selectedCard.preview.map((item) => (
                  <div
                    key={`${selectedCard.id}-${item.label}`}
                    className="rounded-xl border border-border bg-surface-secondary/40 px-3 py-2.5"
                  >
                    <div className="text-[11px] text-muted">{item.label}</div>
                    <div className="mt-1 text-base font-semibold tabular-nums text-foreground">
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <p className="mt-4 text-[11px] text-muted">
              {reportShowsExcelDownload(selectedCard.id)
                ? t('admin.reportsExcelWithSettings')
                : t('admin.reportsPdfWithSettings')}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

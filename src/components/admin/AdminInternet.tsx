'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { buildTariffsHref } from '@/lib/tariffs';
import { canSeeInternetAdmin } from '@/lib/internet';
import { formatEur } from '@/lib/utilities';
import { compareApartmentNumbers } from '@/lib/supportFeeRegister';
import {
  AdminMetricCard,
  AdminInlineAlert,
  adminCardClass,
  parseAdminUtilityTab,
  type AdminUtilityTab,
} from '@/components/admin/AdminUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { AdminUtilityFinanceWorkplace } from '@/components/admin/AdminUtilityFinanceWorkplace';
import { AdminInternetConnectionsWorkplace } from '@/components/admin/AdminInternetConnectionsWorkplace';
import { AdminInternetHistoryWorkplace } from '@/components/admin/AdminInternetHistoryWorkplace';
import { AdminEngineerInternet } from '@/components/admin/AdminEngineerInternet';
import type { UtilityModuleTotals } from '@/lib/utilityFinanceRegister';
import type { PropertyIdentityFields } from '@/lib/propertyIdentity';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name: string | null;
};

function firstRow<T>(data: T[] | T | null | undefined): T | null {
  if (!data) return null;
  return Array.isArray(data) ? (data[0] ?? null) : data;
}

const INTERNET_PANEL_TABS: readonly AdminUtilityTab[] = [
  'overview',
  'tasks',
  'connections',
  'payments',
  'history',
];

/**
 * Коммунальные → Интернет: Overview | Заявки | Connections | Payments | History.
 * Internet enable/disable WOs live under Заявки only — not the general claim pool.
 * Финансы → Интернет: payments register only (panel=finance).
 */
export function AdminInternet({
  supabase,
  properties,
  staffRole,
  staffActive = true,
  panel = 'all',
  tab,
  onTabChange,
  focusPropertyId = '',
  onPropertyChange,
  onOpenTasksCountChange,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  staffRole: string;
  staffActive?: boolean | null;
  /** finance = Финансы → Интернет (payments only); all = utilities chrome with tabs */
  panel?: 'finance' | 'operations' | 'all';
  tab?: string | null;
  onTabChange?: (tab: AdminUtilityTab) => void;
  focusPropertyId?: number | '';
  onPropertyChange?: (id: number | '') => void;
  /** Sidebar badge: open internet enable/disable work orders. */
  onOpenTasksCountChange?: (count: number) => void;
}) {
  const { t, locale } = useI18n();
  const pathname = usePathname() || '/admin';
  const canSee = canSeeInternetAdmin(staffRole);

  const sorted = useMemo(
    () =>
      [...properties].sort((a, b) =>
        compareApartmentNumbers(a.apartment_number, b.apartment_number),
      ),
    [properties],
  );

  const [localTab, setLocalTab] = useState<AdminUtilityTab>('overview');
  const [showDebtorsSignal, setShowDebtorsSignal] = useState(0);
  const [connectionFilterSignal, setConnectionFilterSignal] = useState<{
    status: string;
    nonce: number;
  } | null>(null);
  const [moduleTotals, setModuleTotals] = useState<UtilityModuleTotals | null>(null);
  const [fundLoading, setFundLoading] = useState(false);
  const [activeCount, setActiveCount] = useState<number | null>(null);
  const [pendingEnable, setPendingEnable] = useState<number | null>(null);
  const [pendingDisable, setPendingDisable] = useState<number | null>(null);
  const [internetTariffLabel, setInternetTariffLabel] = useState<string | null>(null);
  const [tariffLoading, setTariffLoading] = useState(false);

  const internetTabs = useMemo(() => {
    const items: { id: AdminUtilityTab; label: string }[] = [
      { id: 'overview', label: t('admin.utilTabOverview') },
      { id: 'tasks', label: t('admin.internetTabTasks') },
      { id: 'connections', label: t('admin.internetTabConnections') },
      { id: 'payments', label: t('admin.waterTabPayments') },
      { id: 'history', label: t('admin.waterTabHistory') },
    ];
    // finance stays URL-routable from Финансы nav; not shown in the main tab chrome.
    if (canSee) items.push({ id: 'finance', label: t('admin.utilTabFinance') });
    return items;
  }, [t, canSee]);

  const allowedTabs = useMemo(
    () => internetTabs.map((item) => item.id) as AdminUtilityTab[],
    [internetTabs],
  );
  const activeTab = onTabChange
    ? parseAdminUtilityTab(tab, allowedTabs)
    : parseAdminUtilityTab(localTab, allowedTabs);

  const panelTabs = useMemo(
    () =>
      internetTabs
        .filter((item) => (INTERNET_PANEL_TABS as readonly string[]).includes(item.id))
        .map((item) => {
          const params =
            typeof window !== 'undefined'
              ? new URLSearchParams(window.location.search)
              : new URLSearchParams();
          params.set('section', 'интернет');
          params.set('tab', item.id);
          params.delete('property');
          params.delete('cardProperty');
          params.delete('cardTab');
          return {
            id: item.id,
            label: item.label,
            href: `/admin?${params.toString()}`,
          };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuild when tab changes
    [internetTabs, activeTab],
  );

  function selectTab(next: AdminUtilityTab) {
    if (onTabChange) onTabChange(next);
    else setLocalTab(next);
  }

  useEffect(() => {
    if (!onTabChange) {
      if (!allowedTabs.includes(localTab)) setLocalTab('overview');
      return;
    }
    if (tab && !allowedTabs.includes(tab as AdminUtilityTab)) onTabChange('overview');
  }, [onTabChange, tab, allowedTabs, localTab]);

  const loadFundCards = useCallback(async () => {
    if (!canSee) return;
    setFundLoading(true);
    setTariffLoading(true);
    const [totalsRes, tariffRes] = await Promise.all([
      supabase.rpc('get_internet_fund_totals'),
      supabase.rpc('get_applicable_internet_tariff' as never),
    ]);
    setFundLoading(false);
    setTariffLoading(false);
    if (!totalsRes.error) {
      const row = firstRow(totalsRes.data);
      setActiveCount(row?.active_count != null ? Number(row.active_count) : 0);
      setPendingEnable(row?.pending_enable_count != null ? Number(row.pending_enable_count) : 0);
      setPendingDisable(row?.pending_disable_count != null ? Number(row.pending_disable_count) : 0);
    }
    if (!tariffRes.error) {
      const tariffRow = firstRow(tariffRes.data as Record<string, unknown>[] | null);
      const ratesRaw = tariffRow?.rates;
      const rates =
        ratesRaw && typeof ratesRaw === 'object' && !Array.isArray(ratesRaw)
          ? (ratesRaw as Record<string, unknown>)
          : null;
      const price = rates?.package_30 ?? rates?.month ?? null;
      setInternetTariffLabel(
        price != null && Number.isFinite(Number(price))
          ? `${formatEur(Number(price), locale)} / ${t('admin.internetTariffPerMonth')}`
          : null,
      );
    } else {
      setInternetTariffLabel(null);
    }
  }, [canSee, locale, supabase, t]);

  useEffect(() => {
    void loadFundCards();
  }, [loadFundCards]);

  function internetTariffHref() {
    const liveSearch =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).toString() : '';
    return buildTariffsHref({
      tariffKey: 'internet',
      tab: 'current',
      returnSearch: liveSearch,
      pathname,
    });
  }

  function goFillUk() {
    window.location.assign('/admin?section=%D0%BD%D0%B0%D1%81%D1%82%D1%80%D0%BE%D0%B9%D0%BA%D0%B8');
  }

  const moduleDebtEur = moduleTotals ? Math.max(0, Number(moduleTotals.balanceEur) || 0) : 0;
  const moduleHasDebt = moduleDebtEur > 0;
  const moduleBalanceCard = {
    value: moduleTotals
      ? formatEur(moduleDebtEur, locale)
      : fundLoading
        ? t('common.loading')
        : '—',
    secondary: moduleTotals
      ? `${moduleHasDebt ? t('admin.balDebt') : t('account.noDebt')} · ${t('admin.utilRegBalanceComplex')}`
      : t('admin.utilRegBalanceComplexLoading'),
    alert: Boolean(moduleTotals && moduleHasDebt),
  };

  if (!canSee) {
    return <AdminInlineAlert tone="warning">{t('admin.capitalNoAccess')}</AdminInlineAlert>;
  }

  // Финансы → Интернет: same payments register as Коммунальные → Интернет → Оплаты
  // (shared AdminUtilityFinanceWorkplace), without module tabs / overview chrome.
  // Independent URL filter namespace (ff*) — shared financial data, separate nav state.
  if (panel === 'finance' || activeTab === 'finance') {
    return (
      <div className="space-y-3">
        <AdminUtilityFinanceWorkplace
          service="internet"
          supabase={supabase}
          properties={sorted}
          canOperate={canSee}
          focusPropertyId={focusPropertyId ?? ''}
          onPropertyChange={onPropertyChange}
          listPaymentAction
          urlFilterNs="ff"
          registerRowOpensCard={false}
          ledgerKinds={['payment', 'payment_reversal']}
          onModuleTotals={setModuleTotals}
        />
      </div>
    );
  }

  // Legacy tab=operations deep-link → connections.
  const effectiveTab =
    panel === 'operations'
      ? 'connections'
      : (INTERNET_PANEL_TABS as readonly string[]).includes(activeTab)
        ? activeTab
        : 'overview';

  function renderOverviewCards() {
    return (
      <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-3">
        <div
          className={`${adminCardClass} flex h-full min-h-[5.5rem] w-full flex-col items-center justify-center px-3 py-2.5 text-center`}
        >
          <span className="text-xs text-muted">{t('admin.currentTariff')}</span>
          {internetTariffLabel ? (
            <>
              <Link
                href={internetTariffHref()}
                className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums leading-none text-accent underline-offset-2 hover:underline"
              >
                {tariffLoading ? t('common.loading') : internetTariffLabel}
              </Link>
              <Link
                href={internetTariffHref()}
                className="mt-1 text-xs font-medium text-accent underline-offset-2 hover:underline"
              >
                {t('admin.utilRegOpenTariff')}
              </Link>
            </>
          ) : (
            <>
              <span className="mt-1 whitespace-nowrap text-xl font-semibold tabular-nums leading-none">
                {tariffLoading ? t('common.loading') : '—'}
              </span>
              <span className="mt-1 text-xs text-secondary">{t('admin.noTariff')}</span>
            </>
          )}
        </div>

        <div
          className={`${adminCardClass} flex h-full min-h-[5.5rem] w-full flex-col items-center justify-center px-3 py-2.5 text-center`}
        >
          <span className="text-xs text-muted">{t('admin.internetTabConnections')}</span>
          <button
            type="button"
            className="mt-1 text-xl font-semibold tabular-nums leading-none text-foreground hover:text-accent"
            onClick={() =>
              setConnectionFilterSignal({ status: 'active', nonce: Date.now() })
            }
          >
            {fundLoading || activeCount == null ? t('common.loading') : String(activeCount)}
          </button>
          <span className="mt-0.5 text-xs text-secondary">{t('admin.internetActiveConnections')}</span>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
            <button
              type="button"
              className="hover:text-accent hover:underline"
              onClick={() => selectTab('tasks')}
            >
              {t('admin.internetPendingEnable')}:{' '}
              {fundLoading || pendingEnable == null ? '—' : String(pendingEnable)}
            </button>
            <span aria-hidden>•</span>
            <button
              type="button"
              className="hover:text-accent hover:underline"
              onClick={() => selectTab('tasks')}
            >
              {t('admin.internetPendingDisable')}:{' '}
              {fundLoading || pendingDisable == null ? '—' : String(pendingDisable)}
            </button>
          </div>
        </div>

        <AdminMetricCard
          label={t('admin.utilRegInternetBalance')}
          value={moduleBalanceCard.value}
          secondary={moduleBalanceCard.secondary}
          alert={moduleBalanceCard.alert}
          align="center"
          aria-label={t('admin.utilRegShowDebtors')}
          onClick={() => setShowDebtorsSignal((n) => n + 1)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <SectionPanelTabs
        aria-label={t('admin.internet')}
        value={effectiveTab}
        onChange={(id) => selectTab(id as AdminUtilityTab)}
        items={panelTabs}
      />

      {effectiveTab === 'overview' ? (
        <>
          {renderOverviewCards()}
          <AdminUtilityFinanceWorkplace
            service="internet"
            supabase={supabase}
            properties={sorted}
            canOperate={canSee}
            focusPropertyId={focusPropertyId ?? ''}
            onPropertyChange={onPropertyChange}
            urlFilterNs="uf"
            registerRowOpensCard={false}
            showDebtorsSignal={showDebtorsSignal}
            connectionFilterSignal={connectionFilterSignal}
            onModuleTotals={setModuleTotals}
          />
        </>
      ) : null}

      {effectiveTab === 'tasks' ? (
        <AdminEngineerInternet
          supabase={supabase}
          locale={locale}
          properties={sorted as PropertyIdentityFields[]}
          onOpenCountChange={onOpenTasksCountChange}
        />
      ) : null}

      {effectiveTab === 'connections' ? (
        <AdminInternetConnectionsWorkplace
          supabase={supabase}
          properties={sorted}
          staffRole={staffRole}
          staffActive={staffActive}
        />
      ) : null}

      {effectiveTab === 'payments' ? (
        <AdminUtilityFinanceWorkplace
          service="internet"
          supabase={supabase}
          properties={sorted}
          canOperate={canSee}
          focusPropertyId={focusPropertyId ?? ''}
          onPropertyChange={onPropertyChange}
          listPaymentAction
          urlFilterNs="uf"
          registerRowOpensCard={false}
          ledgerKinds={['payment', 'payment_reversal']}
          onModuleTotals={setModuleTotals}
        />
      ) : null}

      {effectiveTab === 'history' ? (
        <AdminInternetHistoryWorkplace
          supabase={supabase}
          properties={sorted}
          canOperate={canSee}
          onFillUk={goFillUk}
        />
      ) : null}
    </div>
  );
}

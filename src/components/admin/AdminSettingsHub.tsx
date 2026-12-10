'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  LayoutDashboard,
  Building2,
  Boxes,
  KeyRound,
  Bell,
  Wallet,
  Shield,
  Puzzle,
} from 'lucide-react';
import {
  AdminTabBar,
  AdminToggle,
  adminCardClass,
  adminBtnSecondaryClass,
} from '@/components/admin/AdminUi';
import { AdminBuildingProfile } from '@/components/admin/AdminBuildingProfile';
import { AdminComplexBranding } from '@/components/admin/AdminComplexBranding';
import { AdminInitialSetup } from '@/components/admin/AdminInitialSetup';
import { parseModuleCatalogFilter } from '@/components/admin/AdminModuleCatalogPanel';
import { NotificationPreferencesPanel } from '@/components/notifications/NotificationPreferencesPanel';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

export const SETTINGS_TABS = [
  'hub',
  'complex',
  'modules',
  'access',
  'notify',
  'finance',
  'security',
] as const;

/** Field/owner personal settings: no Overview launcher (it only duplicated these two). */
export const PERSONAL_SETTINGS_TABS = ['notify', 'security'] as const;

export type SettingsTabId = (typeof SETTINGS_TABS)[number];
export type PersonalSettingsTabId = (typeof PERSONAL_SETTINGS_TABS)[number];

export function parseSettingsTab(raw: string | null | undefined): SettingsTabId {
  const v = String(raw ?? '').trim();
  if ((SETTINGS_TABS as readonly string[]).includes(v)) return v as SettingsTabId;
  return 'hub';
}

export function parsePersonalSettingsTab(
  raw: string | null | undefined,
): PersonalSettingsTabId {
  const v = String(raw ?? '').trim();
  if ((PERSONAL_SETTINGS_TABS as readonly string[]).includes(v)) {
    return v as PersonalSettingsTabId;
  }
  // Legacy ?tab=hub (and unknown) → notifications.
  return 'notify';
}

type OverviewCardKey = string;

type Props = {
  t: (key: string) => string;
  supabase: SupabaseClient<Database>;
  canManageCriticalAccess: boolean;
  canChangeBuildingModules: boolean;
  moduleFilter?: string | null;
  onModulesChanged?: () => void;
  activeTab: SettingsTabId;
  onTabChange: (tab: SettingsTabId) => void;
  onNavigateSection: (section: string) => void;
  /** Field/finance staff: personal settings only (hide complex/modules/access/finance cards). */
  personalOnly?: boolean;
  /** Personal notification catalog filter for this cabinet role. */
  personalRoleHint?: 'engineer' | 'gardener' | 'cleaner' | 'accountant' | 'staff';
  overviewCards: {
    key: OverviewCardKey;
    label: string;
    enabled: boolean;
    onToggle: (next: boolean) => void;
  }[];
};

function HubCard({
  title,
  lead,
  actionLabel,
  onClick,
}: {
  title: string;
  lead: string;
  actionLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${adminCardClass} flex w-full flex-col p-4 text-left transition hover:bg-hover/40`}
    >
      <span className="text-[15px] font-semibold text-foreground">{title}</span>
      <span className="mt-1 text-xs text-secondary">{lead}</span>
      <span className="mt-3 text-sm font-medium text-accent">{actionLabel} →</span>
    </button>
  );
}

function HubRow({
  title,
  lead,
  icon: Icon,
  onClick,
  className = '',
}: {
  title: string;
  lead: string;
  icon: LucideIcon;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-[12px] border border-border bg-surface px-3 py-3 text-left transition hover:bg-hover/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${className}`.trim()}
    >
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-bg text-accent">
        <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block text-xs text-secondary">{lead}</span>
      </span>
      <span className="shrink-0 text-muted" aria-hidden>
        →
      </span>
    </button>
  );
}

export function AdminSettingsHub({
  t,
  supabase,
  canManageCriticalAccess,
  canChangeBuildingModules,
  moduleFilter = 'all',
  onModulesChanged,
  activeTab,
  onTabChange,
  onNavigateSection,
  personalOnly = false,
  personalRoleHint = 'engineer',
  overviewCards,
}: Props) {
  const visibleTabs = personalOnly
    ? (PERSONAL_SETTINGS_TABS as readonly SettingsTabId[])
    : SETTINGS_TABS;
  const tabs = visibleTabs.map((id) => {
    const icons = {
      hub: LayoutDashboard,
      complex: Building2,
      modules: Boxes,
      access: KeyRound,
      notify: Bell,
      finance: Wallet,
      security: Shield,
    } as const;
    const labels = {
      hub: t('admin.settingsTabHub'),
      complex: t('admin.settingsTabComplex'),
      modules: t('admin.settingsTabModules'),
      access: t('admin.settingsTabAccess'),
      notify: t('admin.settingsTabNotify'),
      finance: t('admin.settingsTabFinance'),
      security: t('admin.settingsTabSecurity'),
    } as const;
    return {
      id,
      label: labels[id],
      icon: icons[id],
      href: `/admin?section=${encodeURIComponent('настройки')}&tab=${encodeURIComponent(id)}`,
    };
  });

  let body: ReactNode = null;

  // Personal cabinets never show Overview — resolve legacy hub to notify below.
  if (personalOnly && (activeTab === 'hub' || activeTab === 'complex' || activeTab === 'modules' || activeTab === 'access' || activeTab === 'finance')) {
    // Fall through: page should rewrite URL; render notify as safe default.
    body = (
      <NotificationPreferencesPanel
        supabase={supabase}
        t={t}
        roleHint={personalRoleHint}
        compact
      />
    );
  } else if (activeTab === 'hub') {
    body = (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <HubRow
            title={t('admin.settingsTabComplex')}
            lead={t('admin.settingsHubComplexLead')}
            icon={Building2}
            onClick={() => onTabChange('complex')}
          />
          <HubRow
            title={t('admin.settingsTabModules')}
            lead={t('admin.settingsHubModulesLead')}
            icon={Boxes}
            onClick={() => onTabChange('modules')}
          />
          <HubRow
            title={t('admin.settingsTabAccess')}
            lead={t('admin.settingsHubAccessLead')}
            icon={KeyRound}
            onClick={() => onTabChange('access')}
          />
          <HubRow
            title={t('admin.settingsTabNotify')}
            lead={t('admin.settingsHubNotifyLead')}
            icon={Bell}
            onClick={() => onNavigateSection('уведомления')}
          />
          <HubRow
            title={t('admin.settingsTabFinance')}
            lead={t('admin.settingsHubFinanceLead')}
            icon={Wallet}
            onClick={() => onTabChange('finance')}
          />
          <HubRow
            title={t('admin.settingsTabSecurity')}
            lead={t('admin.settingsHubSecurityLead')}
            icon={Shield}
            onClick={() => onTabChange('security')}
          />
        </div>
        {canManageCriticalAccess ? (
          <HubRow
            title={t('admin.is1Title')}
            lead={t('admin.settingsHubInitialSetupLead')}
            icon={Puzzle}
            onClick={() => onNavigateSection('начальная_настройка')}
          />
        ) : null}
      </div>
    );
  } else if (activeTab === 'complex') {
    body = (
      <div className="space-y-6">
        <section className="space-y-3">
          <div className="px-0.5">
            <h3 className="text-base font-semibold text-foreground">
              {t('admin.settingsWorkspace')}
            </h3>
            <p className="mt-1 max-w-xl text-sm text-secondary">
              {t('admin.settingsWorkspaceHint')}
            </p>
          </div>
          {overviewCards.length === 0 ? (
            <div className="rounded-[12px] border border-border px-4 py-5">
              <p className="text-sm text-muted">{t('admin.settingsWorkspaceEmpty')}</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {overviewCards.map((card) => (
                <div
                  key={card.key}
                  className={`flex items-start justify-between gap-3 rounded-[12px] border border-border p-4 ${
                    card.enabled ? 'ring-1 ring-accent/20' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-foreground">{card.label}</p>
                    <p className="mt-1 text-xs text-muted">
                      {card.enabled
                        ? t('admin.settingsWorkspaceOn')
                        : t('admin.settingsWorkspaceOff')}
                    </p>
                  </div>
                  <AdminToggle
                    checked={card.enabled}
                    label={card.label}
                    onChange={card.onToggle}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="space-y-3 rounded-[12px] border border-border p-4">
          <h3 className="text-sm font-semibold text-foreground">
            {t('admin.settingsComplexDataTitle')}
          </h3>
          <p className="text-sm text-secondary">{t('admin.settingsComplexDataLead')}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={adminBtnSecondaryClass}
              onClick={() => onNavigateSection('книга')}
            >
              {t('admin.settingsComplexOpenBook')}
            </button>
            {canManageCriticalAccess ? (
              <button
                type="button"
                className={adminBtnSecondaryClass}
                onClick={() => onNavigateSection('начальная_настройка')}
              >
                {t('admin.is1Title')}
              </button>
            ) : null}
          </div>
        </section>
        <AdminComplexBranding
          supabase={supabase}
          t={t}
          canEdit={canManageCriticalAccess}
        />
        <AdminBuildingProfile
          supabase={supabase}
          t={t}
          canEdit={canManageCriticalAccess}
        />
      </div>
    );
  } else if (activeTab === 'modules') {
    body = canChangeBuildingModules ? (
      <AdminInitialSetup
        supabase={supabase}
        t={t}
        defaultFilter={parseModuleCatalogFilter(moduleFilter)}
        embedded
        onModulesChanged={onModulesChanged}
      />
    ) : (
      <div className="rounded-[12px] border border-border px-4 py-5">
        <p className="text-sm text-muted">{t('admin.feeAdminOnlyRate')}</p>
      </div>
    );
  } else if (activeTab === 'access') {
    body = (
      <div className="grid gap-3 sm:grid-cols-2">
        <HubCard
          title={t('admin.staff')}
          lead={t('admin.settingsAccessStaffLead')}
          actionLabel={t('admin.settingsHubOpen')}
          onClick={() => onNavigateSection('персонал')}
        />
        <HubCard
          title={t('admin.uaTitle')}
          lead={t('admin.settingsAccessUaLead')}
          actionLabel={t('admin.settingsHubOpen')}
          onClick={() => onNavigateSection('активация')}
        />
      </div>
    );
  } else if (activeTab === 'notify') {
    if (personalOnly) {
      body = (
        <NotificationPreferencesPanel
          supabase={supabase}
          t={t}
          roleHint={personalRoleHint}
          compact
        />
      );
    } else {
      // Legacy tab — page redirects to section=уведомления; keep a soft pointer if redirect lags.
      body = (
        <div className="space-y-3 rounded-[12px] border border-border p-4">
          <p className="text-[15px] font-semibold text-foreground">{t('admin.settingsTabNotify')}</p>
          <p className="text-sm text-secondary">{t('admin.settingsHubNotifyLead')}</p>
          <button
            type="button"
            className={adminBtnSecondaryClass}
            onClick={() => onNavigateSection('уведомления')}
          >
            {t('admin.settingsHubOpen')} →
          </button>
        </div>
      );
    }
  } else if (activeTab === 'finance') {
    body = (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <HubCard
          title={t('admin.tariffsCore')}
          lead={t('admin.settingsFinanceTariffsLead')}
          actionLabel={t('admin.settingsHubOpen')}
          onClick={() => onNavigateSection('тарифы')}
        />
        <HubCard
          title={t('admin.fee')}
          lead={t('admin.settingsFinanceFeeLead')}
          actionLabel={t('admin.settingsHubOpen')}
          onClick={() => onNavigateSection('такса')}
        />
        <HubCard
          title={t('admin.capital')}
          lead={t('admin.settingsFinanceCapitalLead')}
          actionLabel={t('admin.settingsHubOpen')}
          onClick={() => onNavigateSection('капремонт')}
        />
        <HubCard
          title={t('admin.budget')}
          lead={t('admin.settingsFinanceBudgetLead')}
          actionLabel={t('admin.settingsHubOpen')}
          onClick={() => onNavigateSection('бюджет')}
        />
      </div>
    );
  } else if (activeTab === 'security') {
    body = personalOnly ? (
      <div className="space-y-2 rounded-[12px] border border-border p-4">
        <p className="text-[15px] font-semibold text-foreground">
          {t('admin.settingsTabSecurity')}
        </p>
        <p className="text-sm text-secondary">{t('admin.settingsPersonalSecurityLead')}</p>
        <p className="text-xs text-muted">{t('admin.settingsPersonalSecurityHint')}</p>
      </div>
    ) : (
      <div className="grid gap-3 sm:grid-cols-2">
        <HubCard
          title={t('admin.platformTitle')}
          lead={t('admin.settingsSecurityPlatformLead')}
          actionLabel={t('admin.settingsHubOpen')}
          onClick={() => onNavigateSection('платформа')}
        />
        <div className="space-y-2 rounded-[12px] border border-border p-4">
          <p className="text-[15px] font-semibold text-foreground">
            {t('admin.settingsSecurityTechTitle')}
          </p>
          <p className="text-sm text-secondary">{t('admin.settingsSecurityTechLead')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <p className="text-sm text-secondary">
        {t(personalOnly ? 'admin.settingsPersonalLead' : 'admin.settingsLead')}
      </p>
      <section className={`${adminCardClass} space-y-4 p-3 md:p-5`}>
        <AdminTabBar
          aria-label={t('admin.settingsTitle')}
          tabs={tabs}
          active={activeTab}
          onChange={(id) =>
            onTabChange(
              personalOnly ? parsePersonalSettingsTab(id) : parseSettingsTab(id),
            )
          }
          className="border-0 bg-transparent p-0 shadow-none"
        />
        <div className="border-t border-border pt-4">{body}</div>
      </section>
    </div>
  );
}

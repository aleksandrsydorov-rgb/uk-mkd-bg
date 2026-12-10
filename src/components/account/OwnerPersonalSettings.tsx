'use client';

import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { NotificationPreferencesPanel } from '@/components/notifications/NotificationPreferencesPanel';
import { PillTabs } from '@/components/account/ownerUi';

type SettingsTab = 'notify' | 'security';

/** Owner settings match staff personal cabinets: notifications + security, no Overview hub. */
export function OwnerPersonalSettings({
  supabase,
  t,
}: {
  supabase: SupabaseClient<Database>;
  t: (key: string) => string;
}) {
  const [tab, setTab] = useState<SettingsTab>('notify');

  return (
    <div className="min-w-0 space-y-4">
      <p className="text-sm text-secondary">{t('admin.settingsPersonalLead')}</p>
      <PillTabs
        aria-label={t('account.navSettings')}
        value={tab}
        onChange={setTab}
        items={[
          { id: 'notify', label: t('admin.settingsTabNotify') },
          { id: 'security', label: t('admin.settingsTabSecurity') },
        ]}
      />
      {tab === 'notify' ? (
        <NotificationPreferencesPanel supabase={supabase} t={t} roleHint="owner" />
      ) : (
        <div className="space-y-2 rounded-[12px] border border-border p-4">
          <p className="text-[15px] font-semibold text-foreground">
            {t('admin.settingsTabSecurity')}
          </p>
          <p className="text-sm text-secondary">{t('admin.settingsPersonalSecurityLead')}</p>
          <p className="text-xs text-muted">{t('admin.settingsPersonalSecurityHint')}</p>
        </div>
      )}
    </div>
  );
}

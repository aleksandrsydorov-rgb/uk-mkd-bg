'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';

export type EngineerReadingUtility = 'water' | 'electricity';

export function AdminEngineerReadings({
  utility,
  onUtilityChange,
  waterPanel,
  electricityPanel,
}: {
  utility: EngineerReadingUtility;
  onUtilityChange: (next: EngineerReadingUtility) => void;
  waterPanel: ReactNode;
  electricityPanel: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <p className="text-sm text-secondary">{t('admin.engineerReadingsLead')}</p>
      <SectionPanelTabs
        aria-label={t('admin.readingsNav')}
        items={[
          { id: 'water', label: t('admin.water') },
          { id: 'electricity', label: t('admin.electricityFinance') },
        ]}
        value={utility}
        onChange={(id) => onUtilityChange(id === 'electricity' ? 'electricity' : 'water')}
      />
      {utility === 'electricity' ? electricityPanel : waterPanel}
    </div>
  );
}

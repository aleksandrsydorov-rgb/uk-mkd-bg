'use client';

import { useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import type { ApartmentFinanceSectionKey } from '@/lib/apartmentFinanceSummary';
import { formatPropertyIdentity, type PropertyIdentityFields } from '@/lib/propertyIdentity';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import {
  HistoryJournalFilterBar,
  HistoryJournalKindFilter,
  type WaterFinanceKindFilter,
} from '@/components/admin/HistoryJournalFilterBar';
import { AdminSupportFeeApartmentFinanceHistory } from '@/components/admin/AdminSupportFeeApartmentFinanceHistory';
import { AdminCapitalApartmentFinanceHistory } from '@/components/admin/AdminCapitalApartmentFinanceHistory';
import { AdminWaterApartmentFinanceHistory } from '@/components/admin/AdminWaterApartmentFinanceHistory';
import { AdminElectricityApartmentFinanceHistory } from '@/components/admin/AdminElectricityApartmentFinanceHistory';
import { AdminInternetApartmentFinanceHistory } from '@/components/admin/AdminInternetApartmentFinanceHistory';
import { adminFieldClass } from '@/components/admin/AdminUi';
import type { CapitalLedgerKindFilter } from '@/lib/capitalRepairUi';

/**
 * Opens one apartment’s module finance journal in WorkplaceCardShell —
 * without navigating into the module History register.
 */
export function AdminApartmentFinanceHistoryShell({
  open,
  supabase,
  property,
  sectionKey,
  onClose,
  onFillUk,
}: {
  open: boolean;
  supabase: SupabaseClient<Database>;
  property: PropertyIdentityFields & { id: number; apartment_number?: string | number | null };
  sectionKey: ApartmentFinanceSectionKey;
  onClose: () => void;
  onFillUk?: () => void;
}) {
  const { t } = useI18n();
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [kindFilter, setKindFilter] = useState<WaterFinanceKindFilter>('all');
  const [capitalKind, setCapitalKind] = useState<CapitalLedgerKindFilter>('all');

  const sectionLabel = useMemo(() => {
    switch (sectionKey) {
      case 'support_fee':
        return t('admin.supportFee');
      case 'capital':
        return t('account.financeTabCapital');
      case 'water':
        return t('admin.water');
      case 'electricity':
        return t('admin.tabElectricity');
      case 'internet':
        return t('admin.tabInternet');
    }
  }, [sectionKey, t]);

  const title = `${formatPropertyIdentity(property, t)} · ${sectionLabel}`;

  const hint = useMemo(() => {
    switch (sectionKey) {
      case 'support_fee':
        return t('admin.feeHistoryFinanceLead');
      case 'capital':
        return t('admin.capitalOpsHistoryHint');
      case 'water':
        return t('admin.waterHistoryFinanceLead');
      case 'electricity':
        return t('admin.elHistoryFinanceLead');
      case 'internet':
        return t('admin.internetHistoryFinanceLead');
      default:
        return t('admin.aptFinanceOpenHistory', { section: sectionLabel });
    }
  }, [sectionKey, sectionLabel, t]);

  const journal = (() => {
    const common = {
      supabase,
      propertyId: property.id,
      onFillUk,
      periodFrom,
      periodTo,
    };
    switch (sectionKey) {
      case 'support_fee':
        return (
          <AdminSupportFeeApartmentFinanceHistory
            {...common}
            apartmentNumber={
              property.apartment_number != null ? String(property.apartment_number) : null
            }
            kindFilter={kindFilter}
          />
        );
      case 'capital':
        return (
          <AdminCapitalApartmentFinanceHistory {...common} kindFilter={capitalKind} />
        );
      case 'water':
        return <AdminWaterApartmentFinanceHistory {...common} kindFilter={kindFilter} />;
      case 'electricity':
        return <AdminElectricityApartmentFinanceHistory {...common} kindFilter={kindFilter} />;
      case 'internet':
        return <AdminInternetApartmentFinanceHistory {...common} kindFilter={kindFilter} />;
    }
  })();

  const kindExtra =
    sectionKey === 'capital' ? (
      <label className="block text-xs text-muted">
        {t('admin.capitalLedgerFilter')}
        <select
          className={`${adminFieldClass} mt-1 block w-[11rem] min-h-10 shrink-0`}
          value={capitalKind}
          onChange={(e) => setCapitalKind(e.target.value as CapitalLedgerKindFilter)}
        >
          <option value="all">{t('admin.capitalFilterAll')}</option>
          <option value="charge">{t('admin.kindCharge')}</option>
          <option value="payment">{t('admin.kindPayment')}</option>
          <option value="adjustment">{t('admin.capitalFilterAdj')}</option>
        </select>
      </label>
    ) : (
      <HistoryJournalKindFilter value={kindFilter} onChange={setKindFilter} />
    );

  return (
    <WorkplaceCardShell
      open={open}
      title={title}
      entityKey={`${sectionKey}-${property.id}`}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <div className="space-y-3">
        <HistoryJournalFilterBar
          periodFrom={periodFrom}
          periodTo={periodTo}
          onPeriodFromChange={setPeriodFrom}
          onPeriodToChange={setPeriodTo}
          onClear={() => {
            setPeriodFrom('');
            setPeriodTo('');
            setKindFilter('all');
            setCapitalKind('all');
          }}
          clearActive={Boolean(
            periodFrom ||
              periodTo ||
              kindFilter !== 'all' ||
              (sectionKey === 'capital' && capitalKind !== 'all'),
          )}
          extra={kindExtra}
          hint={<p>{hint}</p>}
        />
        {journal}
      </div>
    </WorkplaceCardShell>
  );
}

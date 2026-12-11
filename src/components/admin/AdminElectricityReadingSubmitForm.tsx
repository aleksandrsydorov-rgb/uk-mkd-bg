'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatKwh, todayIsoDate } from '@/lib/utilities';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { formatSectionBlock } from '@/lib/utilityModuleRegister';
import { displayElectricityMeterNumber } from '@/lib/electricity';
import { electricitySubmitMeterAmbiguous } from '@/lib/electricityReadingsRegister';
import {
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminFieldClass,
} from '@/components/admin/AdminUi';
import { ApartmentCombobox } from '@/components/admin/ApartmentCombobox';
import { AppDateInput } from '@/components/ui/AppDateInput';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

type MeterOption = {
  id: string;
  meter_number: string | null;
};

/**
 * Shared electricity reading submit fields — toolbar shell and row popup.
 * Parent owns RPC / rights. Multi-meter apartments require an explicit meter_id.
 */
export function AdminElectricityReadingSubmitForm({
  mode,
  properties,
  propertyId,
  onPropertyChange,
  meters,
  selectedMeterId,
  onMeterChange,
  lastKnownDay,
  lastKnownNight,
  submitDay,
  onSubmitDayChange,
  submitNight,
  onSubmitNightChange,
  submitDate,
  onSubmitDateChange,
  busy,
  metersLoading = false,
  canSubmit,
  onSubmit,
  onCancel,
  onGoToMeters,
  formError = null,
}: {
  mode: 'picker' | 'locked';
  properties: PropertyOption[];
  propertyId: number | '';
  onPropertyChange: (id: number | '') => void;
  meters: MeterOption[];
  selectedMeterId: string;
  onMeterChange: (id: string) => void;
  lastKnownDay: number | null;
  lastKnownNight: number | null;
  submitDay: string;
  onSubmitDayChange: (v: string) => void;
  submitNight: string;
  onSubmitNightChange: (v: string) => void;
  submitDate: string;
  onSubmitDateChange: (v: string) => void;
  busy: boolean;
  metersLoading?: boolean;
  canSubmit: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  onGoToMeters?: () => void;
  /** Kept for call-site compatibility; charge path uses meter billing_subject server-side. */
  supabase?: SupabaseClient<Database>;
  formError?: string | null;
}) {
  const { t, locale } = useI18n();
  const fieldClass = adminFieldClass;
  const selected = propertyId === '' ? null : properties.find((p) => p.id === propertyId) ?? null;
  const activeMeters = meters;
  const noMeter = propertyId !== '' && !metersLoading && activeMeters.length === 0;
  const multiMeter = !metersLoading && activeMeters.length > 1;
  const selectedMeter = selectedMeterId
    ? activeMeters.find((m) => m.id === selectedMeterId) ?? null
    : activeMeters.length === 1
      ? activeMeters[0]
      : null;
  const meterReady =
    !metersLoading && !noMeter && (activeMeters.length === 1 || Boolean(selectedMeter));
  const needMeterPick = electricitySubmitMeterAmbiguous(
    activeMeters,
    selectedMeterId || (activeMeters.length === 1 ? activeMeters[0]?.id : ''),
  );
  const meterNumberLabel =
    displayElectricityMeterNumber(selectedMeter?.meter_number) ||
    (activeMeters.length === 1
      ? displayElectricityMeterNumber(activeMeters[0]?.meter_number)
      : '') ||
    '';

  // Charge path follows meter.billing_subject (set on Счётчики), not apartment ownership.
  const chargeBlockers: string[] = [];
  if (needMeterPick) chargeBlockers.push(t('admin.elReadingsNeedMeter'));

  const canSend =
    canSubmit &&
    propertyId !== '' &&
    meterReady &&
    !needMeterPick &&
    !busy;

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {mode === 'picker' ? (
        <label className="block text-xs text-muted">
          {t('admin.pickProperty')}
          <ApartmentCombobox
            className="mt-1"
            properties={properties}
            value={propertyId}
            onChange={onPropertyChange}
          />
        </label>
      ) : selected ? (
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-[11px] text-muted">{t('admin.utilFinApartment')}</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              {formatPropertyIdentity(selected, t)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted">{t('admin.utilRegColSection')}</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              {formatSectionBlock(selected.section_code ?? '', selected.block_code ?? '')}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted">{t('account.elMeterNumber')}</dt>
            <dd className="mt-0.5 font-medium text-foreground">{meterNumberLabel || '—'}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted">{t('admin.waterReadingsLastKnown')}</dt>
            <dd className="mt-0.5 tabular-nums text-foreground">
              {t('admin.utilRegHdrDayKwh')}:{' '}
              {lastKnownDay == null ? '—' : formatKwh(lastKnownDay, locale)}
              {' · '}
              {t('admin.utilRegHdrNightKwh')}:{' '}
              {lastKnownNight == null ? '—' : formatKwh(lastKnownNight, locale)}
            </dd>
          </div>
        </dl>
      ) : null}

      {metersLoading ? <p className="text-sm text-muted">{t('common.loading')}</p> : null}

      {noMeter ? (
        <AdminInlineAlert tone="warning">
          <p>{t('admin.elReadingsNoMeterExplain')}</p>
          {onGoToMeters ? (
            <button
              type="button"
              className="mt-2 text-sm font-medium text-accent underline-offset-2 hover:underline"
              onClick={onGoToMeters}
            >
              {t('admin.waterReadingsGoToMeters')}
            </button>
          ) : null}
        </AdminInlineAlert>
      ) : null}

      {mode === 'picker' && propertyId !== '' && activeMeters.length === 1 ? (
        <p className="text-sm text-secondary">
          {t('account.elMeterNumber')}:{' '}
          <span className="font-medium text-foreground">
            {displayElectricityMeterNumber(activeMeters[0]?.meter_number) || '—'}
          </span>
          {' · '}
          {t('admin.waterReadingsLastKnown')}:{' '}
          <span className="tabular-nums font-medium text-foreground">
            {lastKnownDay == null ? '—' : formatKwh(lastKnownDay, locale)}
            {' / '}
            {lastKnownNight == null ? '—' : formatKwh(lastKnownNight, locale)}
          </span>
        </p>
      ) : null}

      {mode === 'picker' && multiMeter ? (
        <label className="block text-xs text-muted">
          {t('admin.waterReadingsPickMeter')}
          <select
            className={`mt-1 block w-full ${fieldClass}`}
            value={selectedMeterId}
            onChange={(e) => onMeterChange(e.target.value)}
            disabled={busy}
            required
          >
            <option value="">{t('admin.waterReadingsPickMeterPh')}</option>
            {activeMeters.map((m) => (
              <option key={m.id} value={m.id}>
                {displayElectricityMeterNumber(m.meter_number) || m.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {needMeterPick && multiMeter ? (
        <AdminInlineAlert tone="warning">{t('admin.elReadingsMultiMeterBlock')}</AdminInlineAlert>
      ) : null}

      {formError ? <AdminInlineAlert tone="danger">{formError}</AdminInlineAlert> : null}

      {!noMeter && meterReady && !needMeterPick ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block text-xs text-muted">
            {t('account.elDayReading')}
            <input
              className={`mt-1 block w-full ${fieldClass}`}
              type="number"
              min="0"
              step="0.001"
              value={submitDay}
              onChange={(e) => onSubmitDayChange(e.target.value)}
              required
              disabled={busy}
            />
          </label>
          <label className="block text-xs text-muted">
            {t('account.elNightReading')}
            <input
              className={`mt-1 block w-full ${fieldClass}`}
              type="number"
              min="0"
              step="0.001"
              value={submitNight}
              onChange={(e) => onSubmitNightChange(e.target.value)}
              required
              disabled={busy}
            />
          </label>
          <label className="block text-xs text-muted">
            {t('admin.date')}
            <AppDateInput className={`mt-1 block w-full ${fieldClass}`}
              
              max={todayIsoDate()}
              value={submitDate}
              onChange={(iso) => onSubmitDateChange(iso)}
              required
              disabled={busy}
            />
          </label>
        </div>
      ) : null}

      {chargeBlockers.length > 0 && propertyId !== '' ? (
        <AdminInlineAlert tone="warning">
          <ul className="list-disc space-y-0.5 pl-4 text-sm">
            {chargeBlockers.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
        </AdminInlineAlert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <AdminPrimaryButton type="submit" disabled={!canSend}>
          {busy ? t('account.utilSubmitting') : t('admin.waterReadingsSubmit')}
        </AdminPrimaryButton>
        {!canSend && needMeterPick ? (
          <span className="text-xs text-muted">{t('admin.elReadingsNeedMeter')}</span>
        ) : null}
        <AdminSecondaryButton type="button" disabled={busy} onClick={onCancel}>
          {t('common.cancel')}
        </AdminSecondaryButton>
      </div>
    </form>
  );
}

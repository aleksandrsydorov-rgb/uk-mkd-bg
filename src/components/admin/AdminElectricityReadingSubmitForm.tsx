'use client';

import { useEffect, useState } from 'react';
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
import { buildApartmentCardHref } from '@/lib/apartmentCardNav';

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
  supabase,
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

  const [composition, setComposition] = useState<string | null>(null);
  const [compositionBusy, setCompositionBusy] = useState(false);

  useEffect(() => {
    if (!supabase || propertyId === '') {
      setComposition(null);
      return;
    }
    let cancelled = false;
    setCompositionBusy(true);
    void supabase
      .rpc('property_ownership_composition', {
        p_property_id: propertyId,
        p_as_of: submitDate || todayIsoDate(),
      })
      .then(({ data, error }) => {
        if (cancelled) return;
        setCompositionBusy(false);
        if (error) {
          if (process.env.NODE_ENV !== 'production') console.error(error);
          setComposition(null);
          return;
        }
        setComposition(typeof data === 'string' ? data : null);
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, propertyId, submitDate]);

  const chargeBlockers: string[] = [];
  if (composition === 'unknown') chargeBlockers.push(t('admin.elChargeNeedPayerType'));
  if (composition === 'mixed') chargeBlockers.push(t('admin.elMixedBlock'));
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
            <input
              className={`mt-1 block w-full ${fieldClass}`}
              type="date"
              max={todayIsoDate()}
              value={submitDate}
              onChange={(e) => onSubmitDateChange(e.target.value)}
              required
              disabled={busy}
            />
          </label>
        </div>
      ) : null}

      {!compositionBusy && chargeBlockers.length > 0 && propertyId !== '' && selected ? (
        <AdminInlineAlert tone="warning">
          <p className="font-medium text-foreground">{t('admin.elChargeClarifyTitle')}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm">
            {chargeBlockers.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-secondary">{t('admin.elChargeClarifyHint')}</p>
          <div className="mt-2 flex flex-wrap gap-3">
            <button
              type="button"
              className="text-sm font-medium text-accent underline-offset-2 hover:underline"
              onClick={(e) => {
                e.preventDefault();
                if (typeof window === 'undefined' || !selected) return;
                const href = buildApartmentCardHref({
                  propertyId: selected.id,
                  cardTab: 'инфо',
                  currentSearch: window.location.search.replace(/^\?/, ''),
                  pathname: window.location.pathname,
                  mode: 'overlay',
                });
                const target = href.startsWith('/')
                  ? href
                  : `${window.location.pathname}${href.includes('?') ? href.slice(href.indexOf('?')) : ''}`;
                if (`${window.location.pathname}${window.location.search}` === target) {
                  window.dispatchEvent(new PopStateEvent('popstate'));
                  return;
                }
                window.history.pushState(window.history.state, '', target);
                window.dispatchEvent(new PopStateEvent('popstate'));
              }}
            >
              {t('admin.elCheckApartmentData')}
            </button>
            <button
              type="button"
              className="text-sm font-medium text-accent underline-offset-2 hover:underline"
              onClick={() => {
                if (!supabase || !selected) return;
                setCompositionBusy(true);
                void supabase
                  .rpc('property_ownership_composition', {
                    p_property_id: selected.id,
                    p_as_of: submitDate || todayIsoDate(),
                  })
                  .then(({ data, error }) => {
                    setCompositionBusy(false);
                    if (error) {
                      if (process.env.NODE_ENV !== 'production') console.error(error);
                      return;
                    }
                    setComposition(typeof data === 'string' ? data : null);
                  });
              }}
            >
              {t('admin.elRecheckChargeReady')}
            </button>
          </div>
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

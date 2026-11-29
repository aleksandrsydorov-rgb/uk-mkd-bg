'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { todayIsoDate } from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { mapSubmitElectricityError } from '@/lib/electricity';
import {
  electricitySubmitMeterAmbiguous,
  type ElectricityReadingRegisterRow,
} from '@/lib/electricityReadingsRegister';
import { AdminElectricity } from '@/components/admin/AdminElectricity';
import { AdminElectricityMetersRegister } from '@/components/admin/AdminElectricityMetersRegister';
import { AdminElectricityReadingsRegister } from '@/components/admin/AdminElectricityReadingsRegister';
import { AdminElectricityReadingSubmitForm } from '@/components/admin/AdminElectricityReadingSubmitForm';
import { AdminInlineAlert } from '@/components/admin/AdminUi';
import { AdminModal } from '@/components/admin/AdminModal';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

type MeterRow = {
  id: string;
  property_id: number;
  meter_number: string | null;
  retired_at: string | null;
};

/**
 * Engineer «Показания → Электричество»: meters + readings with working submit.
 * Self-contained so page.tsx stubs under fieldOnly are not required.
 */
export function AdminEngineerElectricityField({
  supabase,
  properties,
  canOperate,
  canSubmit,
  tab,
  onTabChange,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  canSubmit: boolean;
  tab: string;
  onTabChange: (next: string) => void;
}) {
  const { t } = useI18n();
  const [meters, setMeters] = useState<MeterRow[]>([]);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [shell, setShell] = useState<'none' | 'submit'>('none');
  const [rowSubmit, setRowSubmit] = useState<ElectricityReadingRegisterRow | null>(null);
  const [propertyId, setPropertyId] = useState<number | ''>('');
  const [meterId, setMeterId] = useState('');
  const [day, setDay] = useState('');
  const [night, setNight] = useState('');
  const [readingDate, setReadingDate] = useState(todayIsoDate());
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const idempotencyRef = useRef<string | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const loadMeters = useCallback(async () => {
    const { data } = await supabase
      .from('electricity_meters')
      .select('id,property_id,meter_number,retired_at')
      .is('retired_at', null)
      .order('property_id', { ascending: true });
    setMeters(((data as MeterRow[] | null) ?? []).map((m) => ({
      ...m,
      property_id: Number(m.property_id),
    })));
  }, [supabase]);

  useEffect(() => {
    void loadMeters();
  }, [loadMeters, refreshSignal]);

  const submitMeters = useMemo(() => {
    if (propertyId === '') return [];
    return meters.filter((m) => Number(m.property_id) === Number(propertyId) && !m.retired_at);
  }, [meters, propertyId]);

  const lastKnown = useMemo(() => {
    if (rowSubmit && (!meterId || meterId === rowSubmit.meterId)) {
      return { day: rowSubmit.currentDay, night: rowSubmit.currentNight };
    }
    return { day: null as number | null, night: null as number | null };
  }, [rowSubmit, meterId]);

  function resetForm() {
    setShell('none');
    setRowSubmit(null);
    setPropertyId('');
    setMeterId('');
    setDay('');
    setNight('');
    setReadingDate(todayIsoDate());
    setFormError(null);
    idempotencyRef.current = null;
  }

  function openSubmit() {
    returnFocusRef.current = null;
    setRowSubmit(null);
    setPropertyId('');
    setMeterId('');
    setDay('');
    setNight('');
    setReadingDate(todayIsoDate());
    setFormError(null);
    setNotice(null);
    idempotencyRef.current = null;
    setShell('submit');
  }

  function openSubmitFromRow(row: ElectricityReadingRegisterRow, rowEl: HTMLElement | null) {
    returnFocusRef.current = rowEl;
    setShell('none');
    setRowSubmit(row);
    setPropertyId(row.propertyId);
    setMeterId(row.meterId || '');
    setDay('');
    setNight('');
    setReadingDate(todayIsoDate());
    setFormError(null);
    setNotice(null);
    idempotencyRef.current = null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!canSubmit) {
      setFormError(t('admin.errNoAccess'));
      return;
    }
    if (busy) return;
    const pid = Number(propertyId || rowSubmit?.propertyId || 0);
    if (!Number.isFinite(pid) || pid <= 0) {
      setFormError(t('form.pickApt'));
      return;
    }
    const activeForProp = meters.filter((m) => Number(m.property_id) === pid && !m.retired_at);
    if (activeForProp.length === 0) {
      setFormError(t('admin.elReadingsNoMeterExplain'));
      return;
    }
    const resolvedMeterId =
      (meterId || rowSubmit?.meterId || '').trim() ||
      (activeForProp.length === 1 ? activeForProp[0]?.id ?? '' : '');
    if (electricitySubmitMeterAmbiguous(activeForProp, resolvedMeterId)) {
      setFormError(t('admin.elReadingsNeedMeter'));
      return;
    }
    const dayN = Number(String(day).replace(',', '.'));
    const nightN = Number(String(night).replace(',', '.'));
    if (!Number.isFinite(dayN) || !Number.isFinite(nightN)) {
      setFormError(t('account.utilNeedNumber'));
      return;
    }
    if (!idempotencyRef.current) idempotencyRef.current = crypto.randomUUID();
    setBusy(true);
    try {
      const rpcArgs: {
        p_property_id: number;
        p_day_reading: number;
        p_night_reading: number;
        p_reading_date: string;
        p_idempotency_key: string;
        p_meter_id?: string;
      } = {
        p_property_id: pid,
        p_day_reading: Number(dayN.toFixed(3)),
        p_night_reading: Number(nightN.toFixed(3)),
        p_reading_date: readingDate,
        p_idempotency_key: idempotencyRef.current,
      };
      if (resolvedMeterId) rpcArgs.p_meter_id = resolvedMeterId;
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
      setNotice(
        submitted && submitted.charge_created === false ? t('admin.elPendingNotice') : null,
      );
      resetForm();
      setRefreshSignal((n) => n + 1);
      await loadMeters();
    } catch (err: unknown) {
      setFormError(
        err instanceof Error
          ? err.message
          : toUserFacingMessage(err, t, { fallback: t('account.utilErrGeneric') }),
      );
    } finally {
      setBusy(false);
    }
  }

  const propertiesField = useMemo(
    () =>
      properties.map((p) => ({
        ...p,
        owner_name: null,
      })),
    [properties],
  );

  return (
    <AdminElectricity
      supabase={supabase}
      properties={propertiesField}
      canFinance={false}
      fieldOnly
      tab={tab}
      onTabChange={onTabChange}
      meterPanel={
        <AdminElectricityMetersRegister
          supabase={supabase}
          properties={propertiesField}
          canOperate={canOperate}
          hideOwnerSearch
          onOpenMeter={() => undefined}
        />
      }
      readingsPanel={
        <div className="space-y-3">
          {notice ? <p className="text-sm text-accent">{notice}</p> : null}
          <AdminElectricityReadingsRegister
            supabase={supabase}
            properties={propertiesField}
            canOperate
            canSubmit={canSubmit}
            hideOwnerSearch
            refreshSignal={refreshSignal}
            onOpenReading={() => undefined}
            onOpenSubmit={openSubmit}
            onSubmitReading={openSubmitFromRow}
          />
          <WorkplaceCardShell
            open={shell === 'submit'}
            entityKey="eng-el-reading-submit"
            title={t('admin.waterReadingsFormTitle')}
            closeLabel={t('admin.waterMetersDetailClose')}
            onClose={() => resetForm()}
            onRequestClose={() => resetForm()}
            returnFocusRef={returnFocusRef}
          >
            {canSubmit ? (
              <AdminElectricityReadingSubmitForm
                mode="picker"
                properties={propertiesField}
                propertyId={propertyId}
                onPropertyChange={(id) => {
                  idempotencyRef.current = null;
                  setMeterId('');
                  setFormError(null);
                  setPropertyId(id);
                }}
                meters={submitMeters.map((m) => ({
                  id: m.id,
                  meter_number: m.meter_number,
                }))}
                selectedMeterId={meterId}
                onMeterChange={(id) => {
                  setFormError(null);
                  setMeterId(id);
                }}
                lastKnownDay={lastKnown.day}
                lastKnownNight={lastKnown.night}
                submitDay={day}
                onSubmitDayChange={(v) => {
                  idempotencyRef.current = null;
                  setDay(v);
                }}
                submitNight={night}
                onSubmitNightChange={(v) => {
                  idempotencyRef.current = null;
                  setNight(v);
                }}
                submitDate={readingDate}
                onSubmitDateChange={(v) => {
                  idempotencyRef.current = null;
                  setReadingDate(v);
                }}
                busy={busy}
                canSubmit={canSubmit}
                onSubmit={(ev) => void handleSubmit(ev)}
                onCancel={() => resetForm()}
                onGoToMeters={() => {
                  resetForm();
                  onTabChange('meter');
                }}
                supabase={supabase}
                formError={formError}
              />
            ) : (
              <AdminInlineAlert tone="warning">{t('admin.errNoAccess')}</AdminInlineAlert>
            )}
          </WorkplaceCardShell>

          <AdminModal
            open={rowSubmit != null}
            size="lg"
            title={t('admin.waterReadingsFormTitle')}
            titleMeta={
              rowSubmit
                ? formatPropertyIdentity(
                    {
                      apartment_number: rowSubmit.apartmentNumber || null,
                      section_code: rowSubmit.sectionCode || null,
                      block_code: rowSubmit.blockCode || null,
                    },
                    t,
                  )
                : null
            }
            closeLabel={t('common.close')}
            onClose={() => resetForm()}
            onRequestClose={() => resetForm()}
            returnFocusRef={returnFocusRef}
            entityKey={
              rowSubmit
                ? `eng-el-row-${rowSubmit.propertyId}-${rowSubmit.meterId ?? 'none'}`
                : 'eng-el-row'
            }
          >
            {canSubmit && rowSubmit ? (
              <AdminElectricityReadingSubmitForm
                mode="locked"
                properties={propertiesField}
                propertyId={rowSubmit.propertyId}
                onPropertyChange={() => undefined}
                meters={
                  rowSubmit.meterId
                    ? [{ id: rowSubmit.meterId, meter_number: rowSubmit.meterNumber || null }]
                    : submitMeters.map((m) => ({
                        id: m.id,
                        meter_number: m.meter_number,
                      }))
                }
                selectedMeterId={meterId || rowSubmit.meterId || ''}
                onMeterChange={setMeterId}
                lastKnownDay={rowSubmit.currentDay}
                lastKnownNight={rowSubmit.currentNight}
                submitDay={day}
                onSubmitDayChange={(v) => {
                  idempotencyRef.current = null;
                  setDay(v);
                }}
                submitNight={night}
                onSubmitNightChange={(v) => {
                  idempotencyRef.current = null;
                  setNight(v);
                }}
                submitDate={readingDate}
                onSubmitDateChange={(v) => {
                  idempotencyRef.current = null;
                  setReadingDate(v);
                }}
                busy={busy}
                canSubmit={canSubmit}
                onSubmit={(ev) => void handleSubmit(ev)}
                onCancel={() => resetForm()}
                onGoToMeters={() => {
                  resetForm();
                  onTabChange('meter');
                }}
                supabase={supabase}
                formError={formError}
              />
            ) : null}
          </AdminModal>
        </div>
      }
    />
  );
}

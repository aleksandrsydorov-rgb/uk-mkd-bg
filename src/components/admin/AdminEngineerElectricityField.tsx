'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { todayIsoDate, mapAdminRpcError, formatKwh } from '@/lib/utilities';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { displayElectricityMeterNumber, mapSubmitElectricityError } from '@/lib/electricity';
import {
  electricitySubmitMeterAmbiguous,
  type ElectricityReadingRegisterRow,
} from '@/lib/electricityReadingsRegister';
import type { ElectricityMeterRegisterRow } from '@/lib/electricityMetersRegister';
import { AdminElectricity } from '@/components/admin/AdminElectricity';
import { AdminElectricityMetersRegister } from '@/components/admin/AdminElectricityMetersRegister';
import { AdminElectricityReadingsRegister } from '@/components/admin/AdminElectricityReadingsRegister';
import { AdminElectricityReadingSubmitForm } from '@/components/admin/AdminElectricityReadingSubmitForm';
import { ElectricityMeterBillingSubjectPanel } from '@/components/admin/ElectricityMeterBillingSubjectPanel';
import {
  AdminEmptyState,
  AdminInlineAlert,
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminFieldClass,
} from '@/components/admin/AdminUi';
import { AdminModal } from '@/components/admin/AdminModal';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { formatOwnerDate } from '@/lib/ownerFormat';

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
  installed_at?: string | null;
  initial_day_reading?: number | null;
  initial_night_reading?: number | null;
  billing_subject?: string | null;
  billing_subject_confirmed_at?: string | null;
  replacement_reason?: string | null;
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
  canAssignMeter = false,
  tab,
  onTabChange,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  canSubmit: boolean;
  canAssignMeter?: boolean;
  tab: string;
  onTabChange: (next: string) => void;
}) {
  const { t, locale } = useI18n();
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
  const meterReturnFocusRef = useRef<HTMLElement | null>(null);
  const [meterShellPropertyId, setMeterShellPropertyId] = useState<number | null>(null);
  const [detailMeterId, setDetailMeterId] = useState<string | null>(null);
  const [showAssign, setShowAssign] = useState(false);
  const [assignNumber, setAssignNumber] = useState('');
  const [assignDay, setAssignDay] = useState('0');
  const [assignNight, setAssignNight] = useState('0');
  const [assignDate, setAssignDate] = useState(todayIsoDate());
  const [showReplace, setShowReplace] = useState(false);
  const [replaceNumber, setReplaceNumber] = useState('');
  const [replaceDay, setReplaceDay] = useState('0');
  const [replaceNight, setReplaceNight] = useState('0');
  const [replaceDate, setReplaceDate] = useState(todayIsoDate());
  const [replaceReason, setReplaceReason] = useState('');
  const [retiredMeters, setRetiredMeters] = useState<MeterRow[]>([]);
  const [meterBusy, setMeterBusy] = useState(false);
  const [meterError, setMeterError] = useState<string | null>(null);
  const [meterNotice, setMeterNotice] = useState<string | null>(null);

  const loadMeters = useCallback(async () => {
    const { data } = await supabase
      .from('electricity_meters')
      .select(
        'id,property_id,meter_number,retired_at,installed_at,initial_day_reading,initial_night_reading,billing_subject,billing_subject_confirmed_at',
      )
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

  const loadRetiredMeters = useCallback(
    async (propertyIdForHistory: number) => {
      const { data } = await supabase
        .from('electricity_meters')
        .select(
          'id,property_id,meter_number,retired_at,installed_at,initial_day_reading,initial_night_reading,replacement_reason',
        )
        .eq('property_id', propertyIdForHistory)
        .not('retired_at', 'is', null)
        .order('retired_at', { ascending: false });
      setRetiredMeters(
        ((data as MeterRow[] | null) ?? []).map((m) => ({
          ...m,
          property_id: Number(m.property_id),
        })),
      );
    },
    [supabase],
  );

  useEffect(() => {
    if (meterShellPropertyId == null) {
      setRetiredMeters([]);
      return;
    }
    void loadRetiredMeters(meterShellPropertyId);
  }, [meterShellPropertyId, loadRetiredMeters, refreshSignal]);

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

  const detailMeter = useMemo(() => {
    if (detailMeterId) return meters.find((m) => m.id === detailMeterId) ?? null;
    // Explicit apartment without selected meter — do not invent one.
    return null;
  }, [detailMeterId, meters]);

  const meterShellProperty = useMemo(
    () =>
      meterShellPropertyId != null
        ? propertiesField.find((p) => p.id === meterShellPropertyId) ?? null
        : null,
    [meterShellPropertyId, propertiesField],
  );

  function closeMeterShell() {
    setMeterShellPropertyId(null);
    setDetailMeterId(null);
    setShowAssign(false);
    setShowReplace(false);
    setMeterError(null);
    setAssignNumber('');
    setAssignDay('0');
    setAssignNight('0');
    setAssignDate(todayIsoDate());
    setReplaceNumber('');
    setReplaceDay('0');
    setReplaceNight('0');
    setReplaceDate(todayIsoDate());
    setReplaceReason('');
    setRetiredMeters([]);
  }

  function openMeterDetail(row: ElectricityMeterRegisterRow, rowEl: HTMLElement | null) {
    meterReturnFocusRef.current = rowEl;
    setMeterError(null);
    setMeterNotice(null);
    setMeterShellPropertyId(row.propertyId);
    setDetailMeterId(row.meterId);
    setShowAssign(!row.meterId && canAssignMeter);
    setShowReplace(false);
    setAssignNumber('');
    setAssignDay('0');
    setAssignNight('0');
    setAssignDate(todayIsoDate());
    setReplaceNumber('');
    setReplaceDay('0');
    setReplaceNight('0');
    setReplaceDate(todayIsoDate());
    setReplaceReason('');
  }

  async function handleAssignMeter(e: React.FormEvent) {
    e.preventDefault();
    if (!canAssignMeter || meterShellPropertyId == null) return;
    const number = assignNumber.trim();
    const dayN = Number(String(assignDay).replace(',', '.'));
    const nightN = Number(String(assignNight).replace(',', '.'));
    if (!number) {
      setMeterError(t('admin.errMeterNumber'));
      return;
    }
    if (!Number.isFinite(dayN) || !Number.isFinite(nightN) || dayN < 0 || nightN < 0) {
      setMeterError(t('admin.errInitial'));
      return;
    }
    if (assignDate > todayIsoDate()) {
      setMeterError(t('admin.errFutureDate'));
      return;
    }
    setMeterBusy(true);
    setMeterError(null);
    try {
      const { error } = await supabase.rpc('admin_confirm_electricity_opening' as never, {
        p_property_id: meterShellPropertyId,
        p_meter_number: number,
        p_initial_day_reading: Number(dayN.toFixed(3)),
        p_initial_night_reading: Number(nightN.toFixed(3)),
        p_installed_at: assignDate,
      } as never);
      if (error) throw new Error(t(mapAdminRpcError(error.message)));
      setShowAssign(false);
      setAssignNumber('');
      setAssignDay('0');
      setAssignNight('0');
      setAssignDate(todayIsoDate());
      setMeterNotice(t('admin.okMeterAssigned'));
      setRefreshSignal((n) => n + 1);
      await loadMeters();
      const { data: fresh } = await supabase
        .from('electricity_meters')
        .select('id')
        .eq('property_id', meterShellPropertyId)
        .is('retired_at', null)
        .order('installed_at', { ascending: false })
        .limit(1);
      const newId = (fresh as Array<{ id: string }> | null)?.[0]?.id ?? null;
      if (newId) setDetailMeterId(newId);
    } catch (err: unknown) {
      setMeterError(
        err instanceof Error
          ? err.message
          : toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }),
      );
    } finally {
      setMeterBusy(false);
    }
  }

  async function handleReplaceMeter(e: React.FormEvent) {
    e.preventDefault();
    if (!canAssignMeter || meterShellPropertyId == null || !detailMeter) return;
    const number = replaceNumber.trim();
    const reason = replaceReason.trim();
    const dayN = Number(String(replaceDay).replace(',', '.'));
    const nightN = Number(String(replaceNight).replace(',', '.'));
    if (!number || !reason) {
      setMeterError(t('admin.errReplaceFields'));
      return;
    }
    if (!Number.isFinite(dayN) || !Number.isFinite(nightN) || dayN < 0 || nightN < 0) {
      setMeterError(t('admin.errInitial'));
      return;
    }
    if (replaceDate > todayIsoDate()) {
      setMeterError(t('admin.errFutureDate'));
      return;
    }
    setMeterBusy(true);
    setMeterError(null);
    try {
      const { error } = await supabase.rpc('replace_electricity_meter', {
        p_property_id: meterShellPropertyId,
        p_new_meter_number: number,
        p_initial_day_reading: Number(dayN.toFixed(3)),
        p_initial_night_reading: Number(nightN.toFixed(3)),
        p_installed_at: replaceDate,
        p_replacement_reason: reason,
      });
      if (error) throw new Error(t(mapAdminRpcError(error.message)));
      setShowReplace(false);
      setReplaceNumber('');
      setReplaceDay('0');
      setReplaceNight('0');
      setReplaceDate(todayIsoDate());
      setReplaceReason('');
      setMeterNotice(t('admin.okElectricityMeterReplaced'));
      setRefreshSignal((n) => n + 1);
      await loadMeters();
      const { data: fresh } = await supabase
        .from('electricity_meters')
        .select('id')
        .eq('property_id', meterShellPropertyId)
        .is('retired_at', null)
        .order('installed_at', { ascending: false })
        .limit(1);
      const newId = (fresh as Array<{ id: string }> | null)?.[0]?.id ?? null;
      if (newId) setDetailMeterId(newId);
    } catch (err: unknown) {
      setMeterError(
        err instanceof Error
          ? err.message
          : toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }),
      );
    } finally {
      setMeterBusy(false);
    }
  }

  return (
    <AdminElectricity
      supabase={supabase}
      properties={propertiesField}
      canFinance={false}
      fieldOnly
      tab={tab}
      onTabChange={onTabChange}
      meterPanel={
        <div className="space-y-3">
          {meterNotice ? <p className="text-sm text-accent">{meterNotice}</p> : null}
          <AdminElectricityMetersRegister
            supabase={supabase}
            properties={propertiesField}
            canOperate={canOperate}
            hideOwnerSearch
            focusMeterId={detailMeterId}
            refreshSignal={refreshSignal}
            onOpenMeter={openMeterDetail}
          />
          <WorkplaceCardShell
            open={meterShellPropertyId != null}
            entityKey={
              detailMeterId
                ? `eng-el-meter-${detailMeterId}`
                : `eng-el-apt-${meterShellPropertyId ?? 'none'}`
            }
            title={
              detailMeter
                ? `${t('admin.meterNumber')}: ${detailMeter.meter_number?.trim() || '—'}`
                : t('admin.noElectricityMeter')
            }
            titleMeta={
              meterShellProperty
                ? formatPropertyIdentity(
                    {
                      apartment_number: meterShellProperty.apartment_number,
                      section_code: meterShellProperty.section_code,
                      block_code: meterShellProperty.block_code,
                    },
                    t,
                  )
                : null
            }
            closeLabel={t('admin.waterMetersDetailClose')}
            onClose={() => closeMeterShell()}
            onRequestClose={() => closeMeterShell()}
            returnFocusRef={meterReturnFocusRef}
          >
            <div className="space-y-4">
              {meterError ? <AdminInlineAlert tone="danger">{meterError}</AdminInlineAlert> : null}
              {!detailMeter ? (
                <AdminEmptyState title={t('admin.noElectricityMeter')} />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] text-muted">{t('admin.meterNumber')}</div>
                    <div className="mt-0.5 font-semibold">
                      {detailMeter.meter_number?.trim() || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">{t('admin.installedAt')}</div>
                    <div className="mt-0.5 tabular-nums">
                      {detailMeter.installed_at
                        ? formatOwnerDate(detailMeter.installed_at, locale)
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">{t('account.elInitialDay')}</div>
                    <div className="mt-0.5 tabular-nums">
                      {detailMeter.initial_day_reading ?? '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-muted">{t('account.elInitialNight')}</div>
                    <div className="mt-0.5 tabular-nums">
                      {detailMeter.initial_night_reading ?? '—'}
                    </div>
                  </div>
                </div>
              )}
              {detailMeter ? (
                <ElectricityMeterBillingSubjectPanel
                  supabase={supabase}
                  meterId={detailMeter.id}
                  billingSubject={detailMeter.billing_subject}
                  billingSubjectConfirmed={Boolean(detailMeter.billing_subject_confirmed_at)}
                  canEdit={canAssignMeter || canOperate}
                  onChanged={(next, confirmed) => {
                    setMeters((prev) =>
                      prev.map((m) =>
                        m.id === detailMeter.id
                          ? {
                              ...m,
                              billing_subject: next,
                              billing_subject_confirmed_at: confirmed
                                ? m.billing_subject_confirmed_at ?? new Date().toISOString()
                                : null,
                            }
                          : m,
                      ),
                    );
                  }}
                />
              ) : null}
              {canAssignMeter ? (
                <div className="flex flex-wrap gap-2">
                  {!detailMeter ? (
                    <AdminPrimaryButton
                      type="button"
                      onClick={() => {
                        setShowAssign((v) => !v);
                        setShowReplace(false);
                      }}
                    >
                      {t('account.elAssignMeter')}
                    </AdminPrimaryButton>
                  ) : (
                    <AdminSecondaryButton
                      type="button"
                      onClick={() => {
                        setShowReplace((v) => !v);
                        setShowAssign(false);
                      }}
                    >
                      {t('account.elReplaceMeter')}
                    </AdminSecondaryButton>
                  )}
                </div>
              ) : null}
              {canAssignMeter && showAssign && !detailMeter ? (
                <form onSubmit={(ev) => void handleAssignMeter(ev)} className="grid gap-3 sm:grid-cols-2">
                  <input
                    className={adminFieldClass}
                    placeholder={t('admin.meterNumber')}
                    value={assignNumber}
                    onChange={(ev) => setAssignNumber(ev.target.value)}
                    required
                  />
                  <input
                    className={adminFieldClass}
                    type="date"
                    max={todayIsoDate()}
                    value={assignDate}
                    onChange={(ev) => setAssignDate(ev.target.value)}
                    required
                  />
                  <input
                    className={adminFieldClass}
                    type="number"
                    min="0"
                    step="0.001"
                    placeholder={t('account.elInitialDay')}
                    value={assignDay}
                    onChange={(ev) => setAssignDay(ev.target.value)}
                    required
                  />
                  <input
                    className={adminFieldClass}
                    type="number"
                    min="0"
                    step="0.001"
                    placeholder={t('account.elInitialNight')}
                    value={assignNight}
                    onChange={(ev) => setAssignNight(ev.target.value)}
                    required
                  />
                  <div className="flex gap-2 sm:col-span-2">
                    <AdminPrimaryButton type="submit" disabled={meterBusy}>
                      {meterBusy ? t('common.saving') : t('common.save')}
                    </AdminPrimaryButton>
                    <AdminSecondaryButton type="button" onClick={() => setShowAssign(false)}>
                      {t('common.cancel')}
                    </AdminSecondaryButton>
                  </div>
                </form>
              ) : null}
              {canAssignMeter && showReplace && detailMeter ? (
                <form
                  onSubmit={(ev) => void handleReplaceMeter(ev)}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  <input
                    className={adminFieldClass}
                    placeholder={t('admin.newMeterNumber')}
                    value={replaceNumber}
                    onChange={(ev) => setReplaceNumber(ev.target.value)}
                    required
                  />
                  <input
                    className={adminFieldClass}
                    type="date"
                    max={todayIsoDate()}
                    value={replaceDate}
                    onChange={(ev) => setReplaceDate(ev.target.value)}
                    required
                  />
                  <input
                    className={adminFieldClass}
                    type="number"
                    min="0"
                    step="0.001"
                    placeholder={t('account.elInitialDay')}
                    value={replaceDay}
                    onChange={(ev) => setReplaceDay(ev.target.value)}
                    required
                  />
                  <input
                    className={adminFieldClass}
                    type="number"
                    min="0"
                    step="0.001"
                    placeholder={t('account.elInitialNight')}
                    value={replaceNight}
                    onChange={(ev) => setReplaceNight(ev.target.value)}
                    required
                  />
                  <input
                    className={`${adminFieldClass} sm:col-span-2`}
                    placeholder={t('account.elReplaceReason')}
                    value={replaceReason}
                    onChange={(ev) => setReplaceReason(ev.target.value)}
                    required
                  />
                  <div className="flex gap-2 sm:col-span-2">
                    <AdminPrimaryButton type="submit" disabled={meterBusy}>
                      {meterBusy ? t('common.saving') : t('common.save')}
                    </AdminPrimaryButton>
                    <AdminSecondaryButton type="button" onClick={() => setShowReplace(false)}>
                      {t('common.cancel')}
                    </AdminSecondaryButton>
                  </div>
                </form>
              ) : null}
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
                {t('admin.utilMeterHistory')}
              </p>
              {retiredMeters.length === 0 ? (
                <AdminEmptyState title={t('admin.utilNoMeterHistory')} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[28rem] text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted">
                        <th className="py-2 pr-3">{t('account.elMeterNumber')}</th>
                        <th className="py-2 pr-3">{t('account.elInstalledAt')}</th>
                        <th className="py-2 pr-3">{t('account.elInitialDay')}</th>
                        <th className="py-2 pr-3">{t('account.elInitialNight')}</th>
                        <th className="py-2 pr-3">{t('admin.date')}</th>
                        <th className="py-2 pr-3">{t('admin.note')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {retiredMeters.map((row) => (
                        <tr key={row.id} className="border-t border-border">
                          <td className="py-2 pr-3 tabular-nums">
                            {displayElectricityMeterNumber(row.meter_number)}
                          </td>
                          <td className="py-2 pr-3 tabular-nums">
                            {row.installed_at
                              ? formatOwnerDate(row.installed_at, locale)
                              : '—'}
                          </td>
                          <td className="py-2 pr-3 tabular-nums">
                            {formatKwh(Number(row.initial_day_reading), locale)}
                          </td>
                          <td className="py-2 pr-3 tabular-nums">
                            {formatKwh(Number(row.initial_night_reading), locale)}
                          </td>
                          <td className="py-2 pr-3 tabular-nums">
                            {row.retired_at ? formatOwnerDate(row.retired_at, locale) : '—'}
                          </td>
                          <td className="py-2 pr-3 text-secondary">
                            {row.replacement_reason?.trim() || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </WorkplaceCardShell>
        </div>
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

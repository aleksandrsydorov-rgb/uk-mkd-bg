'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { isMissingRelation } from '@/lib/polls';
import { toUserFacingMessage } from '@/lib/userFacingError';
import { formatKwh } from '@/lib/utilities';
import { mapAdminRpcError } from '@/lib/utilities';
import {
  activeElectricityMeter,
  canCorrectElectricityReading,
  electricityPairIsActive,
  estimateElectricityCorrectionDeltaEur,
  latestCorrectableElectricityPair,
  pairElectricityReadings,
  type ElectricityChargeCorrectionRef,
  type ElectricityMeter,
  type ElectricityPair,
  type MeterReadingRow,
} from '@/lib/electricity';
import { buildElectricityHistoryEntries } from '@/lib/meterReadingHistory';
import {
  AdminElectricityHistoryRegister,
  readElectricityHistoryFiltersFromSearch,
} from '@/components/admin/AdminElectricityHistoryRegister';
import type { ElectricityHistoryRegisterRow } from '@/lib/electricityHistoryRegister';
import { AdminElectricityApartmentFinanceHistory } from '@/components/admin/AdminElectricityApartmentFinanceHistory';
import {
  HistoryJournalFilterBar,
  HistoryJournalKindFilter,
  type WaterFinanceKindFilter,
} from '@/components/admin/HistoryJournalFilterBar';
import { MeterReadingHistory } from '@/components/meters/MeterReadingHistory';
import { AdminMeterCorrectionPanel } from '@/components/admin/AdminMeterCorrectionPanel';
import { WorkplaceCardShell } from '@/components/ui/WorkplaceCardShell';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';
import { AdminInlineAlert, adminFieldClass } from '@/components/admin/AdminUi';
import { useAppConfirm } from '@/components/ui/AppConfirmDialog';

type PropertyOption = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
  owner_name?: string | null;
};

const fieldClass = adminFieldClass;

/**
 * Electricity → History: apartment register + WorkplaceCardShell (readings / finance).
 */
export function AdminElectricityHistoryWorkplace({
  supabase,
  properties,
  canOperate,
  staffRole,
  staffActive,
  onFillUk,
}: {
  supabase: SupabaseClient<Database>;
  properties: PropertyOption[];
  canOperate: boolean;
  staffRole?: string | null;
  staffActive?: boolean | null;
  onFillUk?: () => void;
}) {
  const { t, locale } = useI18n();
  const pathname = usePathname() || '/admin';
  const { confirm, dialog: confirmDialog } = useAppConfirm(t('common.close'));

  const [shellPropertyId, setShellPropertyId] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if ((params.get('tab') ?? '') !== 'history') return null;
    const pidRaw = Number(params.get('property') ?? '');
    return Number.isFinite(pidRaw) && pidRaw > 0 ? pidRaw : null;
  });
  const [innerTab, setInnerTab] = useState<'readings' | 'finance'>('readings');
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [kindFilter, setKindFilter] = useState<WaterFinanceKindFilter>('all');
  const [refreshSignal, setRefreshSignal] = useState(0);

  const [meters, setMeters] = useState<ElectricityMeter[]>([]);
  const [readings, setReadings] = useState<MeterReadingRow[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [correctPairKey, setCorrectPairKey] = useState<string | null>(null);
  const [correctDay, setCorrectDay] = useState('');
  const [correctNight, setCorrectNight] = useState('');
  const [correctReason, setCorrectReason] = useState('');
  const [correctConfirm, setCorrectConfirm] = useState(false);
  const [correctBusy, setCorrectBusy] = useState(false);
  const [correctCharge, setCorrectCharge] = useState<ElectricityChargeCorrectionRef | null>(null);
  const correctKeyRef = useRef(crypto.randomUUID());

  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const listScrollTopRef = useRef(0);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const detailOpen = shellPropertyId != null;
  const selected = useMemo(
    () =>
      shellPropertyId != null
        ? properties.find((p) => p.id === shellPropertyId) ?? null
        : null,
    [properties, shellPropertyId],
  );
  const detailTitle = selected
    ? formatPropertyIdentity(selected, t)
    : t('admin.waterHistoryTitle');

  const pairs = useMemo(
    () => pairElectricityReadings(readings, meters),
    [readings, meters],
  );
  const activeMeter = useMemo(() => activeElectricityMeter(meters), [meters]);
  const historyEntries = useMemo(
    () => buildElectricityHistoryEntries(pairs),
    [pairs],
  );
  const correctable = useMemo(
    () => latestCorrectableElectricityPair(pairs, activeMeter),
    [pairs, activeMeter],
  );
  const correctTarget =
    correctPairKey != null ? pairs.find((p) => p.key === correctPairKey) ?? null : null;
  const correctHasCharge = !!correctCharge;
  const dayNum = Number(String(correctDay).replace(',', '.'));
  const nightNum = Number(String(correctNight).replace(',', '.'));
  const correctDelta =
    correctCharge && Number.isFinite(dayNum) && Number.isFinite(nightNum)
      ? estimateElectricityCorrectionDeltaEur(correctCharge, dayNum, nightNum)
      : null;
  const showCorrectPanel =
    !!correctTarget && canCorrectElectricityReading(staffRole, staffActive, correctHasCharge);

  function writeShellToUrl(property: number | '') {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    params.set('section', 'электроэнергия');
    params.set('tab', 'history');
    if (property === '' || property == null) params.delete('property');
    else params.set('property', String(property));
    const qs = params.toString();
    window.history.replaceState(window.history.state, '', qs ? `${pathname}?${qs}` : pathname);
  }

  function closeCorrection() {
    setCorrectPairKey(null);
    setCorrectDay('');
    setCorrectNight('');
    setCorrectReason('');
    setCorrectConfirm(false);
    setCorrectBusy(false);
    setCorrectCharge(null);
  }

  function correctionDirty() {
    if (!correctPairKey || !correctTarget) return false;
    return (
      correctReason.trim() !== '' ||
      correctConfirm ||
      String(correctDay).trim() !== String(correctTarget.day ?? '') ||
      String(correctNight).trim() !== String(correctTarget.night ?? '')
    );
  }

  const loadDetail = useCallback(
    async (propertyId: number) => {
      setDetailLoading(true);
      setError(null);
      const [metersRes, readingsRes] = await Promise.all([
        supabase
          .from('electricity_meters')
          .select('*')
          .eq('property_id', propertyId)
          .order('installed_at', { ascending: false }),
        supabase
          .from('meter_readings')
          .select('*')
          .eq('property_id', propertyId)
          .in('meter_type', ['electricity_day', 'electricity_night'])
          .order('reading_date', { ascending: false })
          .limit(2000),
      ]);
      setDetailLoading(false);
      if (metersRes.error && !isMissingRelation(metersRes.error, 'electricity_meters')) {
        setError(toUserFacingMessage(metersRes.error, t, { context: 'load', fallback: t('common.errLoad') }));
        setMeters([]);
        setReadings([]);
        return;
      }
      if (readingsRes.error && !isMissingRelation(readingsRes.error, 'meter_readings')) {
        setError(
          toUserFacingMessage(readingsRes.error, t, { context: 'load', fallback: t('common.errLoad') }),
        );
      }
      setMeters((metersRes.data ?? []) as ElectricityMeter[]);
      setReadings((readingsRes.data ?? []) as MeterReadingRow[]);
    },
    [supabase, t],
  );

  useEffect(() => {
    if (shellPropertyId == null) {
      setMeters([]);
      setReadings([]);
      return;
    }
    void loadDetail(shellPropertyId);
  }, [shellPropertyId, loadDetail, refreshSignal]);

  // Deep-link / tab seed — only when tab=history and property present.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if ((params.get('tab') ?? '') !== 'history') {
      if (shellPropertyId != null) setShellPropertyId(null);
      return;
    }
    const pidRaw = Number(params.get('property') ?? '');
    const pid = Number.isFinite(pidRaw) && pidRaw > 0 ? pidRaw : null;
    if (pid == null) {
      if (shellPropertyId != null) setShellPropertyId(null);
      return;
    }
    if (shellPropertyId !== pid) setShellPropertyId(pid);
    const live = readElectricityHistoryFiltersFromSearch(window.location.search);
    setPeriodFrom(live.periodFrom);
    setPeriodTo(live.periodTo);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- URL seed once per history visit
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => {
      const params = new URLSearchParams(window.location.search);
      if ((params.get('tab') ?? '') !== 'history') {
        setShellPropertyId(null);
        return;
      }
      const pidRaw = Number(params.get('property') ?? '');
      const pid = Number.isFinite(pidRaw) && pidRaw > 0 ? pidRaw : null;
      setShellPropertyId(pid);
      const live = readElectricityHistoryFiltersFromSearch(window.location.search);
      setPeriodFrom(live.periodFrom);
      setPeriodTo(live.periodTo);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function openHistory(row: ElectricityHistoryRegisterRow, rowEl: HTMLElement | null) {
    listScrollTopRef.current = listScrollRef.current?.scrollTop ?? window.scrollY;
    returnFocusRef.current = rowEl;
    closeCorrection();
    setError(null);
    setInnerTab('readings');
    setKindFilter('all');
    setMeters([]);
    setReadings([]);
    setDetailLoading(true);
    const live =
      typeof window !== 'undefined'
        ? readElectricityHistoryFiltersFromSearch(window.location.search)
        : { periodFrom: '', periodTo: '' };
    setPeriodFrom(live.periodFrom);
    setPeriodTo(live.periodTo);
    setShellPropertyId(row.propertyId);
    writeShellToUrl(row.propertyId);
  }

  async function switchInnerTab(next: 'readings' | 'finance') {
    if (next === innerTab) return;
    if (next === 'finance' && correctPairKey && correctionDirty()) {
      const ok = await confirm({
        title: t('common.discardChangesTitle'),
        description: t('common.discardChangesBody'),
        confirmLabel: t('common.leaveWithoutSaving'),
        cancelLabel: t('common.continueEditing'),
        tone: 'danger',
      });
      if (!ok) return;
      closeCorrection();
    }
    setInnerTab(next);
  }

  async function closeShell(opts?: { keepScroll?: boolean; force?: boolean }) {
    if (!opts?.force && correctPairKey && correctionDirty()) {
      const ok = await confirm({
        title: t('common.discardChangesTitle'),
        description: t('common.discardChangesBody'),
        confirmLabel: t('common.leaveWithoutSaving'),
        cancelLabel: t('common.continueEditing'),
        tone: 'danger',
      });
      if (!ok) return false;
    }
    closeCorrection();
    setInnerTab('readings');
    setKindFilter('all');
    setShellPropertyId(null);
    writeShellToUrl('');
    const keepScroll = opts?.keepScroll !== false;
    if (keepScroll) {
      requestAnimationFrame(() => {
        if (listScrollRef.current) {
          listScrollRef.current.scrollTop = listScrollTopRef.current;
        } else {
          window.scrollTo({ top: listScrollTopRef.current });
        }
      });
    }
    return true;
  }

  async function openCorrection(pair: ElectricityPair) {
    if (pair.day_reading_id == null || pair.night_reading_id == null) return;
    setError(null);
    setCorrectPairKey(pair.key);
    setCorrectDay(pair.day != null ? String(pair.day) : '');
    setCorrectNight(pair.night != null ? String(pair.night) : '');
    setCorrectReason('');
    setCorrectConfirm(false);
    setCorrectCharge(null);
    correctKeyRef.current = crypto.randomUUID();
    const { data, error: qErr } = await supabase
      .from('electricity_charges')
      .select(
        'id, day_reading_id, night_reading_id, previous_day, previous_night, day_tariff_eur_per_kwh, night_tariff_eur_per_kwh, total_amount_eur',
      )
      .eq('day_reading_id', pair.day_reading_id)
      .eq('night_reading_id', pair.night_reading_id)
      .maybeSingle();
    if (qErr && !isMissingRelation(qErr, 'electricity_charges')) {
      setError(toUserFacingMessage(qErr, t, { fallback: t('admin.errGeneric') }));
      return;
    }
    const charge = (data as ElectricityChargeCorrectionRef | null) ?? null;
    if (!canCorrectElectricityReading(staffRole, staffActive, !!charge)) {
      closeCorrection();
      setError(t('admin.errNoAccess'));
      return;
    }
    setCorrectCharge(charge);
  }

  async function handleCorrect() {
    if (!correctPairKey) return;
    const day = Number(String(correctDay).replace(',', '.'));
    const night = Number(String(correctNight).replace(',', '.'));
    if (!Number.isFinite(day) || !Number.isFinite(night) || day < 0 || night < 0) {
      setError(t('account.utilNeedNumber'));
      return;
    }
    if (!correctConfirm || !correctReason.trim()) {
      setError(t('admin.errCorrectionReason'));
      return;
    }
    const hasCharge = !!correctCharge;
    if (!canCorrectElectricityReading(staffRole, staffActive, hasCharge)) {
      setError(t('admin.errNoAccess'));
      return;
    }
    const pair = pairs.find((p) => p.key === correctPairKey) ?? null;
    if (!pair?.day_reading_id || !pair.night_reading_id) {
      setError(t('admin.errCorrectionNotActive'));
      return;
    }
    setCorrectBusy(true);
    setError(null);
    try {
      const { error: rpcErr } = await supabase.rpc('correct_electricity_reading', {
        p_day_reading_id: pair.day_reading_id,
        p_night_reading_id: pair.night_reading_id,
        p_corrected_day: Number(day.toFixed(3)),
        p_corrected_night: Number(night.toFixed(3)),
        p_reason: correctReason.trim(),
        p_idempotency_key: correctKeyRef.current,
      });
      if (rpcErr) {
        setError(t(mapAdminRpcError(rpcErr.message)));
        return;
      }
      correctKeyRef.current = crypto.randomUUID();
      closeCorrection();
      setRefreshSignal((n) => n + 1);
      if (shellPropertyId != null) await loadDetail(shellPropertyId);
    } catch (e: unknown) {
      setError(toUserFacingMessage(e, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setCorrectBusy(false);
    }
  }

  if (!canOperate) {
    return <AdminInlineAlert tone="warning">{t('admin.waterNoAccess')}</AdminInlineAlert>;
  }

  return (
    <div className="space-y-3">
      <AdminElectricityHistoryRegister
        supabase={supabase}
        properties={properties}
        canOperate={canOperate}
        refreshSignal={refreshSignal}
        focusPropertyId={shellPropertyId ?? ''}
        listScrollRef={listScrollRef}
        onOpenHistory={openHistory}
      />

      <WorkplaceCardShell
        open={detailOpen}
        entityKey={shellPropertyId != null ? `el-history-${shellPropertyId}` : 'el-history'}
        title={detailTitle}
        closeLabel={t('admin.waterMetersDetailClose')}
        onClose={() => void closeShell()}
        onRequestClose={() => void closeShell()}
        returnFocusRef={returnFocusRef}
        subheader={
          <SectionPanelTabs
            aria-label={t('admin.waterHistoryTitle')}
            value={innerTab}
            onChange={(id) => void switchInnerTab(id as 'readings' | 'finance')}
            items={[
              { id: 'readings', label: t('admin.waterHistoryTabReadings') },
              { id: 'finance', label: t('admin.waterHistoryTabFinance') },
            ]}
          />
        }
      >
        <div className="flex min-h-0 flex-col gap-3">
          <HistoryJournalFilterBar
            periodFrom={periodFrom}
            periodTo={periodTo}
            onPeriodFromChange={setPeriodFrom}
            onPeriodToChange={setPeriodTo}
            onClear={() => {
              setPeriodFrom('');
              setPeriodTo('');
              setKindFilter('all');
            }}
            clearActive={Boolean(
              periodFrom || periodTo || (innerTab === 'finance' && kindFilter !== 'all'),
            )}
            extra={
              innerTab === 'finance' ? (
                <HistoryJournalKindFilter value={kindFilter} onChange={setKindFilter} />
              ) : null
            }
            hint={
              innerTab === 'finance' ? (
                <p>{t('admin.elHistoryFinanceLead')}</p>
              ) : null
            }
          />

          {innerTab === 'readings' ? (
            detailLoading ? (
              <p className="text-sm text-muted">{t('common.loading')}</p>
            ) : (
              <>
                {error ? <AdminInlineAlert tone="danger">{error}</AdminInlineAlert> : null}
                {showCorrectPanel && correctTarget ? (
                  <AdminMeterCorrectionPanel
                    originalSummary={
                      <p>
                        {t('admin.meterCorrectionOriginalEl', {
                          day: `${formatKwh(Number(correctTarget.day), locale)} ${t('account.kwh')}`,
                          night: `${formatKwh(Number(correctTarget.night), locale)} ${t('account.kwh')}`,
                          consDay:
                            correctTarget.consumptionDay != null
                              ? `${formatKwh(correctTarget.consumptionDay, locale)} ${t('account.kwh')}`
                              : '—',
                          consNight:
                            correctTarget.consumptionNight != null
                              ? `${formatKwh(correctTarget.consumptionNight, locale)} ${t('account.kwh')}`
                              : '—',
                        })}
                      </p>
                    }
                    valueFields={
                      <>
                        <label className="block text-secondary">
                          {t('account.elDay')}
                          <input
                            className={`mt-1 block w-full ${fieldClass}`}
                            type="number"
                            min="0"
                            step="0.001"
                            value={correctDay}
                            onChange={(e) => setCorrectDay(e.target.value)}
                            disabled={correctBusy}
                            required
                          />
                        </label>
                        <label className="block text-secondary">
                          {t('account.elNight')}
                          <input
                            className={`mt-1 block w-full ${fieldClass}`}
                            type="number"
                            min="0"
                            step="0.001"
                            value={correctNight}
                            onChange={(e) => setCorrectNight(e.target.value)}
                            disabled={correctBusy}
                            required
                          />
                        </label>
                      </>
                    }
                    reason={correctReason}
                    onReasonChange={setCorrectReason}
                    confirmed={correctConfirm}
                    onConfirmedChange={setCorrectConfirm}
                    hasCharge={correctHasCharge}
                    estimatedDeltaEur={correctDelta}
                    busy={correctBusy}
                    onSubmit={() => void handleCorrect()}
                    onCancel={closeCorrection}
                  />
                ) : null}
                <MeterReadingHistory
                  utility="electricity"
                  entries={historyEntries}
                  emptyTitle={t('admin.noReadings')}
                  periodFrom={periodFrom}
                  periodTo={periodTo}
                  embedded
                  adminTable
                  supabase={supabase}
                  rowActions={(entry) => {
                    const row = pairs.find((p) => p.key === entry.actionKey);
                    if (!row) return null;
                    const showCorrect =
                      correctable?.key === row.key &&
                      electricityPairIsActive(row) &&
                      canCorrectElectricityReading(staffRole, staffActive, false);
                    if (!showCorrect) return null;
                    return (
                      <button
                        type="button"
                        className="text-sm text-accent hover:underline"
                        onClick={() => void openCorrection(row)}
                      >
                        {t('admin.meterCorrectionAction')}
                      </button>
                    );
                  }}
                />
              </>
            )
          ) : shellPropertyId != null ? (
            <AdminElectricityApartmentFinanceHistory
              key={shellPropertyId}
              supabase={supabase}
              propertyId={shellPropertyId}
              periodFrom={periodFrom}
              periodTo={periodTo}
              kindFilter={kindFilter}
              onFillUk={onFillUk}
            />
          ) : null}
        </div>
      </WorkplaceCardShell>
      {confirmDialog}
    </div>
  );
}

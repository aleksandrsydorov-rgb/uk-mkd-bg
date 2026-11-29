'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AlertCircle,
  Bell,
  BellOff,
  CalendarDays,
  ChevronDown,
  SlidersHorizontal,
  VolumeX,
  type LucideIcon,
} from 'lucide-react';
import type { Database } from '@/lib/database.types';
import {
  NOTIFICATION_MODES,
  SUGGESTED_ADMIN_NOTIFICATION_MODE,
  isSecurityMandatory,
  listEventsForPersonalPrefs,
  type NotificationMode,
} from '@/lib/email/eventCatalog';
import { previewEffectiveEvent } from '@/lib/email/notificationPolicy';
import {
  fetchMyNotificationPrefs,
  saveMyNotificationPrefs,
} from '@/lib/email/notificationPrefsClient';
import { isMissingRpcError } from '@/lib/ownershipChange';
import { toUserFacingMessage } from '@/lib/userFacingError';

type PrefsRoleHint =
  | 'admin'
  | 'staff'
  | 'owner'
  | 'engineer'
  | 'gardener'
  | 'cleaner'
  | 'accountant'
  | 'guard';

type Props = {
  supabase: SupabaseClient<Database>;
  t: (key: string, vars?: Record<string, string | number>) => string;
  roleHint?: PrefsRoleHint;
  compact?: boolean;
};

const MODE_ICONS: Record<NotificationMode, LucideIcon> = {
  ALL: Bell,
  IMPORTANT_ONLY: AlertCircle,
  DAILY_DIGEST: CalendarDays,
  CUSTOM: SlidersHorizontal,
  INFORMATIONAL_OFF: BellOff,
  NONE: VolumeX,
};

const PREVIEW_COLLAPSE = 4;

export function NotificationPreferencesPanel({
  supabase,
  t,
  roleHint = 'owner',
  compact = false,
}: Props) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [mode, setMode] = useState<NotificationMode>('ALL');
  const [savedMode, setSavedMode] = useState<NotificationMode>('ALL');
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [complexModules, setComplexModules] = useState<Record<string, boolean>>({});
  const [complexEvents, setComplexEvents] = useState<Record<string, boolean>>({});
  const [eventsOpen, setEventsOpen] = useState(true);
  const [showAllEvents, setShowAllEvents] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const prefs = await fetchMyNotificationPrefs(supabase);
      setMode(prefs.personal.mode);
      setSavedMode(prefs.personal.mode);
      setOverrides(prefs.personal.eventOverrides);
      setComplexModules(prefs.complex.modules);
      setComplexEvents(prefs.complex.events);
      setMissing(false);
    } catch (err) {
      if (isMissingRpcError(err)) {
        setMissing(true);
      } else {
        setError(toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }));
      }
    } finally {
      setLoading(false);
    }
  }, [supabase, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setShowAllEvents(false);
  }, [mode]);

  const visibleEvents = useMemo(() => listEventsForPersonalPrefs(roleHint), [roleHint]);

  const personalRole =
    roleHint === 'engineer' ||
    roleHint === 'gardener' ||
    roleHint === 'cleaner' ||
    roleHint === 'accountant' ||
    roleHint === 'guard'
      ? ('staff' as const)
      : roleHint === 'admin' || roleHint === 'staff' || roleHint === 'owner'
        ? roleHint
        : ('staff' as const);

  const previews = useMemo(() => {
    return visibleEvents.map((ev) =>
      previewEffectiveEvent({
        eventKey: ev.eventKey,
        complex: { modules: complexModules, events: complexEvents },
        personal: { mode, eventOverrides: overrides, role: personalRole },
      })
    );
  }, [visibleEvents, complexModules, complexEvents, mode, overrides, personalRole]);

  const modeEvents = useMemo(
    () => previews.filter((p) => p.effective !== 'blocked'),
    [previews]
  );

  const listedEvents = showAllEvents ? previews : modeEvents.slice(0, PREVIEW_COLLAPSE);
  const canShowMore =
    !showAllEvents && (modeEvents.length > PREVIEW_COLLAPSE || previews.length > modeEvents.length);

  function selectMode(next: NotificationMode) {
    setMode(next);
    setEventsOpen(true);
  }

  async function onSave() {
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const next = await saveMyNotificationPrefs(supabase, {
        mode,
        // Persist as staff for engineer — DB role_hint check allows admin|staff|owner only.
        roleHint:
          roleHint === 'engineer' ||
          roleHint === 'gardener' ||
          roleHint === 'cleaner' ||
          roleHint === 'accountant' ||
          roleHint === 'guard'
            ? 'staff'
            : roleHint,
        eventOverrides: mode === 'CUSTOM' ? overrides : undefined,
      });
      setMode(next.personal.mode);
      setSavedMode(next.personal.mode);
      setOverrides(next.personal.eventOverrides);
      setComplexModules(next.complex.modules);
      setComplexEvents(next.complex.events);
      setSuccess(t('notify.prefsSaved'));
    } catch (err) {
      setError(toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setSaving(false);
    }
  }

  if (missing) {
    return (
      <div className="rounded-lg border border-border p-4 text-sm text-secondary">
        {t('notify.migrationPending')}
      </div>
    );
  }

  return (
    <div className={`space-y-5 ${compact ? '' : ''}`}>
      <div>
        <h3 className="text-base font-semibold text-foreground">{t('notify.prefsTitle')}</h3>
        <p className="mt-1 text-sm text-secondary">{t('notify.prefsLead')}</p>
        {roleHint === 'admin' ? (
          <p className="mt-1 text-xs text-muted">
            {t('notify.adminModeHint', {
              mode: t(`notify.mode.${SUGGESTED_ADMIN_NOTIFICATION_MODE}`),
            })}
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-lg border border-danger/30 bg-danger-bg px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="rounded-lg border border-border px-3 py-2 text-sm text-foreground">{success}</p>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted">{t('notify.loading')}</p>
      ) : (
        <>
          <div className="space-y-3">
            <p className="text-sm font-medium text-foreground">{t('notify.modePick')}</p>
            <div
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 min-[1500px]:grid-cols-6"
              role="radiogroup"
              aria-label={t('notify.modeLabel')}
            >
              {NOTIFICATION_MODES.map((m) => {
                const Icon = MODE_ICONS[m];
                const isSaved = m === savedMode;
                const isDraft = m === mode;
                const showBadge = isSaved || (isDraft && !isSaved);
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={isDraft}
                    disabled={saving}
                    onClick={() => selectMode(m)}
                    className={`flex h-full min-h-[5.75rem] flex-col gap-2.5 rounded-2xl border p-3 text-left transition-colors disabled:opacity-50 ${
                      isDraft || isSaved
                        ? 'border-accent bg-accent-bg/40 shadow-sm'
                        : 'border-border bg-surface hover:bg-muted/25'
                    }`}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isDraft || isSaved ? 'bg-accent text-white' : 'bg-accent-bg text-accent'
                        }`}
                        aria-hidden
                      >
                        <Icon className="h-4 w-4" strokeWidth={1.75} />
                      </span>
                      {showBadge ? (
                        <span
                          className={`max-w-[calc(100%-2.75rem)] shrink truncate rounded-full px-2 py-0.5 text-[10px] font-medium leading-4 ${
                            isSaved
                              ? 'bg-accent text-white'
                              : 'border border-accent/40 bg-surface text-accent'
                          }`}
                        >
                          {isSaved ? t('notify.modeActive') : t('notify.modeSelected')}
                        </span>
                      ) : (
                        <span className="h-5 shrink-0" aria-hidden />
                      )}
                    </span>
                    <span className="min-w-0 space-y-0.5">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {t(`notify.mode.${m}` as 'notify.mode.ALL')}
                      </span>
                      <span className="block truncate text-xs leading-4 text-secondary">
                        {t(`notify.modeHint.${m}` as 'notify.modeHint.ALL')}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-xs leading-5 text-secondary">{t('notify.securityAlwaysOn')}</p>

          <div className="overflow-hidden rounded-2xl border border-border bg-surface">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
              aria-expanded={eventsOpen}
              onClick={() => setEventsOpen((v) => !v)}
            >
              <span className="text-sm font-semibold text-foreground">
                {t('notify.modeEventsTitle')}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-secondary transition-transform ${
                  eventsOpen ? 'rotate-180' : ''
                }`}
                aria-hidden
              />
            </button>

            <div hidden={!eventsOpen} className="space-y-3 border-t border-border px-4 py-3">
              {mode === 'CUSTOM' ? (
                <div className="space-y-2 rounded-xl border border-border bg-background/70 p-3">
                  <p className="text-xs font-medium text-foreground">{t('notify.customEvents')}</p>
                  {visibleEvents.map((ev) => {
                    const locked = isSecurityMandatory(ev.eventKey);
                    const complexOff =
                      complexModules[ev.moduleKey] === false ||
                      complexEvents[ev.eventKey] === false;
                    return (
                      <label
                        key={ev.eventKey}
                        className="flex items-start gap-2 text-sm text-secondary"
                      >
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={locked ? true : overrides[ev.eventKey] !== false}
                          disabled={saving || locked || complexOff}
                          onChange={(e) =>
                            setOverrides((prev) => ({
                              ...prev,
                              [ev.eventKey]: e.target.checked,
                            }))
                          }
                        />
                        <span>
                          <span className="text-sm text-foreground">
                            {t(`notify.event.${ev.eventKey}`)}
                          </span>
                          {locked ? (
                            <span className="ml-2 text-xs text-muted">
                              {t('notify.lockedSecurity')}
                            </span>
                          ) : null}
                          {complexOff ? (
                            <span className="ml-2 text-xs text-danger">
                              {t('notify.disabledByAdmin')}
                            </span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : null}

              {listedEvents.length === 0 ? (
                <p className="text-sm text-secondary">{t('notify.modeEventsEmpty')}</p>
              ) : (
                <ul className="space-y-2">
                  {listedEvents.map((p) => (
                    <li
                      key={p.eventKey}
                      className="flex items-start justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 text-foreground">
                        {t(`notify.event.${p.eventKey}`)}
                        {p.lockedSecurity ? (
                          <span className="ml-1 text-xs text-muted">
                            ({t('notify.lockedSecurity')})
                          </span>
                        ) : null}
                        {p.blockedByComplex ? (
                          <span className="ml-1 text-xs text-danger">
                            {t('notify.disabledByAdmin')}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-xs font-medium text-secondary">
                        {t(`notify.delivery.${p.effective}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {canShowMore ? (
                <button
                  type="button"
                  className="text-sm font-medium text-accent hover:underline"
                  onClick={() => setShowAllEvents(true)}
                >
                  {t('notify.showAllEvents')}
                </button>
              ) : null}
              {showAllEvents && modeEvents.length < previews.length ? (
                <button
                  type="button"
                  className="text-sm font-medium text-accent hover:underline"
                  onClick={() => setShowAllEvents(false)}
                >
                  {t('notify.hideBlockedEvents')}
                </button>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            className="rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
            disabled={saving}
            onClick={() => void onSave()}
          >
            {saving ? t('notify.saving') : t('notify.save')}
          </button>
        </>
      )}
    </div>
  );
}

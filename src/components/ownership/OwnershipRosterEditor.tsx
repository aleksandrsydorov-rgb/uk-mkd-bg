'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import {
  emptyRosterOwner,
  validateRosterForms,
  type RosterOwnerForm,
} from '@/lib/ownershipChange';

const fieldClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground';
const fieldErrorClass =
  'w-full rounded-lg border border-danger/40 bg-background px-3 py-2 text-sm text-foreground';

type Props = {
  owners: RosterOwnerForm[];
  onChange: (owners: RosterOwnerForm[]) => void;
  propertyIdealParts: number;
  disabled?: boolean;
  compact?: boolean;
  /** When true, show the red summary list (after a save/submit attempt). */
  showSummaryErrors?: boolean;
};

type FieldKey =
  | 'entity_kind'
  | 'first_name'
  | 'middle_name'
  | 'last_name'
  | 'entity_name'
  | 'eik_bulstat'
  | 'email'
  | 'ownership_share_percent'
  | 'ideal_parts_percent';

function ownerFieldIssues(o: RosterOwnerForm): Partial<Record<FieldKey, true>> {
  const issues: Partial<Record<FieldKey, true>> = {};
  const email = o.email.trim().toLowerCase();
  if (!email || !email.includes('@')) issues.email = true;
  const share = Number(o.ownership_share_percent);
  const ideal = Number(o.ideal_parts_percent);
  if (!Number.isFinite(share) || share <= 0) issues.ownership_share_percent = true;
  if (!Number.isFinite(ideal) || ideal < 0) issues.ideal_parts_percent = true;
  if (o.entity_kind === 'legal_entity') {
    if (!o.entity_name.trim()) issues.entity_name = true;
  } else {
    if (!o.first_name.trim()) issues.first_name = true;
    if (!o.last_name.trim()) issues.last_name = true;
  }
  return issues;
}

function FieldShell({
  id,
  label,
  required,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={id} className="xfer-field-label text-xs font-medium text-secondary">
        {label}
        {required ? <span className="text-danger"> *</span> : null}
      </label>
      {children}
      {hint ? (
        <p id={hintId} className="text-[11px] leading-snug text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errId} className="text-[11px] leading-snug text-danger" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(hintId?: string, errId?: string) {
  return [hintId, errId].filter(Boolean).join(' ') || undefined;
}

export function OwnershipRosterEditor({
  owners,
  onChange,
  propertyIdealParts,
  disabled = false,
  compact = false,
  showSummaryErrors = false,
}: Props) {
  const { t } = useI18n();
  const validation = validateRosterForms(owners, propertyIdealParts);
  const [touched, setTouched] = useState<Record<string, true>>({});

  function markTouched(ownerKey: string, field: FieldKey) {
    setTouched((prev) => ({ ...prev, [`${ownerKey}:${field}`]: true }));
  }

  function patch(key: string, next: Partial<RosterOwnerForm>, field?: FieldKey) {
    if (field) markTouched(key, field);
    onChange(owners.map((o) => (o.key === key ? { ...o, ...next } : o)));
  }

  function showFieldError(ownerKey: string, field: FieldKey, hasIssue: boolean) {
    if (!hasIssue) return false;
    return showSummaryErrors || Boolean(touched[`${ownerKey}:${field}`]);
  }

  const fieldErrorText = useMemo(
    () => ({
      first_name: t('xfer.errFieldFirstName'),
      last_name: t('xfer.errFieldLastName'),
      entity_name: t('xfer.errFieldEntityName'),
      email: t('xfer.errFieldEmail'),
      ownership_share_percent: t('xfer.errFieldShare'),
      ideal_parts_percent: t('xfer.errFieldIdeal'),
    }),
    [t]
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2 text-[11px]">
          <span
            className={`rounded-full border px-2.5 py-1 font-medium ${
              Math.abs(validation.shareSum - 100) < 0.001
                ? 'border-success/25 bg-success-bg text-success'
                : 'border-warning/25 bg-warning-bg text-warning'
            }`}
          >
            {t('xfer.shareSum')}: {validation.shareSum.toFixed(2)}%
          </span>
          <span
            className={`rounded-full border px-2.5 py-1 font-medium ${
              Math.abs(validation.idealSum - propertyIdealParts) < 0.000001
                ? 'border-success/25 bg-success-bg text-success'
                : 'border-warning/25 bg-warning-bg text-warning'
            }`}
          >
            {t('xfer.idealSum')}: {validation.idealSum.toFixed(3)} / {propertyIdealParts}
          </span>
        </div>
        {!disabled && (
          <button
            type="button"
            className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-hover"
            onClick={() => onChange([...owners, emptyRosterOwner()])}
          >
            {t('xfer.addOwner')}
          </button>
        )}
      </div>

      {!compact ? (
        <p className="text-xs leading-relaxed text-muted">{t('xfer.shareHint')}</p>
      ) : null}

      {showSummaryErrors && !validation.ok ? (
        <div className="rounded-[14px] border border-danger/25 bg-danger-bg px-3 py-2 text-xs text-danger">
          {validation.errors.includes('share_total') && <div>{t('xfer.errShareTotal')}</div>}
          {validation.errors.includes('ideal_total') && <div>{t('xfer.errIdealTotal')}</div>}
          {(validation.errors.includes('email') ||
            validation.errors.includes('name') ||
            validation.errors.includes('entity_name') ||
            validation.errors.includes('share') ||
            validation.errors.includes('ideal')) && <div>{t('xfer.errRosterFields')}</div>}
        </div>
      ) : null}

      {owners.map((o, idx) => {
        const issues = ownerFieldIssues(o);
        const kindId = `xfer-owner-${idx}-kind`;
        const firstId = `xfer-owner-${idx}-first`;
        const middleId = `xfer-owner-${idx}-middle`;
        const lastId = `xfer-owner-${idx}-last`;
        const entityId = `xfer-owner-${idx}-entity`;
        const eikId = `xfer-owner-${idx}-eik`;
        const emailId = `xfer-owner-${idx}-email`;
        const shareId = `xfer-owner-${idx}-share`;
        const idealId = `xfer-owner-${idx}-ideal`;
        const shareHintId = `xfer-share-hint-${idx}`;
        const idealHintId = `xfer-ideal-hint-${idx}`;
        const firstErr = showFieldError(o.key, 'first_name', Boolean(issues.first_name));
        const lastErr = showFieldError(o.key, 'last_name', Boolean(issues.last_name));
        const entityErr = showFieldError(o.key, 'entity_name', Boolean(issues.entity_name));
        const emailErr = showFieldError(o.key, 'email', Boolean(issues.email));
        const shareErr = showFieldError(
          o.key,
          'ownership_share_percent',
          Boolean(issues.ownership_share_percent)
        );
        const idealErr = showFieldError(
          o.key,
          'ideal_parts_percent',
          Boolean(issues.ideal_parts_percent)
        );

        return (
          <div
            key={o.key}
            className="space-y-2 rounded-[14px] border border-border bg-surface p-3 shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium text-secondary">
                {t('xfer.ownerN', { n: idx + 1 })}
              </div>
              {!disabled && owners.length > 1 && (
                <button
                  type="button"
                  className="text-xs text-danger"
                  onClick={() => onChange(owners.filter((x) => x.key !== o.key))}
                >
                  {t('xfer.removeOwner')}
                </button>
              )}
            </div>

            <FieldShell id={kindId} label={t('xfer.entityKindLabel')} required>
              <select
                id={kindId}
                className={fieldClass}
                disabled={disabled}
                value={o.entity_kind}
                aria-required
                onChange={(e) =>
                  patch(
                    o.key,
                    { entity_kind: e.target.value as RosterOwnerForm['entity_kind'] },
                    'entity_kind'
                  )
                }
              >
                <option value="natural_person">{t('xfer.entityNatural')}</option>
                <option value="legal_entity">{t('xfer.entityLegal')}</option>
                <option value="sole_trader">{t('xfer.entitySole')}</option>
              </select>
            </FieldShell>

            {o.entity_kind === 'legal_entity' ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <FieldShell
                  id={entityId}
                  label={t('xfer.entityName')}
                  required
                  error={entityErr ? fieldErrorText.entity_name : null}
                >
                  <input
                    id={entityId}
                    className={entityErr ? fieldErrorClass : fieldClass}
                    disabled={disabled}
                    value={o.entity_name}
                    aria-required
                    aria-invalid={entityErr || undefined}
                    aria-describedby={describedBy(
                      undefined,
                      entityErr ? `${entityId}-err` : undefined
                    )}
                    onChange={(e) => patch(o.key, { entity_name: e.target.value }, 'entity_name')}
                    onBlur={() => markTouched(o.key, 'entity_name')}
                  />
                </FieldShell>
                <FieldShell id={eikId} label={t('xfer.eik')}>
                  <input
                    id={eikId}
                    className={fieldClass}
                    disabled={disabled}
                    value={o.eik_bulstat}
                    onChange={(e) => patch(o.key, { eik_bulstat: e.target.value }, 'eik_bulstat')}
                  />
                </FieldShell>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-3">
                <FieldShell
                  id={firstId}
                  label={t('account.firstName')}
                  required
                  error={firstErr ? fieldErrorText.first_name : null}
                >
                  <input
                    id={firstId}
                    className={firstErr ? fieldErrorClass : fieldClass}
                    disabled={disabled}
                    value={o.first_name}
                    aria-required
                    aria-invalid={firstErr || undefined}
                    aria-describedby={describedBy(
                      undefined,
                      firstErr ? `${firstId}-err` : undefined
                    )}
                    onChange={(e) => patch(o.key, { first_name: e.target.value }, 'first_name')}
                    onBlur={() => markTouched(o.key, 'first_name')}
                  />
                </FieldShell>
                <FieldShell id={middleId} label={t('admin.bookMiddleName')}>
                  <input
                    id={middleId}
                    className={fieldClass}
                    disabled={disabled}
                    value={o.middle_name}
                    onChange={(e) => patch(o.key, { middle_name: e.target.value }, 'middle_name')}
                  />
                </FieldShell>
                <FieldShell
                  id={lastId}
                  label={t('account.lastName')}
                  required
                  error={lastErr ? fieldErrorText.last_name : null}
                >
                  <input
                    id={lastId}
                    className={lastErr ? fieldErrorClass : fieldClass}
                    disabled={disabled}
                    value={o.last_name}
                    aria-required
                    aria-invalid={lastErr || undefined}
                    aria-describedby={describedBy(
                      undefined,
                      lastErr ? `${lastId}-err` : undefined
                    )}
                    onChange={(e) => patch(o.key, { last_name: e.target.value }, 'last_name')}
                    onBlur={() => markTouched(o.key, 'last_name')}
                  />
                </FieldShell>
              </div>
            )}

            <div className="grid gap-2 sm:grid-cols-3">
              <FieldShell
                id={emailId}
                label={t('xfer.emailLabel')}
                required
                error={emailErr ? fieldErrorText.email : null}
              >
                <input
                  id={emailId}
                  className={emailErr ? fieldErrorClass : fieldClass}
                  disabled={disabled}
                  type="email"
                  autoComplete="email"
                  value={o.email}
                  aria-required
                  aria-invalid={emailErr || undefined}
                  aria-describedby={describedBy(
                    undefined,
                    emailErr ? `${emailId}-err` : undefined
                  )}
                  onChange={(e) => patch(o.key, { email: e.target.value }, 'email')}
                  onBlur={() => markTouched(o.key, 'email')}
                />
              </FieldShell>

              <div className="grid min-w-0 gap-1">
                <label htmlFor={shareId} className="xfer-field-label text-xs font-medium text-secondary">
                  {t('xfer.sharePercent')}
                  <span className="text-danger"> *</span>
                </label>
                <input
                  id={shareId}
                  className={shareErr ? fieldErrorClass : fieldClass}
                  disabled={disabled}
                  inputMode="decimal"
                  value={o.ownership_share_percent}
                  aria-required
                  aria-invalid={shareErr || undefined}
                  aria-describedby={describedBy(
                    shareHintId,
                    shareErr ? `${shareId}-err` : undefined
                  )}
                  onChange={(e) =>
                    patch(o.key, { ownership_share_percent: e.target.value }, 'ownership_share_percent')
                  }
                  onBlur={() => markTouched(o.key, 'ownership_share_percent')}
                />
                <p id={shareHintId} className="text-[11px] leading-snug text-muted">
                  {t('xfer.shareFieldHint')}
                </p>
                {shareErr ? (
                  <p id={`${shareId}-err`} className="text-[11px] leading-snug text-danger" role="alert">
                    {fieldErrorText.ownership_share_percent}
                  </p>
                ) : null}
              </div>

              <div className="grid min-w-0 gap-1">
                <label htmlFor={idealId} className="xfer-field-label text-xs font-medium text-secondary">
                  {t('xfer.idealParts')}
                  <span className="text-danger"> *</span>
                </label>
                <input
                  id={idealId}
                  className={idealErr ? fieldErrorClass : fieldClass}
                  disabled={disabled}
                  inputMode="decimal"
                  value={o.ideal_parts_percent}
                  aria-required
                  aria-invalid={idealErr || undefined}
                  aria-describedby={describedBy(
                    idealHintId,
                    idealErr ? `${idealId}-err` : undefined
                  )}
                  onChange={(e) =>
                    patch(o.key, { ideal_parts_percent: e.target.value }, 'ideal_parts_percent')
                  }
                  onBlur={() => markTouched(o.key, 'ideal_parts_percent')}
                />
                <p id={idealHintId} className="text-[11px] leading-snug text-muted">
                  {t('xfer.idealFieldHint', {
                    total: Number(propertyIdealParts).toFixed(3),
                  })}
                </p>
                {idealErr ? (
                  <p id={`${idealId}-err`} className="text-[11px] leading-snug text-danger" role="alert">
                    {fieldErrorText.ideal_parts_percent}
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

'use client';

import type { ReactNode } from 'react';
import { FilterX } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { adminFieldClass } from '@/components/admin/AdminUi';

/**
 * Shared register filters shell for utility workplaces (Water tabs and siblings).
 * Layout / spacing / field sizes are owned here — callers only pass applicable controls.
 */

export const utilityRegisterFilterLabelClass = 'block text-xs font-medium text-secondary';
export const utilityRegisterFilterSearchClass = `mt-1 block w-44 max-w-full ${adminFieldClass}`;
export const utilityRegisterFilterSelectClass = `mt-1 block w-28 max-w-full ${adminFieldClass}`;
export const utilityRegisterFilterDateClass = `mt-1 block w-36 max-w-full ${adminFieldClass}`;
export const utilityRegisterFilterSelectWideClass = `mt-1 block w-36 max-w-full ${adminFieldClass}`;
export const utilityRegisterFilterIconBtnClass =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-secondary hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40';

type SelectOption = { value: string; label: string };

export function AdminUtilityRegisterFiltersBar({
  search,
  section,
  block,
  periodFrom,
  periodTo,
  extras,
  reset,
  afterReset,
  trailingActions,
  countLabel,
  primaryAction,
  hint,
  /** No nested card chrome — for use inside a parent workplace panel. */
  embedded = false,
}: {
  search?: {
    value: string;
    onChange: (v: string) => void;
    placeholder?: string;
    label?: string;
  };
  section?: {
    value: string;
    onChange: (v: string) => void;
    options: SelectOption[];
    label?: string;
  };
  block?: {
    value: string;
    onChange: (v: string) => void;
    options: SelectOption[];
    label?: string;
  };
  periodFrom?: {
    value: string;
    onChange: (v: string) => void;
    label?: string;
  };
  periodTo?: {
    value: string;
    onChange: (v: string) => void;
    label?: string;
    min?: string;
  };
  /** Tab-specific controls after the shared date fields (balance, sort, …). */
  extras?: ReactNode;
  reset?: {
    disabled?: boolean;
    onClick: () => void;
  };
  /** Compact content after reset in the same filter group (e.g. shown count). */
  afterReset?: ReactNode;
  /** Icon/actions after reset, same filter row (e.g. add / export). */
  trailingActions?: ReactNode;
  countLabel?: ReactNode;
  primaryAction?: ReactNode;
  /** Collapsible range / scope help — short summary, long detail. */
  hint?: {
    summary: string;
    detail: string;
  } | null;
  embedded?: boolean;
}) {
  const { t } = useI18n();
  const showToolbar = countLabel != null || primaryAction != null;

  return (
    <div
      className={
        embedded
          ? 'space-y-2'
          : 'space-y-2 rounded-[14px] border border-border bg-surface-secondary/40 px-3 py-3'
      }
    >
      {showToolbar ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {countLabel != null ? (
            <p className="mr-auto text-xs tabular-nums text-muted">{countLabel}</p>
          ) : null}
          {primaryAction}
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-x-2 gap-y-2 xl:flex-nowrap">
        <div className="flex min-w-0 flex-1 flex-wrap items-end gap-x-2 gap-y-2 xl:flex-nowrap">
          {search ? (
            <label className={utilityRegisterFilterLabelClass}>
              {search.label ?? t('admin.utilRegFilterSearch')}
              <input
                type="search"
                value={search.value}
                onChange={(e) => search.onChange(e.target.value)}
                placeholder={search.placeholder}
                className={utilityRegisterFilterSearchClass}
              />
            </label>
          ) : null}

          {section ? (
            <label className={utilityRegisterFilterLabelClass}>
              {section.label ?? t('admin.utilRegFilterSection')}
              <select
                value={section.value}
                onChange={(e) => section.onChange(e.target.value)}
                className={utilityRegisterFilterSelectClass}
              >
                <option value="">{t('admin.sfFilterAll')}</option>
                {section.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {block ? (
            <label className={utilityRegisterFilterLabelClass}>
              {block.label ?? t('admin.waterMetersFilterBlock')}
              <select
                value={block.value}
                onChange={(e) => block.onChange(e.target.value)}
                className={utilityRegisterFilterSelectClass}
              >
                <option value="">{t('admin.sfFilterAll')}</option>
                {block.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {periodFrom ? (
            <label className={utilityRegisterFilterLabelClass}>
              {periodFrom.label ?? t('admin.utilRegDateFrom')}
              <input
                type="date"
                value={periodFrom.value}
                onChange={(e) => periodFrom.onChange(e.target.value)}
                className={utilityRegisterFilterDateClass}
              />
            </label>
          ) : null}

          {periodTo ? (
            <label className={utilityRegisterFilterLabelClass}>
              {periodTo.label ?? t('admin.utilRegDateTo')}
              <input
                type="date"
                value={periodTo.value}
                min={periodTo.min}
                onChange={(e) => periodTo.onChange(e.target.value)}
                className={utilityRegisterFilterDateClass}
              />
            </label>
          ) : null}

          {extras}
          {afterReset}
        </div>

        {reset || trailingActions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-end">
            {reset ? (
              <button
                type="button"
                disabled={reset.disabled}
                onClick={reset.onClick}
                title={t('admin.sfFilterReset')}
                aria-label={t('admin.sfFilterReset')}
                className={utilityRegisterFilterIconBtnClass}
              >
                <FilterX className="h-4 w-4" strokeWidth={1.75} aria-hidden />
              </button>
            ) : null}
            {trailingActions}
          </div>
        ) : null}
      </div>

      {hint ? (
        <details className="group text-[11px] text-muted">
          <summary className="cursor-pointer list-none select-none text-secondary marker:content-none hover:text-foreground [&::-webkit-details-marker]:hidden">
            <span className="underline-offset-2 group-open:no-underline">
              {hint.summary}
              <span className="ml-1 text-accent group-open:hidden">{t('admin.utilRegFilterHintMore')}</span>
            </span>
          </summary>
          <p className="mt-1.5 max-w-4xl leading-relaxed">{hint.detail}</p>
        </details>
      ) : null}
    </div>
  );
}

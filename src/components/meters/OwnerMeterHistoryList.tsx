'use client';

import { useMemo } from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { formatEur, formatKwh, formatM3 } from '@/lib/utilities';
import { StatusBadge } from '@/components/account/ownerUi';

export type OwnerMeterHistoryReadingRow = {
  kind: 'reading';
  id: string;
  date: string;
  meterNumber: string | null;
  utility: 'water' | 'electricity';
  valuePrimary: number | null;
  valueSecondary: number | null;
  /** Linked charge only — never inferred by date. */
  chargeEur: number | null;
  cancelled: boolean;
};

export type OwnerMeterHistoryOperationRow = {
  kind: 'operation';
  id: string;
  date: string;
  label: string;
  amountEur: number;
  credit: boolean;
};

export type OwnerMeterHistoryRow = OwnerMeterHistoryReadingRow | OwnerMeterHistoryOperationRow;

function sortNewest(rows: OwnerMeterHistoryRow[]): OwnerMeterHistoryRow[] {
  return [...rows].sort((a, b) => {
    const da = a.date;
    const db = b.date;
    if (da !== db) return db.localeCompare(da);
    return b.id.localeCompare(a.id);
  });
}

export function OwnerMeterHistoryList({
  rows,
  emptyTitle,
}: {
  rows: OwnerMeterHistoryRow[];
  emptyTitle: string;
}) {
  const { t, dateLocale, locale } = useI18n();
  const visible = useMemo(() => sortNewest(rows), [rows]);

  if (visible.length === 0) {
    return <p className="py-2 text-sm text-secondary">{emptyTitle}</p>;
  }

  return (
    <ul className="divide-y divide-border/70 text-sm">
      {visible.map((row) => {
        if (row.kind === 'operation') {
          const amountCls = row.credit ? 'text-success' : 'text-danger';
          const amountText = `${row.credit ? '−' : '+'}${formatEur(row.amountEur, dateLocale)}`;
          return (
            <li
              key={row.id}
              className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto] sm:items-baseline"
            >
              <span className="tabular-nums text-secondary sm:col-start-1">
                {formatOwnerDate(row.date, dateLocale)}
              </span>
              <span className={`justify-self-end text-right font-medium tabular-nums sm:hidden ${amountCls}`}>
                {amountText}
              </span>
              <span className="col-span-2 text-foreground sm:col-span-1 sm:col-start-2">{row.label}</span>
              <span
                className={`hidden font-medium tabular-nums sm:col-start-3 sm:block sm:justify-self-end sm:text-right ${amountCls}`}
              >
                {amountText}
              </span>
            </li>
          );
        }

        const unit = row.utility === 'water' ? t('account.m3') : t('account.kwh');
        const fmt = (v: number | null) => {
          if (v == null || !Number.isFinite(v)) return '—';
          return row.utility === 'water' ? `${formatM3(v, locale)} ${unit}` : `${formatKwh(v, locale)} ${unit}`;
        };
        const readingText =
          row.utility === 'water'
            ? fmt(row.valuePrimary)
            : `${t('account.elDayShort')} ${fmt(row.valuePrimary)} · ${t('account.elNightShort')} ${fmt(row.valueSecondary)}`;

        return (
          <li
            key={row.id}
            className={`space-y-1 py-2.5 ${row.cancelled ? 'opacity-75' : ''}`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="tabular-nums text-secondary">
                {formatOwnerDate(row.date, dateLocale)}
              </span>
              {row.cancelled ? (
                <StatusBadge label={t('account.utilReversed')} tone="danger" />
              ) : null}
            </div>
            <p className={`text-foreground ${row.cancelled ? 'line-through decoration-danger/40' : ''}`}>
              {readingText}
            </p>
            {row.utility === 'water' && row.meterNumber ? (
              <p className="text-xs text-muted">
                {t('account.meterLabel')}: {row.meterNumber}
              </p>
            ) : null}
            {row.chargeEur != null && row.chargeEur > 0 && !row.cancelled ? (
              <p className="text-xs text-secondary">
                {t('account.utilCharged')}:{' '}
                <span className="font-medium tabular-nums text-foreground">
                  {formatEur(row.chargeEur, dateLocale)}
                </span>
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

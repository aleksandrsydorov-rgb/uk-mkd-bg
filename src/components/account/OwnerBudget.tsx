'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import { ownerVisibleError } from '@/lib/ownerError';
import { isMissingRelation } from '@/lib/polls';
import { categoryLabel, moneyEur, type OwnerBudgetPayload } from '@/lib/budget';
import { EmptyState, TextLinkButton } from '@/components/account/ownerUi';

export type OwnerBudgetMode = 'plan' | 'execution';

const EXECUTION_VISIBLE_ROWS = 8;

type ExecRow = {
  category_id: string;
  category_name_ru: string;
  category_name_en?: string;
  category_name_bg?: string;
  planned: number;
  spent: number;
  difference: number;
  pct: number;
  overspent: boolean;
};

function executionPct(spent: number, planned: number) {
  if (planned > 0) return (spent / planned) * 100;
  if (spent > 0) return 100;
  return 0;
}

function formatPct(value: number, locale: string) {
  const loc = locale.startsWith('en') ? 'en-GB' : locale.startsWith('bg') ? 'bg-BG' : 'ru-RU';
  const rounded = Math.round(value * 10) / 10;
  const text = rounded.toLocaleString(loc, {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  });
  return `${text} %`;
}

function ExecutionBar({
  pct,
  overspent,
  locale,
  compact = false,
}: {
  pct: number;
  overspent: boolean;
  locale: string;
  compact?: boolean;
}) {
  const fill = Math.min(Math.max(pct, 0), 100);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div
        className={`min-w-[4.5rem] flex-1 overflow-hidden rounded-full bg-hover ${
          compact ? 'h-1.5' : 'h-2'
        }`}
      >
        <div
          className={`h-full rounded-full ${overspent ? 'bg-danger/70' : 'bg-accent'}`}
          style={{ width: `${fill}%` }}
        />
      </div>
      <span
        className={`shrink-0 tabular-nums ${compact ? 'text-[11px]' : 'text-xs'} ${
          overspent ? 'font-medium text-danger' : 'text-secondary'
        }`}
      >
        {formatPct(pct, locale)}
      </span>
    </div>
  );
}

function ExecutionRing({
  pct,
  overspent,
  label,
  locale,
}: {
  pct: number;
  overspent: boolean;
  label: string;
  locale: string;
}) {
  const size = 88;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const fill = Math.min(Math.max(pct, 0), 100);
  const offset = c - (fill / 100) * c;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-hover"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className={overspent ? 'text-danger/70' : 'text-accent'}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-1 text-center">
        <span className="text-[10px] leading-tight text-muted">{label}</span>
        <span
          className={`text-sm font-semibold tabular-nums leading-tight ${
            overspent ? 'text-danger' : 'text-foreground'
          }`}
        >
          {formatPct(pct, locale)}
        </span>
      </div>
    </div>
  );
}

export function OwnerBudget({
  supabase,
  calendarYear,
  mode = 'plan',
  hideYearPicker = false,
  embedded = false,
}: {
  supabase: SupabaseClient<Database>;
  /** Shared complex year from parent («Работа УК»). */
  calendarYear: number;
  mode?: OwnerBudgetMode;
  /** Parent shows the year control once for all UK-work tabs. */
  hideYearPicker?: boolean;
  /** Skip page-level title when inside PillTabs. */
  embedded?: boolean;
}) {
  const { t, locale } = useI18n();
  const [payload, setPayload] = useState<OwnerBudgetPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAllArticles, setShowAllArticles] = useState(false);

  const catName = useCallback(
    (row: {
      category_code?: string;
      category_name_ru: string;
      category_name_en?: string;
      category_name_bg?: string;
    }) =>
      categoryLabel(
        {
          code: row.category_code ?? '',
          name_ru: row.category_name_ru,
          name_en: row.category_name_en ?? '',
          name_bg: row.category_name_bg ?? '',
        },
        locale,
      ),
    [locale],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('owner_get_budget_year', {
        p_calendar_year: calendarYear,
      });
      if (rpcErr) {
        if (isMissingRelation(rpcErr, 'owner_get_budget_year')) {
          setPayload(null);
          setError(t('account.budgetUnavailable'));
          return;
        }
        throw rpcErr;
      }
      setPayload((data as OwnerBudgetPayload | null) ?? null);
    } catch (e: unknown) {
      setError(ownerVisibleError(e, t('err.loadApt'), t));
    } finally {
      setLoading(false);
    }
  }, [supabase, t, calendarYear]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setShowAllArticles(false);
  }, [calendarYear, mode]);

  const planLines = payload?.lines ?? [];
  const executionRows = payload?.execution ?? [];

  /** Confirmed spend / opening present — do not treat all-zero RPC rows as ready execution. */
  const hasComparableExecution = useMemo(
    () =>
      executionRows.some((row) => {
        const total = Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0);
        const opening = Number(row.opening_amount_eur ?? 0);
        const operational = Number(row.operational_amount_eur ?? 0);
        return total > 0 || opening > 0 || operational > 0;
      }),
    [executionRows],
  );

  const execRows: ExecRow[] = useMemo(() => {
    return executionRows
      .filter(
        (row) =>
          Number(row.planned_amount_eur ?? 0) > 0 ||
          Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0) > 0,
      )
      .map((row) => {
        const planned = Number(row.planned_amount_eur ?? 0);
        const spent = Number(row.total_expenses_eur ?? row.actual_amount_eur ?? 0);
        const difference = Number(
          row.plan_remainder_eur ?? row.remaining_amount_eur ?? planned - spent,
        );
        const pct = executionPct(spent, planned);
        return {
          category_id: row.category_id,
          category_name_ru: row.category_name_ru,
          category_name_en: row.category_name_en,
          category_name_bg: row.category_name_bg,
          planned,
          spent,
          difference,
          pct,
          overspent: spent > planned + 1e-9 && planned > 0,
        };
      });
  }, [executionRows]);

  const totals = useMemo(() => {
    const planned = execRows.reduce((s, r) => s + r.planned, 0);
    const spent = execRows.reduce((s, r) => s + r.spent, 0);
    return {
      planned,
      spent,
      difference: planned - spent,
      pct: executionPct(spent, planned),
      overspent: spent > planned + 1e-9 && planned > 0,
    };
  }, [execRows]);

  const planTotal = useMemo(
    () => planLines.reduce((s, r) => s + Number(r.planned_amount_eur ?? 0), 0),
    [planLines],
  );

  const visibleExecRows = showAllArticles
    ? execRows
    : execRows.slice(0, EXECUTION_VISIBLE_ROWS);
  const hasHiddenArticles = execRows.length > EXECUTION_VISIBLE_ROWS;

  const factBarWidth =
    totals.planned > 0 ? Math.min(100, (totals.spent / totals.planned) * 100) : totals.spent > 0 ? 100 : 0;

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-5'}>
      {!embedded ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">
              {mode === 'execution' ? t('account.ukWorkTabExecution') : t('account.budget')}
            </h2>
            <p className="mt-1 text-sm text-secondary">
              {mode === 'execution' ? t('account.budgetExecutionLead') : t('account.budgetPlanLead')}
            </p>
          </div>
          {!hideYearPicker ? (
            <label className="grid gap-1 text-xs text-secondary">
              {t('account.budgetYear')}
              <input
                type="number"
                className="min-h-10 rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                value={calendarYear}
                readOnly
              />
            </label>
          ) : null}
        </div>
      ) : null}

      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-muted">{t('common.loading')}</p>
      ) : !payload?.year ? (
        <EmptyState title={t('account.budgetEmpty')} text={t('account.budgetEmptyHint')} />
      ) : mode === 'plan' ? (
        planLines.length === 0 ? (
          <EmptyState title={t('account.budgetEmpty')} text={t('account.budgetEmptyHint')} />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[20rem] text-sm">
              <thead>
                <tr className="border-b border-border bg-background text-left text-xs text-muted">
                  <th className="px-3 py-2 font-medium">{t('account.budgetCategory')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('account.budgetPlanned')}</th>
                </tr>
              </thead>
              <tbody>
                {planLines.map((row) => (
                  <tr key={row.category_id} className="border-b border-border">
                    <td className="px-3 py-2.5 text-foreground">{catName(row)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                      {moneyEur(row.planned_amount_eur)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border bg-surface-secondary/50">
                  <td className="px-3 py-2.5 text-sm font-semibold text-foreground">
                    {t('account.budgetTotalRow')}
                  </td>
                  <td className="px-3 py-2.5 text-right text-sm font-semibold tabular-nums text-foreground">
                    {moneyEur(planTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )
      ) : !hasComparableExecution || planLines.length === 0 ? (
        <EmptyState
          title={t('account.budgetExecutionEmpty')}
          text={t('account.budgetExecutionEmptyHint')}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-5 rounded-xl border border-border bg-surface px-4 py-3 sm:gap-8">
            <ExecutionRing
              pct={totals.pct}
              overspent={totals.overspent}
              label={t('account.budgetExecutedShort')}
              locale={locale}
            />
            <div className="min-w-[12rem] flex-1 space-y-3">
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="text-secondary">{t('account.budgetPlanned')}</span>
                  <span className="font-medium tabular-nums text-foreground">
                    {moneyEur(totals.planned)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-hover">
                  <div className="h-full w-full rounded-full bg-foreground/70" />
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="text-secondary">{t('account.budgetActual')}</span>
                  <span className="font-medium tabular-nums text-foreground">
                    {moneyEur(totals.spent)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-hover">
                  <div
                    className={`h-full rounded-full ${totals.overspent ? 'bg-danger/70' : 'bg-accent'}`}
                    style={{ width: `${factBarWidth}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[36rem] text-sm">
              <thead>
                <tr className="border-b border-border bg-background text-left text-xs text-muted">
                  <th className="px-3 py-2 font-medium">{t('account.budgetCategory')}</th>
                  <th className="min-w-[9rem] px-3 py-2 font-medium">
                    {t('account.budgetExecutionCol')}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">{t('account.budgetPlanned')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('account.budgetActual')}</th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t('account.budgetDifference')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleExecRows.map((row) => (
                  <tr key={row.category_id} className="border-b border-border">
                    <td className="px-3 py-2.5 text-foreground">{catName(row)}</td>
                    <td className="px-3 py-2.5">
                      <ExecutionBar pct={row.pct} overspent={row.overspent} locale={locale} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                      {moneyEur(row.planned)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-foreground">
                      {moneyEur(row.spent)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right tabular-nums ${
                        row.overspent ? 'font-medium text-danger' : 'text-foreground'
                      }`}
                    >
                      {moneyEur(row.difference)}
                    </td>
                  </tr>
                ))}
                {hasHiddenArticles ? (
                  <tr className="border-b border-border">
                    <td colSpan={5} className="px-3 py-2">
                      <TextLinkButton onClick={() => setShowAllArticles((v) => !v)}>
                        {showAllArticles
                          ? t('account.budgetHideArticles')
                          : t('account.budgetShowAllArticles')}
                      </TextLinkButton>
                    </td>
                  </tr>
                ) : null}
              </tbody>
              <tfoot>
                <tr className="border-t border-border bg-surface-secondary/50">
                  <td className="px-3 py-2.5 text-sm font-semibold text-foreground">
                    {t('account.budgetTotalRow')}
                  </td>
                  <td className="px-3 py-2.5">
                    <ExecutionBar pct={totals.pct} overspent={totals.overspent} locale={locale} />
                  </td>
                  <td className="px-3 py-2.5 text-right text-sm font-semibold tabular-nums text-foreground">
                    {moneyEur(totals.planned)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-sm font-semibold tabular-nums text-foreground">
                    {moneyEur(totals.spent)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right text-sm font-semibold tabular-nums ${
                      totals.overspent ? 'text-danger' : 'text-foreground'
                    }`}
                  >
                    {moneyEur(totals.difference)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

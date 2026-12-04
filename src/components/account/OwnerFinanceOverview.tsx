'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { useI18n } from '@/i18n/I18nProvider';
import {
  balanceTone,
  emptyBalance,
  formatEur,
  type UtilityBalance,
} from '@/lib/utilities';
import type { FinanceTab } from '@/components/account/OwnerUtilities';
import { firstDepositBalance } from '@/lib/ownerDeposit';

function firstBalance(data: UtilityBalance[] | UtilityBalance | null | undefined): UtilityBalance {
  const row = !data ? null : Array.isArray(data) ? data[0] ?? null : data;
  return row ? { ...emptyBalance(), ...row } : emptyBalance();
}

function statusLabel(
  balance: number,
  t: (key: 'account.utilStatusDebt' | 'account.utilStatusOver' | 'account.utilStatusSettled') => string,
) {
  const tone = balanceTone(balance);
  if (tone === 'debt') return t('account.utilStatusDebt');
  if (tone === 'over') return t('account.utilStatusOver');
  return t('account.utilStatusSettled');
}

function amountClass(balance: number) {
  if (balance > 0) return 'text-danger';
  if (balance < 0) return 'text-success';
  return 'text-foreground';
}

type Card = {
  key: Exclude<FinanceTab, 'overview' | 'tariffs'>;
  title: string;
  balance: number | null;
  loading: boolean;
  failed: boolean;
  /** Deposit wallet shows available funds (credit), not debt. */
  deposit?: boolean;
};

export function OwnerFinanceOverview({
  supabase,
  propertyId,
  supportDebt,
  supportOver,
  supportFeeEnabled,
  waterEnabled,
  electricityEnabled,
  capitalEnabled,
  internetEnabled,
  onOpenTab,
}: {
  supabase: SupabaseClient<Database>;
  propertyId: number;
  supportDebt: number;
  supportOver: number;
  supportFeeEnabled: boolean;
  waterEnabled: boolean;
  electricityEnabled: boolean;
  capitalEnabled: boolean;
  internetEnabled: boolean;
  onOpenTab: (tab: Exclude<FinanceTab, 'overview' | 'tariffs'>) => void;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [water, setWater] = useState<UtilityBalance | null>(null);
  const [electricity, setElectricity] = useState<UtilityBalance | null>(null);
  const [capital, setCapital] = useState<UtilityBalance | null>(null);
  const [internet, setInternet] = useState<UtilityBalance | null>(null);
  const [waterFailed, setWaterFailed] = useState(false);
  const [electricityFailed, setElectricityFailed] = useState(false);
  const [capitalFailed, setCapitalFailed] = useState(false);
  const [internetFailed, setInternetFailed] = useState(false);
  const [depositBalance, setDepositBalance] = useState<number | null>(null);
  const [depositFailed, setDepositFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setWaterFailed(false);
    setElectricityFailed(false);
    setCapitalFailed(false);
    setInternetFailed(false);
    setDepositFailed(false);
    try {
      const jobs: Promise<unknown>[] = [];
      jobs.push(
        Promise.resolve(
          supabase.rpc('get_owner_deposit_balance' as never, {
            p_property_id: propertyId,
          } as never),
        ).then((res) => {
          if (res.error) {
            setDepositBalance(null);
            setDepositFailed(true);
          } else {
            setDepositBalance(firstDepositBalance(res.data as never).balance_eur);
          }
        }),
      );
      if (waterEnabled) {
        jobs.push(
          Promise.resolve(supabase.rpc('get_water_balance', { p_property_id: propertyId })).then((res) => {
            if (res.error) {
              setWater(null);
              setWaterFailed(true);
            } else {
              setWater(firstBalance(res.data as UtilityBalance[] | null));
            }
          }),
        );
      } else setWater(null);
      if (electricityEnabled) {
        jobs.push(
          Promise.resolve(supabase.rpc('get_electricity_balance', { p_property_id: propertyId })).then(
            (res) => {
              if (res.error) {
                setElectricity(null);
                setElectricityFailed(true);
              } else {
                setElectricity(firstBalance(res.data as UtilityBalance[] | null));
              }
            },
          ),
        );
      } else setElectricity(null);
      if (capitalEnabled) {
        jobs.push(
          Promise.resolve(supabase.rpc('get_capital_repair_balance', { p_property_id: propertyId })).then(
            (res) => {
              if (res.error) {
                setCapital(null);
                setCapitalFailed(true);
              } else {
                setCapital(firstBalance(res.data as UtilityBalance[] | null));
              }
            },
          ),
        );
      } else setCapital(null);
      if (internetEnabled) {
        jobs.push(
          Promise.resolve(supabase.rpc('get_internet_balance', { p_property_id: propertyId })).then((res) => {
            if (res.error) {
              setInternet(null);
              setInternetFailed(true);
            } else {
              setInternet(firstBalance(res.data as UtilityBalance[] | null));
            }
          }),
        );
      } else setInternet(null);
      await Promise.all(jobs);
    } finally {
      setLoading(false);
    }
  }, [
    supabase,
    propertyId,
    waterEnabled,
    electricityEnabled,
    capitalEnabled,
    internetEnabled,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const supportNet = supportDebt > 0 ? supportDebt : supportOver > 0 ? -supportOver : 0;

  const cards: Card[] = [];
  if (supportFeeEnabled) {
    cards.push({
      key: 'support',
      title: t('account.financeTabSupport'),
      balance: supportNet,
      loading: false,
      failed: false,
    });
  }
  if (waterEnabled) {
    cards.push({
      key: 'water',
      title: t('account.financeTabWater'),
      balance: water != null ? Number(water.balance_eur) : null,
      loading,
      failed: waterFailed,
    });
  }
  if (electricityEnabled) {
    cards.push({
      key: 'electricity',
      title: t('account.financeTabElectricity'),
      balance: electricity != null ? Number(electricity.balance_eur) : null,
      loading,
      failed: electricityFailed,
    });
  }
  if (capitalEnabled) {
    cards.push({
      key: 'capital',
      title: t('account.financeTabCapital'),
      balance: capital != null ? Number(capital.balance_eur) : null,
      loading,
      failed: capitalFailed,
    });
  }
  if (internetEnabled) {
    cards.push({
      key: 'internet',
      title: t('account.financeTabInternet'),
      balance: internet != null ? Number(internet.balance_eur) : null,
      loading,
      failed: internetFailed,
    });
  }
  cards.push({
    key: 'deposit',
    title: t('account.financeTabDeposit'),
    balance: depositBalance,
    loading,
    failed: depositFailed,
    deposit: true,
  });

  if (cards.length === 0) {
    return <p className="text-sm text-secondary">{t('account.financeOverviewEmpty')}</p>;
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {cards.map((card) => {
        const bal = card.balance;
        const ready = !card.loading && !card.failed && bal != null;
        if (card.deposit) {
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => onOpenTab(card.key)}
              className="flex flex-col rounded-xl border border-border bg-background px-4 py-3 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <span
                className={`mb-2 h-0.5 w-8 rounded-full ${ready && bal > 0 ? 'bg-success' : 'bg-border'}`}
                aria-hidden
              />
              <span className="text-sm font-semibold text-foreground">{card.title}</span>
              <span
                className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
                  ready && bal > 0 ? 'text-success' : 'text-foreground'
                }`}
              >
                {card.loading
                  ? t('common.loading')
                  : card.failed || bal == null
                    ? '—'
                    : formatEur(bal)}
              </span>
              <span className="mt-1 text-xs text-secondary">{t('account.depositBalance')}</span>
            </button>
          );
        }
        const debt = ready ? Math.max(0, bal) : null;
        const over = ready ? Math.max(0, -bal) : null;
        const toneCls = ready ? amountClass(bal) : 'text-muted';
        const barCls =
          ready && bal > 0 ? 'bg-danger' : ready && bal < 0 ? 'bg-success' : 'bg-border';
        return (
          <button
            key={card.key}
            type="button"
            onClick={() => onOpenTab(card.key)}
            className="flex flex-col rounded-xl border border-border bg-background px-4 py-3 text-left transition hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <span className={`mb-2 h-0.5 w-8 rounded-full ${barCls}`} aria-hidden />
            <span className="text-sm font-semibold text-foreground">{card.title}</span>
            <span className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${toneCls}`}>
              {card.loading
                ? t('common.loading')
                : card.failed || bal == null
                  ? '—'
                  : formatEur(Math.abs(bal))}
            </span>
            <span className="mt-1 text-xs text-secondary">
              {card.loading || card.failed || bal == null
                ? '—'
                : statusLabel(bal, t)}
            </span>
            <span className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
              <span className="rounded-lg border border-border bg-surface px-2 py-1.5">
                <span className="block text-muted">{t('account.debt')}</span>
                <span className={`mt-0.5 block font-medium tabular-nums ${debt && debt > 0 ? 'text-danger' : 'text-foreground'}`}>
                  {debt == null ? '—' : formatEur(debt)}
                </span>
              </span>
              <span className="rounded-lg border border-border bg-surface px-2 py-1.5">
                <span className="block text-muted">{t('account.overpay')}</span>
                <span className={`mt-0.5 block font-medium tabular-nums ${over && over > 0 ? 'text-success' : 'text-foreground'}`}>
                  {over == null ? '—' : formatEur(over)}
                </span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

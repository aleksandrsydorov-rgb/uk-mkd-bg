'use client';

import { useI18n } from '@/i18n/I18nProvider';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { formatElectricityTariff, type CurrentElectricityTariffView } from '@/lib/electricity';
import type { CurrentWaterTariffView } from '@/lib/utilities';

export type CapitalTariffView = {
  valid_from: string | null;
  rate_natural_eur: number | null;
  rate_legal_eur: number | null;
  amount_eur: number | null;
  unit_code: string | null;
} | null;

export type InternetTariffView = {
  valid_from: string | null;
  month_rate_eur: number | null;
  day_rate_eur: number | null;
} | null;

type Row = {
  key: string;
  title: string;
  rate: string;
  unit: string;
  period: string;
};

export function OwnerFinanceTariffs({
  supportFeeEnabled,
  waterEnabled,
  electricityEnabled,
  capitalEnabled,
  internetEnabled,
  supportRate,
  waterTariff,
  electricityTariff,
  capitalTariff,
  internetTariff,
}: {
  supportFeeEnabled: boolean;
  waterEnabled: boolean;
  electricityEnabled: boolean;
  capitalEnabled: boolean;
  internetEnabled: boolean;
  supportRate: number | null;
  waterTariff: CurrentWaterTariffView | null;
  electricityTariff: CurrentElectricityTariffView | null;
  capitalTariff: CapitalTariffView;
  internetTariff: InternetTariffView;
}) {
  const { t, dateLocale } = useI18n();

  function periodLabel(validFrom: string | null | undefined) {
    if (!validFrom) return t('account.tariffActive');
    return `${t('account.tariffFrom')} ${formatOwnerDate(validFrom, dateLocale)}`;
  }

  const rows: Row[] = [];

  if (supportFeeEnabled && supportRate != null && supportRate > 0) {
    rows.push({
      key: 'support',
      title: t('account.financeTabSupport'),
      rate: String(supportRate),
      unit: t('account.perSqmYear'),
      period: t('account.tariffActive'),
    });
  }

  if (waterEnabled && waterTariff && Number(waterTariff.price_eur_per_m3) > 0) {
    rows.push({
      key: 'water',
      title: t('account.financeTabWater'),
      rate: Number(waterTariff.price_eur_per_m3).toFixed(2),
      unit: t('account.perM3'),
      period: periodLabel(waterTariff.valid_from),
    });
  }

  if (electricityEnabled && electricityTariff) {
    const day = Number(electricityTariff.day_price_eur_per_kwh);
    const night = Number(electricityTariff.night_price_eur_per_kwh);
    if (Number.isFinite(day) && day > 0) {
      rows.push({
        key: 'el-day',
        title: t('account.elDay'),
        rate: formatElectricityTariff(day),
        unit: t('account.perKwh'),
        period: periodLabel(electricityTariff.valid_from),
      });
    }
    if (Number.isFinite(night) && night > 0) {
      rows.push({
        key: 'el-night',
        title: t('account.elNight'),
        rate: formatElectricityTariff(night),
        unit: t('account.perKwh'),
        period: periodLabel(electricityTariff.valid_from),
      });
    }
  }

  if (capitalEnabled && capitalTariff) {
    const natural = Number(capitalTariff.rate_natural_eur);
    const legal = Number(capitalTariff.rate_legal_eur);
    if (Number.isFinite(natural) && natural > 0) {
      rows.push({
        key: 'capital-natural',
        title: `${t('account.financeTabCapital')} · ${t('admin.capitalTariffNatural')}`,
        rate: natural.toFixed(2),
        unit: t('admin.capitalTariffUnit'),
        period: periodLabel(capitalTariff.valid_from),
      });
    }
    if (Number.isFinite(legal) && legal > 0 && legal !== natural) {
      rows.push({
        key: 'capital-legal',
        title: `${t('account.financeTabCapital')} · ${t('admin.capitalTariffLegal')}`,
        rate: legal.toFixed(2),
        unit: t('admin.capitalTariffUnit'),
        period: periodLabel(capitalTariff.valid_from),
      });
    }
  }

  if (internetEnabled && internetTariff) {
    const month = Number(internetTariff.month_rate_eur);
    const day = Number(internetTariff.day_rate_eur);
    if (Number.isFinite(month) && month > 0) {
      rows.push({
        key: 'net-month',
        title: `${t('account.financeTabInternet')} · ${t('admin.internetTariffPerMonth')}`,
        rate: month.toFixed(2),
        unit: '€',
        period: periodLabel(internetTariff.valid_from),
      });
    }
    if (Number.isFinite(day) && day > 0) {
      rows.push({
        key: 'net-day',
        title: `${t('account.financeTabInternet')} · ${t('admin.internetTariffDay24')}`,
        rate: day.toFixed(2),
        unit: '€',
        period: periodLabel(internetTariff.valid_from),
      });
    }
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-background px-4 py-5">
        <p className="text-sm text-secondary">{t('account.tariffsEmpty')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-secondary">{t('account.tariffsLead')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => (
          <article
            key={row.key}
            className="rounded-xl border border-border bg-background px-4 py-3"
          >
            <p className="text-sm font-medium text-foreground">{row.title}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground">{row.rate}</p>
            <p className="mt-0.5 text-xs text-muted">{row.unit}</p>
            <p className="mt-2 text-[11px] text-secondary">{row.period}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

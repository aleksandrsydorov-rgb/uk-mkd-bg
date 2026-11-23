'use client';

import { useI18n } from '@/i18n/I18nProvider';
import {
  comparePropertyIdentityOrder,
  formatPropertyIdentity,
} from '@/lib/propertyIdentity';

export type Apt = {
  id: number;
  apartment_number: string | number;
  area_sqm: number | null;
  section_code?: string | null;
  block_code?: string | null;
  floor?: number | null;
};

export function ApartmentPicker({
  properties,
  selectedId,
  onSelect,
}: {
  properties: Apt[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  const { t } = useI18n();
  if (properties.length <= 1) return null;

  const sorted = [...properties].sort(comparePropertyIdentityOrder);
  const selected = sorted.find((p) => p.id === selectedId) ?? null;
  const selectedLabel = selected ? formatPropertyIdentity(selected, t) : null;

  // Compact sticky-header control: native select (scales for many apts).
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <div className="flex min-w-0 items-center gap-2">
        <select
          aria-label={t('account.switchApartment')}
          className="min-h-9 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          value={selectedId ?? ''}
          onChange={(e) => {
            const id = Number(e.target.value);
            if (Number.isFinite(id)) onSelect(id);
          }}
        >
          {sorted.map((p) => (
            <option key={p.id} value={p.id}>
              {formatPropertyIdentity(p, t)}
            </option>
          ))}
        </select>
      </div>
      {selectedLabel ? (
        <p className="whitespace-normal break-words text-[11px] text-muted">{selectedLabel}</p>
      ) : selected?.area_sqm != null ? (
        <p className="truncate text-[11px] text-muted">
          {Number(selected.area_sqm).toFixed(1)} {t('common.sqm')}
        </p>
      ) : null}
    </div>
  );
}

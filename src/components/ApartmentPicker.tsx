'use client';

import { useI18n } from '@/i18n/I18nProvider';

export type Apt = {
  id: number;
  apartment_number: string | number;
  area_sqm: number | null;
  section_code?: string | null;
  block_code?: string | null;
  floor?: number | null;
};

function aptMeta(p: Apt): string | null {
  const parts: string[] = [];
  const section = String(p.section_code ?? '').trim();
  const block = String(p.block_code ?? '').trim();
  if (section) parts.push(section);
  if (block) parts.push(block);
  if (p.floor != null) parts.push(String(p.floor));
  return parts.length > 0 ? parts.join(' · ') : null;
}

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

  const selected = properties.find((p) => p.id === selectedId) ?? null;
  const selectedMeta = selected ? aptMeta(selected) : null;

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
          {properties.map((p) => {
            const meta = aptMeta(p);
            const label = meta
              ? `${t('picker.apt', { n: String(p.apartment_number) })} · ${meta}`
              : t('picker.apt', { n: String(p.apartment_number) });
            return (
              <option key={p.id} value={p.id}>
                {label}
              </option>
            );
          })}
        </select>
      </div>
      {selectedMeta ? (
        <p className="truncate text-[11px] text-muted">{selectedMeta}</p>
      ) : selected?.area_sqm != null ? (
        <p className="truncate text-[11px] text-muted">
          {Number(selected.area_sqm).toFixed(1)} {t('common.sqm')}
        </p>
      ) : null}
    </div>
  );
}

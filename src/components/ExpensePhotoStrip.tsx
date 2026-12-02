'use client';

import { useI18n } from '@/i18n/I18nProvider';
import { SignedStorageImage, SignedStorageLink, useSignedStorageUrl } from '@/components/SignedStorageMedia';
import { isExpenseReceiptPdfPath } from '@/lib/expenses';

function receiptFileLabel(path: string): string {
  const clean = String(path ?? '').split('?')[0]?.trim() ?? '';
  const base = clean.split('/').pop() || clean;
  if (base.length <= 18) return base;
  const dot = base.lastIndexOf('.');
  if (dot > 0 && base.length - dot <= 5) {
    const ext = base.slice(dot);
    return `${base.slice(0, 10)}…${ext}`;
  }
  return `${base.slice(0, 14)}…`;
}

function ExpensePhotoThumb({
  url,
  size,
  onRemove,
}: {
  url: string;
  size: 'sm' | 'md';
  onRemove?: () => void;
}) {
  const { t } = useI18n();
  const box = size === 'sm' ? 'h-12 w-12' : 'h-16 w-16';
  const pdf = isExpenseReceiptPdfPath(url);
  const label = receiptFileLabel(url);
  const { href } = useSignedStorageUrl(url);

  return (
    <div className="relative flex w-16 flex-col items-center gap-1 sm:w-[4.5rem]">
      {pdf ? (
        <SignedStorageLink
          stored={url}
          className={`${box} inline-flex items-center justify-center rounded-lg border border-border bg-hover px-1 text-center text-[10px] font-semibold leading-tight text-accent`}
        >
          PDF
        </SignedStorageLink>
      ) : (
        <SignedStorageImage
          stored={url}
          alt={t('photo.receipt')}
          className={`${box} rounded-lg border border-border object-cover`}
        />
      )}
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="max-w-full truncate text-center text-[10px] leading-tight text-accent hover:underline"
          title={label}
        >
          {label}
        </a>
      ) : (
        <span className="max-w-full truncate text-center text-[10px] leading-tight text-muted" title={label}>
          {label}
        </span>
      )}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          className="absolute -right-1 -top-1 rounded-full bg-black/70 px-1.5 text-xs text-foreground"
          aria-label={t('common.delete')}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

export function ExpensePhotoStrip({
  urls,
  size = 'md',
  onRemoveUrl,
}: {
  urls: string[];
  size?: 'sm' | 'md';
  /** When set, each thumb shows a remove control (edit form). */
  onRemoveUrl?: (url: string) => void;
}) {
  if (urls.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {urls.map((url) => (
        <ExpensePhotoThumb
          key={url}
          url={url}
          size={size}
          onRemove={onRemoveUrl ? () => onRemoveUrl(url) : undefined}
        />
      ))}
    </div>
  );
}

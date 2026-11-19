'use client';

import type { ButtonHTMLAttributes, MouseEvent } from 'react';
import { ClipboardPen } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { IconButton } from '@/components/ui/IconButton';

type Props = {
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  /** `accent` — toolbar primary; `quiet` — table/mobile row (default, matches payment icon). */
  tone?: 'accent' | 'quiet';
  disabled?: boolean;
  busy?: boolean;
  className?: string;
} & Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'aria-label' | 'title' | 'onClick' | 'type'
>;

const accentClass =
  'bg-accent text-white hover:bg-accent-hover hover:text-white focus-visible:ring-accent/60';

/**
 * Shared «Submit readings» control — ClipboardPen, localized tooltip/aria, ≥44×44 hit area.
 * Opens the existing submit form; does not post readings itself.
 */
export function SubmitReadingIconButton({
  onClick,
  tone = 'quiet',
  disabled = false,
  busy = false,
  className = '',
  ...rest
}: Props) {
  const { t } = useI18n();
  const label = t('admin.waterReadingsSubmit');

  return (
    <IconButton
      icon={ClipboardPen}
      label={label}
      disabled={disabled}
      busy={busy}
      className={[tone === 'accent' ? accentClass : '', className].filter(Boolean).join(' ')}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      onKeyDown={(e) => e.stopPropagation()}
      {...rest}
    />
  );
}

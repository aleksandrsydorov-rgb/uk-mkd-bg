'use client';

import type { ButtonHTMLAttributes, MouseEvent } from 'react';
import { ClipboardPen } from 'lucide-react';
import { useI18n } from '@/i18n/I18nProvider';
import { IconButton } from '@/components/ui/IconButton';

type Props = {
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  busy?: boolean;
  className?: string;
} & Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children' | 'aria-label' | 'title' | 'onClick' | 'type'
>;

/**
 * Shared «Submit reading» control — ClipboardPen icon, localized tooltip/aria, ≥44×44 hit area.
 * Opens the existing submit form; does not post readings itself.
 */
export function SubmitReadingIconButton({
  onClick,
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
      className={className}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      onKeyDown={(e) => e.stopPropagation()}
      {...rest}
    />
  );
}

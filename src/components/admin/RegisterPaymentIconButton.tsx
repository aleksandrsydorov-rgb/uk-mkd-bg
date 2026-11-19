'use client';

import type { ButtonHTMLAttributes, MouseEvent, ThHTMLAttributes } from 'react';
import { Banknote } from 'lucide-react';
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
 * Shared «Register payment» control — Banknote icon, localized tooltip/aria, ≥44×44 hit area.
 * Opens the existing payment form; does not submit payments itself.
 * Lucide has no BanknotePlus in this version; Banknote is the platform standard for this action.
 */
export function RegisterPaymentIconButton({
  onClick,
  disabled = false,
  busy = false,
  className = '',
  ...rest
}: Props) {
  const { t } = useI18n();
  const label = t('admin.recordPayment');

  return (
    <IconButton
      icon={Banknote}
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

type HeaderProps = {
  className?: string;
} & Omit<ThHTMLAttributes<HTMLTableCellElement>, 'children'>;

/**
 * Visible column title for payment-only action columns (RU «Оплата» / EN «Payment» / BG «Плащане»).
 * Icon tooltip/aria stay on RegisterPaymentIconButton via admin.recordPayment.
 */
export function RegisterPaymentColumnHeader({ className = '', ...rest }: HeaderProps) {
  const { t } = useI18n();
  return (
    <th className={`text-center whitespace-nowrap ${className}`.trim()} {...rest}>
      {t('admin.utilRegColPayment')}
    </th>
  );
}

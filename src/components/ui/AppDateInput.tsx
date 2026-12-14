'use client';

import type { InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  /** ISO date `YYYY-MM-DD` or empty. */
  value: string;
  onChange: (iso: string) => void;
};

/**
 * Native date picker. Value / onChange stay ISO (`YYYY-MM-DD`) for storage and APIs.
 * Browser shows a calendar UI (locale-dependent display) instead of free-text typing.
 */
export function AppDateInput({ value, onChange, className, disabled, onBlur, ...rest }: Props) {
  return (
    <input
      {...rest}
      type="date"
      autoComplete="off"
      disabled={disabled}
      className={className}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
    />
  );
}

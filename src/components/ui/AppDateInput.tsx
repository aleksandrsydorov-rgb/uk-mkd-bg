'use client';

import type { InputHTMLAttributes, MouseEvent } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  /** ISO date `YYYY-MM-DD` or empty. */
  value: string;
  onChange: (iso: string) => void;
};

/**
 * Native date picker. Value / onChange stay ISO (`YYYY-MM-DD`) for storage and APIs.
 * Browser shows a calendar UI (locale-dependent display) instead of free-text typing.
 * Click opens the native picker when the platform supports `showPicker()`.
 */
export function AppDateInput({ value, onChange, className, disabled, onBlur, onClick, ...rest }: Props) {
  function openPicker(event: MouseEvent<HTMLInputElement>) {
    onClick?.(event);
    if (event.defaultPrevented || disabled) return;
    const el = event.currentTarget;
    const showPicker = (el as HTMLInputElement & { showPicker?: () => void }).showPicker;
    if (typeof showPicker === 'function') {
      try {
        showPicker.call(el);
      } catch {
        /* Some browsers only allow showPicker from a direct user gesture / secure context. */
      }
    }
  }

  return (
    <input
      {...rest}
      type="date"
      autoComplete="off"
      disabled={disabled}
      className={[
        className,
        // Keep the calendar affordance visible; empty RU Chrome shows «дд.мм.гггг».
        '[&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-100',
      ]
        .filter(Boolean)
        .join(' ')}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
      onClick={openPicker}
      onBlur={onBlur}
    />
  );
}

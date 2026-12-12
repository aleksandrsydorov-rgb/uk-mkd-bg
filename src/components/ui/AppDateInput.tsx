'use client';

import { useState, type InputHTMLAttributes } from 'react';
import { formatOwnerDateOrEmpty, parseOwnerDateToIso } from '@/lib/ownerFormat';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  /** ISO date `YYYY-MM-DD` or empty. */
  value: string;
  onChange: (iso: string) => void;
};

/**
 * Date field with platform display format DD.MM.YYYY.
 * Value / onChange stay ISO (`YYYY-MM-DD`) for storage and APIs.
 */
export function AppDateInput({ value, onChange, className, disabled, onBlur, ...rest }: Props) {
  const [text, setText] = useState(() => formatOwnerDateOrEmpty(value));
  const [valueSeen, setValueSeen] = useState(value);
  // Sync display text when the ISO value changes from outside (React render-time adjust).
  if (value !== valueSeen) {
    setValueSeen(value);
    setText(formatOwnerDateOrEmpty(value));
  }

  function commit(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed) {
      onChange('');
      setText('');
      return;
    }
    const iso = parseOwnerDateToIso(trimmed);
    if (!iso) {
      setText(formatOwnerDateOrEmpty(value));
      return;
    }
    onChange(iso);
    setText(formatOwnerDateOrEmpty(iso));
  }

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      placeholder="ДД.ММ.ГГГГ"
      autoComplete="off"
      disabled={disabled}
      className={className}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={(event) => {
        commit(event.target.value);
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit((event.target as HTMLInputElement).value);
        }
      }}
    />
  );
}

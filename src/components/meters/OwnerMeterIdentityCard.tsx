'use client';

import type { ReactNode } from 'react';

/**
 * Identity strip for the owner meters screen: title «Счётчик» + large number,
 * or an unassigned message. When `onSelect` is set the card is a toggle button
 * (multi-water picker).
 */
export function OwnerMeterIdentityCard({
  title,
  meterNumber,
  emptyMessage,
  selected = false,
  onSelect,
  footnote,
}: {
  title: string;
  /** Real meter serial — never a mock. Empty → show emptyMessage. */
  meterNumber?: string | null;
  emptyMessage: string;
  selected?: boolean;
  onSelect?: () => void;
  footnote?: ReactNode;
}) {
  const number = String(meterNumber ?? '').trim();
  const hasNumber = number.length > 0;
  const body = (
    <>
      <p className="text-xs font-medium uppercase tracking-[0.04em] text-muted">{title}</p>
      {hasNumber ? (
        <p className="mt-2 text-2xl font-semibold tabular-nums tracking-wide text-foreground md:text-[1.75rem]">
          {number}
        </p>
      ) : (
        <p className="mt-2 text-sm leading-relaxed text-secondary">{emptyMessage}</p>
      )}
      {footnote ? <div className="mt-2 text-sm text-secondary">{footnote}</div> : null}
    </>
  );

  const base =
    'w-full rounded-xl border bg-surface p-5 text-left md:p-6 transition-colors';
  const selectedCls = selected
    ? 'border-accent/45 bg-accent-bg/40 shadow-[inset_3px_0_0_0_var(--accent)]'
    : 'border-border';

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={`${base} ${selectedCls} hover:border-accent/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`}
      >
        {body}
      </button>
    );
  }

  return <div className={`${base} border-border`}>{body}</div>;
}

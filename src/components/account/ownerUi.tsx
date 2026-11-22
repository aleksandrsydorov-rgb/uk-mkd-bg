'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';

export function SectionHeader({
  title,
  secondary,
  action,
}: {
  title: string;
  secondary?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
        {secondary ? <p className="mt-1 max-w-xl text-sm text-secondary">{secondary}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function StatusBadge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
}) {
  const cls =
    tone === 'success'
      ? 'border-success/25 bg-success-bg text-success'
      : tone === 'danger'
        ? 'border-danger/25 bg-danger-bg text-danger'
        : tone === 'warning'
          ? 'border-warning/25 bg-warning-bg text-warning'
          : tone === 'info'
            ? 'border-accent/25 bg-accent-bg text-accent'
            : 'border-border bg-surface-secondary text-secondary';
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${cls}`}>{label}</span>
  );
}

export function EmptyState({
  title,
  text,
  action,
}: {
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface-secondary/40 px-4 py-6 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      {text ? <p className="mx-auto mt-1 max-w-sm text-sm text-secondary">{text}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

export function CompactCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-border bg-surface px-4 py-3 ${className}`}>{children}</div>
  );
}

/** White work panel — matches admin right-side panel: flat border, optional top tabs. */
export function OwnerWorkPanel({
  tabs,
  children,
  className = '',
  footer,
}: {
  tabs?: ReactNode;
  children: ReactNode;
  className?: string;
  footer?: ReactNode;
}) {
  return (
    <div
      className={`overflow-hidden rounded-2xl border border-border bg-surface ${className}`}
    >
      {tabs ? (
        <div className="border-b border-border px-3 pt-2 sm:px-4">{tabs}</div>
      ) : null}
      <div className="px-3 py-4 sm:px-5 sm:py-5">{children}</div>
      {footer ? (
        <div className="border-t border-border px-3 py-3 sm:px-5">{footer}</div>
      ) : null}
    </div>
  );
}

export function OwnerPanelSection({
  title,
  secondary,
  action,
  children,
  className = '',
  bordered = true,
}: {
  title: string;
  secondary?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Draw a top border between stacked sections (default true). */
  bordered?: boolean;
}) {
  return (
    <section className={`${bordered ? 'border-t border-border pt-4' : ''} ${className}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {secondary ? <p className="mt-0.5 text-xs text-secondary">{secondary}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function OwnerField({
  label,
  children,
  error,
  htmlFor,
}: {
  label: string;
  children: ReactNode;
  error?: string;
  htmlFor?: string;
}) {
  return (
    <div className="grid gap-1">
      <label htmlFor={htmlFor} className="text-sm text-secondary">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </div>
  );
}

export function PillTabs<T extends string>({
  items,
  value,
  onChange,
  'aria-label': ariaLabel,
}: {
  items: Array<{
    id: T;
    label: string;
    icon?: LucideIcon;
    count?: number;
    disabled?: boolean;
    href?: string;
  }>;
  value: T;
  onChange: (id: T) => void;
  'aria-label'?: string;
}) {
  return (
    <SectionPanelTabs
      aria-label={ariaLabel}
      value={value}
      onChange={(id) => onChange(id as T)}
      items={items.map((item) => ({
        id: item.id,
        label: item.label,
        icon: item.icon,
        count: item.count,
        disabled: item.disabled,
        href: item.href,
      }))}
    />
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function TextLinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="text-sm text-accent hover:underline">
      {children}
    </button>
  );
}

/** Apt context line for sticky header / overview identity. */
export function formatOwnerApartmentContext(
  property: {
    apartment_number?: string | number | null;
    section_code?: string | null;
    block_code?: string | null;
  },
  t: (key: string, vars?: Record<string, string | number>) => string,
): string {
  const apt = String(property.apartment_number ?? '—');
  const section = String(property.section_code ?? '').trim();
  const block = String(property.block_code ?? '').trim();
  if (section && block) {
    return `${t('onboarding.aptWithSection', { apt, section })} · ${block}`;
  }
  if (section) return t('onboarding.aptWithSection', { apt, section });
  if (block) return `${t('onboarding.aptOnly', { apt })} · ${block}`;
  return t('onboarding.aptOnly', { apt });
}

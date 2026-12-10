'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2, type LucideIcon } from 'lucide-react';
import { EmptyState, SectionHeader, StatusBadge } from '@/components/account/ownerUi';
import { SectionPanelTabs } from '@/components/ui/SectionPanelTabs';

export { EmptyState as AdminEmptyState, StatusBadge };

/** Shared admin surface tokens (operational density). */
export const adminCardClass = 'rounded-[14px] border border-border bg-surface shadow-card';
export const adminCardPad = 'p-4 md:p-5';
export const adminFormPanelClass = `${adminCardClass} border-accent/20 p-4 space-y-3`;

export const adminFieldClass =
  'w-full min-h-10 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-accent/30 disabled:opacity-50';

export const adminTableHeadRowClass =
  'text-left text-xs font-medium uppercase tracking-wide text-muted border-b border-border bg-surface-secondary/70';
export const adminTableRowClass = 'border-b border-border hover:bg-hover/40';
export const adminTableCellClass = 'py-2 px-3 align-middle';

export const adminBtnPrimaryClass =
  'inline-flex items-center justify-center rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed';
export const adminBtnSecondaryClass =
  'inline-flex items-center justify-center rounded-lg border border-border bg-surface px-3 py-2 text-sm text-secondary hover:bg-hover disabled:opacity-50 disabled:cursor-not-allowed';
export const adminBtnDangerClass =
  'inline-flex items-center justify-center rounded-lg border border-danger/25 bg-danger-bg px-3 py-2 text-sm text-danger hover:bg-danger-bg/80 disabled:opacity-50';
export const adminBtnTertiaryClass =
  'inline-flex items-center justify-center text-sm text-accent hover:underline disabled:opacity-50';

/** z-index comes from overlayLayers via inline style on AdminModal / WorkplaceCardShell. */
export const adminModalOverlayClass =
  'fixed inset-0 flex items-center justify-center bg-[rgba(20,25,30,0.25)] p-4';
export const adminModalPanelClass =
  'w-full max-h-[90vh] flex flex-col rounded-2xl border border-border bg-surface shadow-[0_4px_16px_rgba(0,0,0,0.06)]';
export const adminModalHeaderClass = 'flex shrink-0 items-start justify-between gap-3 border-b border-border px-5 py-4';

/** Full-viewport admin boot/load: light dim + spinner (no blank text-only flash). */
export function AdminLoadingScreen({ label }: { label: string }) {
  return (
    <div className="relative min-h-screen bg-background text-foreground" role="status" aria-live="polite">
      <div className="absolute inset-0 bg-[rgba(20,25,30,0.22)]" aria-hidden />
      <div className="relative flex min-h-screen flex-col items-center justify-center gap-3 px-4">
        <Loader2 className="h-8 w-8 animate-spin text-accent" strokeWidth={1.75} aria-hidden />
        <p className="text-sm font-medium text-foreground">{label}</p>
      </div>
    </div>
  );
}

export function AdminPageHeader({
  title,
  secondary,
  action,
}: {
  /** Omit when the workplace sticky header already shows the section name. */
  title?: string;
  secondary?: string;
  action?: ReactNode;
}) {
  return <SectionHeader title={title} secondary={secondary} action={action} />;
}

export function AdminMetricCard({
  label,
  value,
  secondary,
  onClick,
  alert = false,
  align = 'left',
  icon: Icon,
  showChevron = false,
  'aria-label': ariaLabel,
}: {
  label: string;
  value: string;
  secondary?: string;
  onClick?: () => void;
  alert?: boolean;
  align?: 'left' | 'center';
  icon?: LucideIcon;
  showChevron?: boolean;
  'aria-label'?: string;
}) {
  const centered = align === 'center';
  const interactive = typeof onClick === 'function';
  const className = `${adminCardClass} flex h-full min-h-[5.5rem] w-full px-3 py-2.5 ${
    Icon || showChevron
      ? 'flex-row items-start gap-2 text-left'
      : `flex-col ${centered ? 'items-center justify-center text-center' : 'text-left'}`
  } ${
    interactive
      ? 'cursor-pointer hover:bg-hover/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2'
      : ''
  }`;
  const textBlock = (
    <span className={`min-w-0 ${Icon || showChevron ? 'flex-1' : 'contents'}`}>
      <span className="block text-xs leading-snug text-muted break-words whitespace-normal">{label}</span>
      <span
        className={`mt-1 block whitespace-nowrap text-xl font-semibold tabular-nums leading-none ${alert ? 'text-danger' : 'text-foreground'}`}
      >
        {value}
      </span>
      {secondary ? (
        <span className={`mt-1 block text-xs text-secondary ${centered && !Icon ? 'max-w-full' : ''}`}>
          {secondary}
        </span>
      ) : null}
    </span>
  );
  const body = (
    <>
      {Icon ? (
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-bg text-accent">
          <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        </span>
      ) : null}
      {textBlock}
      {showChevron ? (
        <span className="mt-1 shrink-0 text-accent" aria-hidden>
          →
        </span>
      ) : null}
    </>
  );
  if (interactive) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? `${label}: ${value}`}
        className={className}
      >
        {body}
      </button>
    );
  }
  return <div className={className}>{body}</div>;
}

export function AdminCard({
  children,
  className = '',
  pad = true,
}: {
  children: ReactNode;
  className?: string;
  pad?: boolean;
}) {
  return (
    <div className={`${adminCardClass} ${pad ? adminCardPad : ''} ${className}`.trim()}>{children}</div>
  );
}

/** iOS-style switch — sizes via inline styles so CSS always paints the thumb. */
export function AdminToggle({
  checked,
  onChange,
  disabled = false,
  busy = false,
  /** Keep full opacity when disabled (e.g. mandatory module locked on). */
  locked = false,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  busy?: boolean;
  locked?: boolean;
  label: string;
}) {
  const inactive = disabled || busy;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-busy={busy || undefined}
      aria-label={label}
      disabled={inactive}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (inactive) return;
        onChange(!checked);
      }}
      className={`shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed ${
        inactive && !locked ? 'disabled:opacity-45' : ''
      } ${busy ? 'animate-pulse' : ''}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        width: 52,
        height: 32,
        minWidth: 52,
        minHeight: 32,
        padding: 2,
        borderRadius: 9999,
        border: 'none',
        cursor: inactive ? 'not-allowed' : 'pointer',
        backgroundColor: checked ? '#34C759' : '#E5E5EA',
        boxShadow: checked
          ? 'inset 0 0 0 1px rgba(52,199,89,0.25)'
          : 'inset 0 0 0 1px rgba(0,0,0,0.08)',
        transition: 'background-color 180ms ease',
      }}
    >
      <span
        aria-hidden
        style={{
          display: 'block',
          width: 28,
          height: 28,
          minWidth: 28,
          minHeight: 28,
          borderRadius: 9999,
          backgroundColor: '#FFFFFF',
          transform: checked ? 'translateX(20px)' : 'translateX(0)',
          transition: 'transform 180ms cubic-bezier(0.2, 0.9, 0.3, 1)',
          boxShadow:
            '0 2px 4px rgba(0,0,0,0.18), 0 1px 1px rgba(0,0,0,0.1)',
        }}
      />
    </button>
  );
}

export function AdminFilterBar({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-[14px] border border-border bg-surface px-3 py-3 space-y-3 md:p-4 ${className}`.trim()}>
      {children}
    </div>
  );
}

export function AdminTableShell({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-x-auto rounded-[14px] border border-border bg-surface shadow-card ${className}`.trim()}>
      {children}
    </div>
  );
}

export const AdminPrimaryButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  function AdminPrimaryButton({ children, className = '', type = 'button', ...props }, ref) {
    return (
      <button ref={ref} type={type} className={`${adminBtnPrimaryClass} ${className}`.trim()} {...props}>
        {children}
      </button>
    );
  },
);

export const AdminSecondaryButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement>
>(function AdminSecondaryButton({ children, className = '', type = 'button', ...props }, ref) {
  return (
    <button ref={ref} type={type} className={`${adminBtnSecondaryClass} ${className}`.trim()} {...props}>
      {children}
    </button>
  );
});

export const AdminDangerButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  function AdminDangerButton({ children, className = '', type = 'button', ...props }, ref) {
    return (
      <button ref={ref} type={type} className={`${adminBtnDangerClass} ${className}`.trim()} {...props}>
        {children}
      </button>
    );
  },
);

export function AdminInlineAlert({
  tone,
  children,
  onDismiss,
}: {
  tone: 'danger' | 'warning' | 'success' | 'info';
  children: ReactNode;
  onDismiss?: () => void;
}) {
  const cls =
    tone === 'danger'
      ? 'border-danger/25 bg-danger-bg text-danger'
      : tone === 'warning'
        ? 'border-warning/25 bg-warning-bg text-warning'
        : tone === 'info'
          ? 'border-accent/25 bg-accent-bg text-accent'
          : 'border-success/25 bg-success-bg text-success';
  return (
    <div className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${cls}`}>
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss ? (
        <button type="button" onClick={onDismiss} className="shrink-0 text-xs opacity-80 hover:opacity-100">
          ✕
        </button>
      ) : null}
    </div>
  );
}

/**
 * Field-level validation message. Prefer this over page/background alerts when the
 * invalid value is tied to a specific control (esp. inside modals).
 */
export function AdminFieldError({
  id,
  children,
}: {
  id?: string;
  children: ReactNode;
}) {
  if (children == null || children === false || children === '') return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs text-danger">
      {children}
    </p>
  );
}

/** Border/ring helper when a field has a validation error. */
export function adminFieldInvalidClass(invalid: boolean) {
  return invalid ? 'border-danger/50 focus:ring-danger/30' : '';
}

export function AdminSectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">{children}</p>
  );
}

export const ADMIN_UTILITY_TABS = [
  'overview',
  'meter',
  'readings',
  'payments',
  'history',
  'tariff',
  'finance',
  /** Internet: Подключения (connections register). */
  'connections',
  /** Internet: enable/disable work orders (not the general claim pool). */
  'tasks',
] as const;
export type AdminUtilityTab = (typeof ADMIN_UTILITY_TABS)[number];

export function parseAdminUtilityTab(
  value: string | null | undefined,
  allowed?: readonly AdminUtilityTab[],
): AdminUtilityTab {
  const ok = allowed ?? ADMIN_UTILITY_TABS;
  if (value && (ok as readonly string[]).includes(value)) return value as AdminUtilityTab;
  return 'overview';
}

/**
 * Two-column field grids for Apartments / Property Book view mode.
 * Column gap lives on the container; label↔value gap lives in AdminInfoRow.
 */
export const adminInfoGridClass = 'admin-info-grid';

/** Label left / value right — shared by Apartments and Property Book cards. */
export function AdminInfoRow({
  label,
  value,
  className = '',
  valueClassName = '',
  hint,
}: {
  label: string;
  value: string;
  className?: string;
  /** Extra classes on the value cell (e.g. whitespace-nowrap for unit). */
  valueClassName?: string;
  /** Optional note under the row (e.g. vote-weight warning). */
  hint?: string | null;
}) {
  // Long emails / IDs: no 45% cap — value takes remaining width and wraps cleanly.
  return (
    <div className={`min-w-0 border-b border-border py-3 text-sm last:border-b-0 ${className}`.trim()}>
      <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <span className="shrink-0 text-secondary sm:max-w-[38%] sm:pr-1">{label}</span>
        <span
          className={`min-w-0 break-all font-medium text-foreground sm:flex-1 sm:text-right ${valueClassName}`.trim()}
        >
          {value}
        </span>
      </div>
      {hint ? <p className="mt-1.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function AdminTabBar({
  tabs,
  active,
  onChange,
  'aria-label': ariaLabel,
  className = '',
}: {
  tabs: {
    id: string;
    label: ReactNode;
    icon?: LucideIcon;
    badge?: boolean;
    badgeLabel?: string;
    count?: number;
    disabled?: boolean;
    href?: string;
  }[];
  active: string;
  onChange: (id: string) => void;
  'aria-label'?: string;
  className?: string;
}) {
  return (
    <SectionPanelTabs
      aria-label={ariaLabel}
      value={active}
      onChange={onChange}
      className={className}
      items={tabs.map((tab) => ({
        id: tab.id,
        label: tab.label,
        icon: tab.icon,
        badge: tab.badge,
        badgeLabel: tab.badgeLabel,
        count: tab.count,
        disabled: tab.disabled,
        href: tab.href,
      }))}
    />
  );
}

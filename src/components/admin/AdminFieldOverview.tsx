'use client';

import type { LucideIcon } from 'lucide-react';
import {
  CalendarDays,
  CircleDot,
  ClipboardList,
  Clock,
  Gauge,
  Receipt,
  Wifi,
} from 'lucide-react';
import { adminCardClass } from '@/components/admin/AdminUi';

export type FieldOverviewTask = {
  id: string;
  title: string;
  status: string;
  priority: string;
  scheduled_for: string | null;
};

type DueTone = 'success' | 'warning' | 'info';

type Props = {
  loading: boolean;
  tasks: FieldOverviewTask[];
  inProgressCount: number;
  attentionCount: number;
  claimableCount: number;
  internetOpenCount: number | null;
  showInternet: boolean;
  showReadings: boolean;
  showWater: boolean;
  showElectricity: boolean;
  showMyExpenses: boolean;
  returnedExpenseCount: number;
  ownExpenseCount: number;
  formatDue: (iso: string | null) => { label: string; tone: DueTone };
  statusInProgressLabel: string;
  statusOpenLabel: string;
  labels: {
    lead: string;
    myTasks: string;
    available: string;
    internet: string;
    readings: string;
    expenses: string;
    inProgress: string;
    needAttention: string;
    noClaimable: string;
    claimableHint: string;
    internetOpen: string;
    internetClear: string;
    readingsWater: string;
    readingsElectricity: string;
    readingsBoth: string;
    readingsOpen: string;
    expensesReturned: string;
    expensesClear: string;
    expensesTotal: string;
    openSection: string;
    loading: string;
    tasksEmpty: string;
  };
  onOpenMyTasks: (filter?: string) => void;
  onOpenAvailable: () => void;
  onOpenInternet: () => void;
  onOpenReadings: () => void;
  onOpenExpenses: () => void;
  onOpenTask: (id: string) => void;
};

function SectionCard({
  icon: Icon,
  title,
  alert = false,
  onOpen,
  openLabel,
  children,
}: {
  icon: LucideIcon;
  title: string;
  alert?: boolean;
  onOpen: () => void;
  openLabel: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`${adminCardClass} flex h-full min-h-[9.5rem] flex-col p-3 md:p-4`}>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-start gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 rounded-lg"
        aria-label={`${openLabel}: ${title}`}
      >
        <span
          className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            alert ? 'bg-danger-bg text-danger' : 'bg-accent-bg text-accent'
          }`}
        >
          <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground">{title}</span>
        </span>
        <span className="mt-1 shrink-0 text-accent" aria-hidden>
          →
        </span>
      </button>
      <div className="mt-3 flex min-h-0 flex-1 flex-col gap-2">{children}</div>
    </div>
  );
}

function StatLine({
  label,
  value,
  alert = false,
  onClick,
}: {
  label: string;
  value: string;
  alert?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="text-xs text-muted">{label}</span>
      <span
        className={`text-sm font-semibold tabular-nums ${alert ? 'text-danger' : 'text-foreground'}`}
      >
        {value}
      </span>
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center justify-between gap-2 rounded-md px-0.5 py-0.5 text-left hover:bg-hover/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {body}
      </button>
    );
  }
  return <div className="flex items-center justify-between gap-2 px-0.5">{body}</div>;
}

export function AdminFieldOverview({
  loading,
  tasks,
  inProgressCount,
  attentionCount,
  claimableCount,
  internetOpenCount,
  showInternet,
  showReadings,
  showWater,
  showElectricity,
  showMyExpenses,
  returnedExpenseCount,
  ownExpenseCount,
  formatDue,
  statusInProgressLabel,
  statusOpenLabel,
  labels,
  onOpenMyTasks,
  onOpenAvailable,
  onOpenInternet,
  onOpenReadings,
  onOpenExpenses,
  onOpenTask,
}: Props) {
  const preview = tasks.slice(0, 3);
  const internetValue =
    internetOpenCount == null ? '…' : String(internetOpenCount);
  const internetAlert = (internetOpenCount ?? 0) > 0;

  let readingsHint = labels.readingsOpen;
  if (showWater && showElectricity) readingsHint = labels.readingsBoth;
  else if (showWater) readingsHint = labels.readingsWater;
  else if (showElectricity) readingsHint = labels.readingsElectricity;

  return (
    <div className="space-y-3">
      <p className="text-sm text-secondary">{labels.lead}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SectionCard
          icon={Clock}
          title={labels.myTasks}
          alert={attentionCount > 0}
          onOpen={() => onOpenMyTasks()}
          openLabel={labels.openSection}
        >
          {loading ? (
            <p className="text-sm text-secondary">{labels.loading}</p>
          ) : (
            <>
              <StatLine
                label={labels.inProgress}
                value={String(inProgressCount)}
                onClick={() => onOpenMyTasks('in_progress')}
              />
              <StatLine
                label={labels.needAttention}
                value={String(attentionCount)}
                alert={attentionCount > 0}
                onClick={() => onOpenMyTasks('attention')}
              />
              {preview.length === 0 ? (
                <p className="mt-1 text-xs text-secondary">{labels.tasksEmpty}</p>
              ) : (
                <ul className="mt-1 divide-y divide-border border-t border-border">
                  {preview.map((task) => {
                    const due = formatDue(task.scheduled_for);
                    const statusLabel =
                      task.status === 'in_progress'
                        ? statusInProgressLabel
                        : statusOpenLabel;
                    return (
                      <li key={task.id}>
                        <button
                          type="button"
                          onClick={() => onOpenTask(task.id)}
                          className="flex w-full items-center gap-2 py-2 text-left hover:bg-hover/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                          aria-label={`${task.title}. ${statusLabel}. ${due.label}`}
                        >
                          <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                            {task.title}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                              due.tone === 'success'
                                ? 'bg-success-bg text-success'
                                : due.tone === 'warning'
                                  ? 'bg-warning-bg text-warning'
                                  : 'bg-accent-bg text-accent'
                            }`}
                          >
                            <CalendarDays className="h-2.5 w-2.5" aria-hidden strokeWidth={1.75} />
                            {due.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </SectionCard>

        <SectionCard
          icon={ClipboardList}
          title={labels.available}
          alert={claimableCount > 0}
          onOpen={onOpenAvailable}
          openLabel={labels.openSection}
        >
          {loading ? (
            <p className="text-sm text-secondary">{labels.loading}</p>
          ) : (
            <>
              <p
                className={`text-3xl font-semibold tabular-nums leading-none ${
                  claimableCount > 0 ? 'text-danger' : 'text-foreground'
                }`}
              >
                {String(claimableCount)}
              </p>
              <p className="text-xs text-secondary">
                {claimableCount === 0 ? labels.noClaimable : labels.claimableHint}
              </p>
            </>
          )}
        </SectionCard>

        {showInternet ? (
          <SectionCard
            icon={Wifi}
            title={labels.internet}
            alert={internetAlert}
            onOpen={onOpenInternet}
            openLabel={labels.openSection}
          >
            <StatLine
              label={labels.internetOpen}
              value={internetValue}
              alert={internetAlert}
            />
            {!internetAlert && internetOpenCount != null ? (
              <p className="text-xs text-secondary">{labels.internetClear}</p>
            ) : null}
          </SectionCard>
        ) : null}

        {showReadings ? (
          <SectionCard
            icon={Gauge}
            title={labels.readings}
            onOpen={onOpenReadings}
            openLabel={labels.openSection}
          >
            <p className="text-sm text-foreground">{readingsHint}</p>
            <p className="text-xs text-secondary">{labels.readingsOpen}</p>
          </SectionCard>
        ) : null}

        {showMyExpenses ? (
          <SectionCard
            icon={Receipt}
            title={labels.expenses}
            alert={returnedExpenseCount > 0}
            onOpen={onOpenExpenses}
            openLabel={labels.openSection}
          >
            <StatLine
              label={labels.expensesReturned}
              value={String(returnedExpenseCount)}
              alert={returnedExpenseCount > 0}
            />
            <StatLine label={labels.expensesTotal} value={String(ownExpenseCount)} />
            {returnedExpenseCount === 0 ? (
              <p className="text-xs text-secondary">{labels.expensesClear}</p>
            ) : null}
          </SectionCard>
        ) : null}

        {/* Keep grid balance when internet/readings hidden: attention strip already covered above. */}
        {!showInternet && !showReadings ? (
          <SectionCard
            icon={CircleDot}
            title={labels.needAttention}
            alert={attentionCount > 0}
            onOpen={() => onOpenMyTasks('attention')}
            openLabel={labels.openSection}
          >
            <p
              className={`text-3xl font-semibold tabular-nums leading-none ${
                attentionCount > 0 ? 'text-danger' : 'text-foreground'
              }`}
            >
              {loading ? '…' : String(attentionCount)}
            </p>
          </SectionCard>
        ) : null}
      </div>
    </div>
  );
}

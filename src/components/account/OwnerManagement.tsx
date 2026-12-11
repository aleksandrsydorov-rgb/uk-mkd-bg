'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { useI18n } from '@/i18n/I18nProvider';
import { labelCategory, labelPriority } from '@/i18n/labels';
import { ExpensePhotoStrip } from '@/components/ExpensePhotoStrip';
import { SignedStorageImage, SignedStorageLink } from '@/components/SignedStorageMedia';
import { ChatMedia } from '@/components/ChatMedia';
import { expensePhotoUrls } from '@/lib/expenses';
import { formatEur } from '@/lib/utilities';
import { announcementGroup, chatDayLabel, formatOwnerDateTime } from '@/lib/ownerFormat';
import {
  CompactCard,
  EmptyState,
  PillTabs,
  PrimaryButton,
  SectionHeader,
  StatusBadge,
  TextLinkButton,
} from '@/components/account/ownerUi';
import { AppFilePicker } from '@/components/ui/AppFilePicker';
import { formatPropertyIdentity } from '@/lib/propertyIdentity';
import { isFinishedRequest } from '@/lib/requests';
import { CHAT_FILE_ACCEPT } from '@/lib/chatMedia';

export type ManagementTab = 'заявки' | 'объявления' | 'расходы' | 'чат' | 'опросы';

type Apt = {
  id: number;
  apartment_number: string | number | null;
  section_code?: string | null;
  block_code?: string | null;
};
type RequestRow = {
  id: number;
  property_id: number | null;
  subject: string | null;
  description: string | null;
  category: string | null;
  priority: string | null;
  status: string | null;
  photo_url: string | null;
  created_at: string;
};

export type RequestWorkExpense = {
  id: number;
  title: string | null;
  amount: number;
  status: string | null;
  receiptAbsent: boolean;
  photoUrls: string[];
};

export type RequestWorkFinance = {
  laborCostEur: number | null;
  expenses: RequestWorkExpense[];
};
type AnnouncementRow = {
  id: number;
  title: string | null;
  body: string | null;
  created_at: string;
  attachment_path?: string | null;
  attachment_name?: string | null;
  attachment_mime?: string | null;
};

type AnnouncementReadMap = ReadonlySet<number>;
type ExpenseRow = {
  id: number;
  title: string | null;
  amount: number;
  expense_date: string;
  photo_urls: string[] | null;
};
type ChatRow = {
  id: number;
  created_at: string;
  sender: 'owner' | 'guest' | 'uk';
  message: string;
  read_by_uk: boolean;
  read_by_owner: boolean;
  photo_url?: string | null;
  file_name?: string | null;
  guest_access_id?: string | null;
  sender_email?: string | null;
};

function requestTone(status: string | null | undefined): 'neutral' | 'info' | 'success' | 'warning' | 'danger' {
  const s = String(status ?? '').trim().toLowerCase();
  if (s === 'выполнена' || s === 'completed') return 'success';
  if (s === 'отклонена' || s === 'rejected' || s === 'cancelled') return 'danger';
  if (s === 'в работе' || s === 'принята' || s === 'in_progress' || s === 'accepted') return 'warning';
  return 'info';
}

function requestHuman(status: string | null | undefined, t: (k: string) => string) {
  const s = String(status ?? '').trim().toLowerCase();
  if (s === 'выполнена' || s === 'completed') return t('account.reqStDone');
  if (s === 'отклонена' || s === 'rejected') return t('account.reqStReject');
  if (s === 'закрыта' || s === 'cancelled') return t('account.reqStClosed');
  if (s === 'в работе' || s === 'in_progress') return t('account.reqStWork');
  if (s === 'принята' || s === 'accepted') return t('account.reqStAccepted');
  return t('account.reqStNew');
}

const EXPENSE_PAGE_SIZE = 20;

export function OwnerManagement({
  tab,
  onTab,
  properties,
  requests,
  requestWorkFinance = null,
  announcements,
  announcementReadIds,
  onMarkAnnouncementRead,
  expenseYears,
  expensesByYear,
  expenseYear,
  onExpenseYear,
  requestForm,
  requestFormOpen,
  onRequestFormOpen,
  unreadChatCount,
  chat,
  requestsEnabled = true,
  announcementsEnabled = true,
  chatEnabled = true,
  expensesEnabled = true,
  expensesOnly = false,
  /** When true, parent owns the tab bar (Связь и новости) — no inner PillTabs/header. */
  embedded = false,
  /** Parent owns the year control (shared across Работа УК tabs). */
  hideYearPicker = false,
  guestContext = false,
  guestRelationLabel = null,
}: {
  tab: ManagementTab;
  onTab: (tab: ManagementTab) => void;
  properties: Apt[];
  requests: RequestRow[];
  /** Labor cost + WO expenses for owner request cards (from owner_list_request_work_finance). */
  requestWorkFinance?: Map<number, RequestWorkFinance> | null;
  announcements: AnnouncementRow[];
  announcementReadIds?: AnnouncementReadMap;
  onMarkAnnouncementRead?: (id: number) => void | Promise<void>;
  expenseYears: number[];
  expensesByYear: Map<number, { items: ExpenseRow[]; total: number }>;
  expenseYear: number;
  onExpenseYear: (year: number) => void;
  requestForm: ReactNode;
  requestFormOpen: boolean;
  onRequestFormOpen: (open: boolean) => void;
  unreadChatCount: number;
  requestsEnabled?: boolean;
  announcementsEnabled?: boolean;
  chatEnabled?: boolean;
  expensesEnabled?: boolean;
  /** Standalone «Работа УК» — only published expenses, no composite tabs. */
  expensesOnly?: boolean;
  embedded?: boolean;
  hideYearPicker?: boolean;
  guestContext?: boolean;
  guestRelationLabel?: string | null;
  chat: {
    messages: ChatRow[];
    input: string;
    setInput: (v: string) => void;
    file: File | null;
    setFile: (f: File | null) => void;
    sending: boolean;
    onSend: (e: FormEvent) => void;
    /** @deprecated unused — attach uses AppFilePicker */
    fileRef?: RefObject<HTMLInputElement | null>;
    scrollRef: RefObject<HTMLDivElement | null>;
    apartmentNumber: string | number | null | undefined;
    sectionCode?: string | null;
    blockCode?: string | null;
    ownerName: string | null | undefined;
  };
}) {
  const { t, dateLocale } = useI18n();
  const [reqFilter, setReqFilter] = useState<'active' | 'done' | 'all'>('active');
  const [openReq, setOpenReq] = useState<number | null>(null);
  const [openAnn, setOpenAnn] = useState<number | null>(null);
  const [openExpenseId, setOpenExpenseId] = useState<number | null>(null);
  const [expenseVisibleCount, setExpenseVisibleCount] = useState(EXPENSE_PAGE_SIZE);
  const [jumpNew, setJumpNew] = useState(false);
  const stickRef = useRef(true);
  const prevChatLen = useRef(chat.messages.length);

  const activeReqs = requests.filter((r) => !isFinishedRequest(r.status));
  const doneReqs = requests.filter((r) => isFinishedRequest(r.status));
  const shownReqs = reqFilter === 'active' ? activeReqs : reqFilter === 'done' ? doneReqs : requests;

  const yearGroup = expensesByYear.get(expenseYear);
  const yearItems = yearGroup?.items ?? [];
  const yearTotal = yearGroup?.total ?? 0;
  const visibleExpenses = yearItems.slice(0, expenseVisibleCount);
  const hasMoreExpenses = yearItems.length > expenseVisibleCount;

  useEffect(() => {
    setExpenseVisibleCount(EXPENSE_PAGE_SIZE);
    setOpenExpenseId(null);
  }, [expenseYear]);

  useEffect(() => {
    if (tab !== 'чат') return;
    stickRef.current = true;
    const el = chat.scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [tab, chat.scrollRef]);

  useEffect(() => {
    if (tab !== 'чат') return;
    const el = chat.scrollRef.current;
    if (!el) return;
    const grew = chat.messages.length > prevChatLen.current;
    prevChatLen.current = chat.messages.length;
    if (stickRef.current) {
      el.scrollTop = el.scrollHeight;
      setJumpNew(false);
    } else if (grew) {
      setJumpNew(true);
    }
  }, [chat.messages, chat.scrollRef, tab]);

  const groupedAnn = useMemo(() => {
    const buckets: Array<{ label: string; items: AnnouncementRow[] }> = [];
    const order = [t('common.today'), t('common.yesterday'), t('account.annEarlier')];
    const map = new Map<string, AnnouncementRow[]>();
    for (const a of announcements) {
      const g = announcementGroup(a.created_at, t('common.today'), t('common.yesterday'), t('account.annEarlier'));
      const list = map.get(g) ?? [];
      list.push(a);
      map.set(g, list);
    }
    for (const label of order) {
      const items = map.get(label);
      if (items?.length) buckets.push({ label, items });
    }
    return buckets;
  }, [announcements, t]);

  const unreadAnnCount = useMemo(() => {
    if (!announcementReadIds) return 0;
    return announcements.reduce((n, a) => (announcementReadIds.has(a.id) ? n : n + 1), 0);
  }, [announcements, announcementReadIds]);

  async function markAnnRead(id: number) {
    if (!onMarkAnnouncementRead) return;
    if (announcementReadIds?.has(id)) return;
    await onMarkAnnouncementRead(id);
  }

  const tabs: Array<{ id: ManagementTab; label: string; count?: number }> = expensesOnly
    ? []
    : [
        ...(requestsEnabled
          ? [{ id: 'заявки' as const, label: t('account.requests'), count: activeReqs.length || undefined }]
          : []),
        ...(announcementsEnabled
          ? [
              {
                id: 'объявления' as const,
                label: t('account.announcements'),
                count: unreadAnnCount || undefined,
              },
            ]
          : []),
        ...(expensesEnabled ? [{ id: 'расходы' as const, label: t('account.mgmtTabExpenses') }] : []),
        ...(chatEnabled
          ? [{ id: 'чат' as const, label: t('account.tabChat'), count: unreadChatCount || undefined }]
          : []),
      ];

  const showExpenses = expensesOnly || tab === 'расходы';

  return (
    <div
      className={
        tab === 'чат' && !expensesOnly
          ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
          : embedded
            ? 'min-h-0 space-y-4'
            : 'space-y-4'
      }
    >
      {!expensesOnly && !embedded ? (
        <div className={tab === 'чат' ? 'shrink-0 space-y-3' : 'space-y-3'}>
          <SectionHeader title={t('account.mgmtTitle')} secondary={t('account.mgmtLead')} />
          {tabs.length > 0 ? <PillTabs items={tabs} value={tab} onChange={onTab} /> : null}
        </div>
      ) : null}

      {!expensesOnly && tab === 'заявки' ? (
        <div className="space-y-3">
          <SectionHeader
            title={t('account.requests')}
            secondary={t('account.reqLead')}
            action={
              <PrimaryButton onClick={() => onRequestFormOpen(!requestFormOpen)}>
                {requestFormOpen ? t('account.hideForm') : t('account.createRequestPlus')}
              </PrimaryButton>
            }
          />
          {requestFormOpen ? requestForm : null}
          {requests.length > 0 ? (
            <PillTabs
              items={[
                { id: 'active', label: t('account.filterActive'), count: activeReqs.length },
                { id: 'done', label: t('account.filterDone'), count: doneReqs.length },
                { id: 'all', label: t('account.filterAll') },
              ]}
              value={reqFilter}
              onChange={setReqFilter}
            />
          ) : null}
          {shownReqs.length === 0 ? (
            <EmptyState
              title={
                requests.length === 0
                  ? t('account.noRequestsYet')
                  : reqFilter === 'active'
                    ? t('account.noActiveReqs')
                    : t('account.noRequestsYet')
              }
            />
          ) : (
            shownReqs.map((r) => {
              const apt = properties.find((p) => p.id === r.property_id);
              const open = openReq === r.id;
              const finance = requestWorkFinance?.get(r.id) ?? null;
              const labor =
                finance?.laborCostEur != null && Number.isFinite(Number(finance.laborCostEur))
                  ? Number(finance.laborCostEur)
                  : null;
              const woExpenses = finance?.expenses ?? [];
              const expenseTotal = woExpenses.reduce((s, e) => s + Number(e.amount || 0), 0);
              const hasFinance = labor != null || woExpenses.length > 0;
              return (
                <CompactCard key={r.id}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{r.subject}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {apt
                          ? formatPropertyIdentity(apt, t)
                          : t('property.identityAptUnknown')}{' '}
                        · {labelCategory(r.category, t)}
                      </p>
                    </div>
                    <StatusBadge label={requestHuman(r.status, t)} tone={requestTone(r.status)} />
                  </div>
                  <p className="mt-2 text-xs text-muted">{formatOwnerDateTime(r.created_at, dateLocale)}</p>
                  <p className="mt-1 text-xs text-secondary">
                    {t('account.priority')}: {labelPriority(r.priority, t)}
                  </p>
                  {hasFinance ? (
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-secondary">
                      {labor != null ? (
                        <span>
                          {t('account.reqLaborCost')}:{' '}
                          <span className="font-semibold tabular-nums text-foreground">
                            {formatEur(labor)}
                          </span>
                        </span>
                      ) : null}
                      {woExpenses.length > 0 ? (
                        <span>
                          {t('account.reqExpenseTotal')}:{' '}
                          <span className="font-semibold tabular-nums text-foreground">
                            {formatEur(expenseTotal)}
                          </span>
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {open ? (
                    <div className="mt-3 space-y-3 border-t border-border pt-3 text-sm text-secondary">
                      <p className="whitespace-pre-wrap">{r.description}</p>
                      {r.photo_url ? (
                        <SignedStorageLink stored={r.photo_url} className="text-accent hover:underline">
                          {t('account.viewPhoto')}
                        </SignedStorageLink>
                      ) : null}
                      {hasFinance ? (
                        <div className="space-y-2 rounded-xl border border-border bg-surface-secondary/40 px-3 py-2.5">
                          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">
                            {t('account.reqWorkFinance')}
                          </p>
                          {labor != null ? (
                            <p className="text-sm text-foreground">
                              {t('account.reqLaborCost')}:{' '}
                              <span className="font-semibold tabular-nums">{formatEur(labor)}</span>
                            </p>
                          ) : null}
                          {woExpenses.length === 0 ? (
                            <p className="text-xs text-muted">{t('account.reqNoExpenses')}</p>
                          ) : (
                            <ul className="space-y-2">
                              {woExpenses.map((ex) => {
                                const photos = expensePhotoUrls({ photo_urls: ex.photoUrls });
                                return (
                                  <li
                                    key={ex.id}
                                    className="rounded-lg border border-border/70 bg-surface px-2.5 py-2"
                                  >
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                      <span className="min-w-0 flex-1 text-sm text-foreground">
                                        {ex.title?.trim() || t('account.reqExpenseItem')}
                                      </span>
                                      <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                                        {formatEur(Number(ex.amount))}
                                      </span>
                                    </div>
                                    {ex.receiptAbsent ? (
                                      <p className="mt-1 text-xs text-muted">
                                        {t('account.reqReceiptAbsent')}
                                      </p>
                                    ) : photos.length > 0 ? (
                                      <div className="mt-2 space-y-1">
                                        <p className="text-xs text-secondary">
                                          {photos.some((u) => /\.pdf($|\?)/i.test(u))
                                            ? t('account.openReceipt')
                                            : t('account.openPhotos')}
                                        </p>
                                        <ExpensePhotoStrip urls={photos} size="sm" />
                                      </div>
                                    ) : null}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="mt-2">
                    <TextLinkButton onClick={() => setOpenReq(open ? null : r.id)}>
                      {open ? t('common.close') : t('account.moreArrow')}
                    </TextLinkButton>
                  </div>
                </CompactCard>
              );
            })
          )}
        </div>
      ) : null}

      {!expensesOnly && tab === 'объявления' ? (
        <div className="space-y-3">
          <SectionHeader title={t('account.announcements')} secondary={t('account.annLead')} />
          {announcements.length === 0 ? (
            <EmptyState title={t('account.noAnnouncements')} text={t('account.annEmptyHint')} />
          ) : (
            groupedAnn.map((group) => (
              <div key={group.label} className="space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted">{group.label}</p>
                {group.items.map((a) => {
                  const open = openAnn === a.id;
                  const body = a.body?.trim() ?? '';
                  const long = body.length > 180;
                  const isRead = announcementReadIds?.has(a.id) ?? false;
                  return (
                    <CompactCard key={a.id}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-medium text-foreground">{a.title}</p>
                        {announcementReadIds ? (
                          <span
                            className={
                              isRead
                                ? 'shrink-0 text-[11px] font-medium text-muted'
                                : 'shrink-0 rounded-md bg-accent-bg px-1.5 py-0.5 text-[11px] font-medium text-accent'
                            }
                          >
                            {isRead ? t('account.annReadDone') : t('account.annUnread')}
                          </span>
                        ) : null}
                      </div>
                      <p className={`mt-1 text-sm text-secondary whitespace-pre-wrap ${open || !long ? '' : 'line-clamp-3'}`}>
                        {body}
                      </p>
                      <p className="mt-2 text-xs text-muted">{formatOwnerDateTime(a.created_at, dateLocale)}</p>
                      {a.attachment_path ? (
                        <OwnerAnnouncementAttachment row={a} t={t} />
                      ) : null}
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        {long ? (
                          <TextLinkButton
                            onClick={() => {
                              const next = open ? null : a.id;
                              setOpenAnn(next);
                              if (next != null) void markAnnRead(a.id);
                            }}
                          >
                            {open ? t('common.close') : t('account.moreArrow')}
                          </TextLinkButton>
                        ) : null}
                        {onMarkAnnouncementRead && !isRead ? (
                          <TextLinkButton onClick={() => void markAnnRead(a.id)}>
                            {t('account.annMarkRead')}
                          </TextLinkButton>
                        ) : null}
                      </div>
                    </CompactCard>
                  );
                })}
              </div>
            ))
          )}
        </div>
      ) : null}

      {showExpenses ? (
        <div className="space-y-3">
          {!hideYearPicker ? (
            <div className="flex flex-wrap justify-end">
              <PillTabs
                aria-label={t('account.budgetYear')}
                items={expenseYears.map((y) => ({ id: String(y), label: String(y) }))}
                value={String(expenseYear)}
                onChange={(id) => onExpenseYear(Number(id))}
              />
            </div>
          ) : null}
          {yearItems.length === 0 ? (
            <EmptyState title={t('account.noExpensesYear', { year: expenseYear })} />
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <ul className="divide-y divide-border">
                {visibleExpenses.map((e) => {
                  const photos = expensePhotoUrls(e);
                  const open = openExpenseId === e.id;
                  const hasDetails = photos.length > 0;
                  const rowClass = 'flex w-full items-baseline gap-3 px-3 py-2.5 text-left';
                  const rowBody = (
                    <>
                      <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                        {e.title?.trim() || '—'}
                      </span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                        {formatEur(Number(e.amount))}
                      </span>
                    </>
                  );
                  return (
                    <li key={e.id}>
                      {hasDetails ? (
                        <button
                          type="button"
                          className={`${rowClass} hover:bg-hover/60`}
                          onClick={() => setOpenExpenseId(open ? null : e.id)}
                          aria-expanded={open}
                        >
                          {rowBody}
                        </button>
                      ) : (
                        <div className={rowClass}>{rowBody}</div>
                      )}
                      {open && hasDetails ? (
                        <div className="space-y-1 border-t border-border/70 bg-surface-secondary/30 px-3 py-2">
                          <p className="text-xs text-secondary">
                            {photos.some((u) => /\.pdf($|\?)/i.test(u))
                              ? t('account.openReceipt')
                              : t('account.openPhotos')}
                          </p>
                          <ExpensePhotoStrip urls={photos} size="sm" />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {hasMoreExpenses ? (
                <div className="border-t border-border px-3 py-2">
                  <TextLinkButton
                    onClick={() => setExpenseVisibleCount((n) => n + EXPENSE_PAGE_SIZE)}
                  >
                    {t('account.expShowMore')}
                  </TextLinkButton>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between gap-3 border-t border-border bg-surface-secondary/50 px-3 py-2.5">
                <span className="text-sm font-semibold text-foreground">
                  {t('account.expTotalForYear', { year: expenseYear })}
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                  {formatEur(yearTotal)}
                </span>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {!expensesOnly && tab === 'чат' ? (
        /* Fill remaining workplace height only — never force min-h from 100dvh (clips composer at 150% scale). */
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-surface">
          <div className="shrink-0 border-b border-border px-3 py-1.5 sm:px-4 sm:py-2.5 max-[640px]:py-1">
            <p className="text-sm font-semibold max-[640px]:text-[13px]">{t('account.tabChat')}</p>
            <p className="truncate text-xs text-muted max-[640px]:hidden sm:block">
              {t('common.uk')} ·{' '}
              {formatPropertyIdentity(
                {
                  apartment_number: chat.apartmentNumber,
                  section_code: chat.sectionCode,
                  block_code: chat.blockCode,
                },
                t,
              )}
              {guestContext
                ? ` · ${t('account.guestChatContext')}${guestRelationLabel ? ` · ${guestRelationLabel}` : ''}`
                : chat.ownerName
                  ? ` · ${chat.ownerName}`
                  : ''}
            </p>
          </div>
          <div
            ref={chat.scrollRef}
            data-owner-pane-scroll="true"
            className="chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3"
            onScroll={(e) => {
              const el = e.currentTarget;
              stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              if (stickRef.current) setJumpNew(false);
            }}
          >
            {chat.messages.length === 0 ? (
              <EmptyState title={t('account.chatEmptyTitle')} text={t('account.chatEmptyHint')} />
            ) : (
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-0">
                {chat.messages.map((m, i) => {
                  const isResident = m.sender === 'owner' || m.sender === 'guest';
                  const isGuestMsg = m.sender === 'guest';
                  const prev = chat.messages[i - 1];
                  const newDay = !prev || prev.created_at.slice(0, 10) !== m.created_at.slice(0, 10);
                  const tight = Boolean(
                    prev &&
                      prev.sender === m.sender &&
                      !newDay &&
                      Math.abs(new Date(m.created_at).getTime() - new Date(prev.created_at).getTime()) < 5 * 60 * 1000,
                  );
                  const dayLabel = newDay
                    ? chatDayLabel(m.created_at, dateLocale, t('common.today'), t('common.yesterday'))
                    : null;
                  const senderLabel =
                    m.sender === 'guest'
                      ? `${t('account.guestChatSender')}${m.sender_email ? ` · ${m.sender_email}` : ''}`
                      : m.sender === 'owner'
                        ? t('account.ownerChatSender')
                        : null;
                  return (
                    <div key={m.id}>
                      {dayLabel ? (
                        <div className="my-2 flex justify-center">
                          <span className="rounded-full bg-hover px-2.5 py-0.5 text-[11px] text-muted">{dayLabel}</span>
                        </div>
                      ) : null}
                      <div className={`flex ${isResident ? 'justify-end' : 'justify-start'} ${tight ? 'mt-0.5' : 'mt-1.5'}`}>
                        <div
                          className={`inline-flex max-w-[85%] flex-col px-3 py-2 text-sm leading-snug md:max-w-[70%] ${
                            isGuestMsg
                              ? 'rounded-2xl rounded-br-md border border-accent/30 bg-accent-bg/70 text-foreground'
                              : isResident
                                ? 'rounded-2xl rounded-br-md bg-accent-bg text-foreground'
                                : 'rounded-2xl rounded-bl-md bg-surface-secondary text-foreground'
                          }`}
                        >
                          {senderLabel && (!tight || prev?.sender !== m.sender) ? (
                            <p className="mb-0.5 text-[10px] font-medium text-secondary">{senderLabel}</p>
                          ) : null}
                          {m.photo_url ? (
                            <div className={m.message.trim() ? 'mb-1.5' : ''}>
                              <ChatMedia url={m.photo_url} fileName={m.file_name} />
                            </div>
                          ) : null}
                          {m.message.trim() ? <div className="whitespace-pre-wrap break-words">{m.message}</div> : null}
                          <div className={`mt-1 flex items-center gap-1 text-[10px] ${isResident ? 'justify-end text-secondary' : 'text-muted'}`}>
                            <span>
                              {new Date(m.created_at).toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            {isResident ? <span className={m.read_by_uk ? 'text-accent' : 'text-muted'}>{m.read_by_uk ? '✓✓' : '✓'}</span> : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          {jumpNew ? (
            <div className="flex justify-center py-1">
              <button
                type="button"
                className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-accent"
                onClick={() => {
                  const el = chat.scrollRef.current;
                  if (el) el.scrollTop = el.scrollHeight;
                  stickRef.current = true;
                  setJumpNew(false);
                }}
              >
                {t('account.chatNewDown')}
              </button>
            </div>
          ) : null}
          <form
            onSubmit={chat.onSend}
            className="shrink-0 border-t border-border bg-surface px-3 py-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:py-2.5"
          >
            <div className="flex items-end gap-2">
              <AppFilePicker
                variant="icon"
                accept={CHAT_FILE_ACCEPT}
                disabled={chat.sending}
                files={chat.file ? [chat.file] : []}
                aria-label={t('account.chatAttachHint', { size: '25' })}
                onChange={(picked) => chat.setFile(picked[0] ?? null)}
              />
              <input
                className="min-h-10 max-[640px]:min-h-10 min-w-0 flex-1 rounded-2xl border border-border bg-background px-3 py-2 text-sm sm:min-h-11 sm:px-4 sm:py-2.5"
                value={chat.input}
                onChange={(e) => chat.setInput(e.target.value)}
                placeholder={t('account.chatPlaceholder')}
                aria-label={t('account.chatPlaceholder')}
                disabled={chat.sending}
              />
              <button
                type="submit"
                disabled={chat.sending || (!chat.input.trim() && !chat.file)}
                aria-label={t('common.send')}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white disabled:opacity-40 sm:h-11 sm:w-11"
              >
                {chat.sending ? '…' : '↑'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function OwnerAnnouncementAttachment({
  row,
  t,
}: {
  row: AnnouncementRow;
  t: (key: string) => string;
}) {
  const path = row.attachment_path?.trim();
  if (!path) return null;
  const name = row.attachment_name?.trim() || t('account.annAttachmentDownload');
  const isPdf =
    (row.attachment_mime ?? '').toLowerCase() === 'application/pdf' || path.toLowerCase().endsWith('.pdf');
  if (isPdf) {
    return (
      <div className="mt-2">
        <SignedStorageLink stored={path} className="text-sm text-accent hover:underline">
          {name}
        </SignedStorageLink>
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <SignedStorageImage stored={path} alt={name} className="max-h-40 w-auto rounded-lg border border-border" />
      <SignedStorageLink stored={path} className="text-sm text-accent hover:underline">
        {t('account.annAttachmentOpen')}
      </SignedStorageLink>
    </div>
  );
}

'use client';

import { listingStatus } from '@/lib/ownership';
import {
  labelIdealPartsSource,
  labelListing,
  labelOccupancy,
  labelOccupantKind,
  labelOwnerType,
  labelRegistryRelation,
} from '@/i18n/labels';
import { useI18n } from '@/i18n/I18nProvider';
import type { ApartmentPet } from '@/lib/registry';
import { householdPeople } from '@/lib/registry';
import {
  activeBookOwners,
  bookOwnerForEmail,
  displayedPropertyOwners,
  formatIdealPartsPercent,
  formatOwnershipSharePercent,
  registryPersonLabel,
  type PropertyAbsencePeriod,
  type PropertyRegistryPerson,
} from '@/lib/propertyBook';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { ownerVisibleError } from '@/lib/ownerError';
import { OwnerField } from '@/components/account/ownerUi';
import type { Database } from '@/lib/database.types';
import { useEffect, useState, type ReactNode } from 'react';

type Property = Database['public']['Tables']['properties']['Row'];
export type AptTab = 'object' | 'people' | 'residency' | 'animals' | 'guests' | 'transfer';

type Guest = {
  id: number;
  first_name: string;
  last_name: string;
  middle_name?: string | null;
  is_permanent?: boolean | null;
  check_in: string | null;
  check_out: string | null;
};

type PersonItem = { key: string; name: string; role: string; lines: string[] };

function PersonCard({ name, role, lines }: { name: string; role: string; lines: string[] }) {
  return (
    <article className="rounded-xl border border-border bg-background px-3 py-3">
      <p className="truncate text-sm font-medium text-foreground" title={name}>
        {name}
      </p>
      <p className="mt-0.5 text-xs text-muted">{role}</p>
      {lines.map((line) => (
        <p key={line} className="mt-0.5 truncate text-sm text-secondary" title={line}>
          {line}
        </p>
      ))}
    </article>
  );
}

function StatCell({ value, label }: { value: string; label: string }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-lg font-semibold tabular-nums text-foreground md:text-xl">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{label}</p>
    </div>
  );
}

export function OwnerApartment({
  property,
  occupancyStatus,
  guests,
  pets,
  people,
  absences,
  sessionEmail,
  bookRequestOpen,
  listingSaving,
  listingError = null,
  clarification,
  tab = 'object',
  onReportChange,
  onUpdateListing,
  onClarifyContact,
  residencyPanel,
  animalsPanel,
  guestsPanel,
  transferPanel,
}: {
  property: Property;
  occupancyStatus: string;
  guests: Guest[];
  pets: ApartmentPet[];
  people: PropertyRegistryPerson[];
  absences: PropertyAbsencePeriod[];
  sessionEmail: string | null;
  bookRequestOpen: boolean;
  listingSaving: boolean;
  listingError?: string | null;
  clarification?: {
    needsClarification: boolean;
    ownerCanComplete: boolean;
    ownerIssues: Array<{ code?: string; field?: string }>;
  } | null;
  /** Active apartment sub-tab; controlled by the parent shell. */
  tab?: AptTab;
  /** Structured card edits → UK review (было/стало). */
  onReportChange: (
    patch: Record<string, string>,
    message: string,
  ) => Promise<void>;
  onUpdateListing: (next: 'в собственности' | 'на продаже') => void;
  onClarifyContact?: (patch: {
    email?: string;
    first_name?: string;
    middle_name?: string;
    last_name?: string;
  }) => Promise<void>;
  residencyPanel?: ReactNode;
  animalsPanel?: ReactNode;
  guestsPanel?: ReactNode;
  transferPanel?: ReactNode;
}) {
  const { t, locale, dateLocale } = useI18n();
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeText, setChangeText] = useState('');
  const [changeSaving, setChangeSaving] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [changeArea, setChangeArea] = useState('');
  const [changeFloor, setChangeFloor] = useState('');
  const [changePurpose, setChangePurpose] = useState('');
  const [changeIdeal, setChangeIdeal] = useState('');
  const [changeShare, setChangeShare] = useState('');
  const [changeFirst, setChangeFirst] = useState('');
  const [changeMiddle, setChangeMiddle] = useState('');
  const [changeLast, setChangeLast] = useState('');
  const [changePhone, setChangePhone] = useState('');
  const [changePhone2, setChangePhone2] = useState('');
  const [changeEmail, setChangeEmail] = useState('');
  const [clarifyOpen, setClarifyOpen] = useState(false);
  const [clarifySaving, setClarifySaving] = useState(false);
  const [clarifyError, setClarifyError] = useState<string | null>(null);
  const [clarifyEmail, setClarifyEmail] = useState('');
  const [clarifyFirst, setClarifyFirst] = useState('');
  const [clarifyMiddle, setClarifyMiddle] = useState('');
  const [clarifyLast, setClarifyLast] = useState('');

  const owners = activeBookOwners(people);
  const users = people.filter((p) => p.relation_type === 'user_of_property' && p.deregistered_at == null);
  const occupants = people.filter((p) => p.relation_type === 'occupant');
  const ownerModeGuests = occupancyStatus === 'owner';
  const guestOccupants = ownerModeGuests ? [] : guests.filter((g) => g.is_permanent === false);

  const apartmentIdeal = formatIdealPartsPercent(property.ideal_parts_percent, locale);
  const myBookOwner = bookOwnerForEmail(people, sessionEmail);

  useEffect(() => {
    setChangeOpen(false);
    setChangeText('');
    setChangeError(null);
    setChangeArea(property.area_sqm != null ? String(property.area_sqm) : '');
    setChangeFloor(property.floor != null ? String(property.floor) : '');
    setChangePurpose((property.purpose ?? '').trim());
    setChangeIdeal(
      property.ideal_parts_percent != null ? String(property.ideal_parts_percent) : '',
    );
    setChangeShare(
      myBookOwner?.ownership_share_percent != null
        ? String(myBookOwner.ownership_share_percent)
        : '',
    );
    setChangeFirst(myBookOwner?.first_name ?? '');
    setChangeMiddle(myBookOwner?.middle_name ?? '');
    setChangeLast(myBookOwner?.last_name ?? '');
    setChangePhone(myBookOwner?.phone ?? '');
    setChangePhone2(myBookOwner?.phone_secondary ?? '');
    setChangeEmail(myBookOwner?.email ?? sessionEmail ?? '');
    setClarifyOpen(false);
    setClarifyError(null);
    setClarifyEmail(myBookOwner?.email ?? sessionEmail ?? '');
    setClarifyFirst(myBookOwner?.first_name ?? '');
    setClarifyMiddle(myBookOwner?.middle_name ?? '');
    setClarifyLast(myBookOwner?.last_name ?? '');
  }, [
    property.id,
    property.area_sqm,
    property.floor,
    property.purpose,
    property.ideal_parts_percent,
    myBookOwner?.email,
    myBookOwner?.first_name,
    myBookOwner?.middle_name,
    myBookOwner?.last_name,
    myBookOwner?.phone,
    myBookOwner?.phone_secondary,
    myBookOwner?.ownership_share_percent,
    sessionEmail,
  ]);

  const myShare = formatOwnershipSharePercent(myBookOwner?.ownership_share_percent, locale);
  const listing = listingStatus(property.status);
  const purpose = (property.purpose ?? '').trim();
  const sourceLabel = labelIdealPartsSource(property.ideal_parts_source, t);
  const meetingRef = (property.ideal_parts_meeting_ref ?? '').trim();
  const idealNote = (property.ideal_parts_note ?? '').trim();

  const displayedOwners = displayedPropertyOwners(property, people);
  const ownerDisplayName =
    (myBookOwner ? registryPersonLabel(myBookOwner) : '') ||
    displayedOwners[0]?.name ||
    property.owner_name ||
    t('account.occOwnerNameMissing');

  const personItems: PersonItem[] = [];
  if (owners.length === 0 && users.length === 0) {
    for (const o of displayedOwners) {
      personItems.push({
        key: o.key,
        name: o.name || t('account.occOwnerNameMissing'),
        role: t('book.owner'),
        lines: [
          property.owner_type ? labelOwnerType(property.owner_type, t) : '',
          property.company_name || '',
          o.ownershipSharePercent != null
            ? `${t('book.ownershipShare')}: ${formatOwnershipSharePercent(o.ownershipSharePercent, locale)} %`
            : '',
          o.idealPartsPercent != null
            ? `${t('book.ownerIdealParts')}: ${formatIdealPartsPercent(o.idealPartsPercent, locale)} %`
            : '',
        ].filter(Boolean),
      });
    }
    if (property.occupant_kind && property.occupant_kind !== 'owner') {
      personItems.push({
        key: 'portal-user',
        name: property.occupant_name || '—',
        role: labelOccupantKind(property.occupant_kind, t),
        lines: [
          property.occupant_until
            ? `${t('book.deregisteredAt')}: ${fmtDate(property.occupant_until)}`
            : '',
        ].filter(Boolean),
      });
    }
  } else {
    for (const o of displayedOwners) {
      const src = owners.find((p) => o.key === `reg-owner-${p.id}`);
      const email = String(src?.email ?? '').trim();
      personItems.push({
        key: o.key,
        name: o.name || t('account.occOwnerNameMissing'),
        role: labelRegistryRelation('owner', t),
        lines: [
          email,
          src && (src.entity_kind === 'legal_entity' || src.entity_kind === 'sole_trader')
            ? `${t('book.eik')}: ${src.eik_bulstat || '—'}`
            : '',
          o.ownershipSharePercent != null
            ? `${t('book.ownershipShare')}: ${formatOwnershipSharePercent(o.ownershipSharePercent, locale)} %`
            : '',
          o.idealPartsPercent != null
            ? `${t('book.ownerIdealParts')}: ${formatIdealPartsPercent(o.idealPartsPercent, locale)} %`
            : '',
        ].filter(Boolean),
      });
    }
    for (const u of users) {
      personItems.push({
        key: `user-${u.id}`,
        name: registryPersonLabel(u) || t('account.occOwnerNameMissing'),
        role: labelRegistryRelation('user_of_property', t),
        lines: [u.email || ''].filter(Boolean),
      });
    }
    for (const h of householdPeople(guests)) {
      personItems.push({
        key: `hh-${h.id}`,
        name: [h.first_name, h.middle_name, h.last_name].filter(Boolean).join(' ') || '—',
        role: t('book.householdMember'),
        lines: [],
      });
    }
  }

  const occupantRows = [
    ...occupants.map((p) => ({
      key: `or-${p.id}`,
      name: registryPersonLabel(p),
      in: p.registered_at,
      out: p.deregistered_at,
    })),
    ...guestOccupants.map((g) => ({
      key: `gor-${g.id}`,
      name: [g.first_name, g.middle_name, g.last_name].filter(Boolean).join(' '),
      in: g.check_in,
      out: g.check_out,
    })),
  ];

  function isTechnicalContactEmail(email: string | null | undefined) {
    const e = (email ?? '').trim().toLowerCase();
    if (!e) return true;
    return (
      e.endsWith('@e2e.local') ||
      e.endsWith('@example.com') ||
      e.endsWith('@example.invalid') ||
      e.startsWith('owner.stand.')
    );
  }

  function ownerEntityLabel(kind: string | null | undefined) {
    const k = (kind ?? '').trim();
    if (k === 'natural_person') return t('admin.bookEntity_natural_person');
    if (k === 'legal_entity') return t('admin.bookEntity_legal_entity');
    if (k === 'sole_trader') return t('admin.bookEntity_sole_trader');
    if (property.owner_type) return labelOwnerType(property.owner_type, t);
    return t('book.notSpecified');
  }

  type OwnerCard = {
    key: string;
    fullName: string;
    entityKind: string;
    share: string | null;
    email: string | null;
    phone: string | null;
  };

  const ownerCards: OwnerCard[] = [];
  if (owners.length > 0) {
    for (const o of owners) {
      const emailRaw = (o.email ?? '').trim() || null;
      const phoneRaw =
        String((o as PropertyRegistryPerson & { phone?: string | null }).phone ?? '').trim() || null;
      ownerCards.push({
        key: `owner-${o.id}`,
        fullName:
          registryPersonLabel(o) ||
          o.entity_name ||
          t('account.occOwnerNameMissing'),
        entityKind: ownerEntityLabel(o.entity_kind),
        share:
          o.ownership_share_percent != null
            ? `${formatOwnershipSharePercent(o.ownership_share_percent, locale)} %`
            : null,
        email: emailRaw && !isTechnicalContactEmail(emailRaw) ? emailRaw : null,
        phone: phoneRaw,
      });
    }
  } else {
    for (const o of displayedOwners) {
      const emailRaw = (o.email ?? '').trim() || null;
      ownerCards.push({
        key: o.key,
        fullName: o.name || t('account.occOwnerNameMissing'),
        entityKind: ownerEntityLabel(o.entityKind),
        share:
          o.ownershipSharePercent != null
            ? `${formatOwnershipSharePercent(o.ownershipSharePercent, locale)} %`
            : null,
        email: emailRaw && !isTechnicalContactEmail(emailRaw) ? emailRaw : null,
        phone: null,
      });
    }
  }

  function fmtDate(raw: string | null | undefined) {
    if (!raw) return '—';
    return formatOwnerDate(raw, dateLocale);
  }

  async function submitChange(e: React.FormEvent) {
    e.preventDefault();
    const patch: Record<string, string> = {
      area_sqm: changeArea.trim(),
      floor: changeFloor.trim(),
      purpose: changePurpose.trim(),
      ideal_parts_percent: changeIdeal.trim(),
      ownership_share_percent: changeShare.trim(),
      first_name: changeFirst.trim(),
      middle_name: changeMiddle.trim(),
      last_name: changeLast.trim(),
      phone: changePhone.trim(),
      phone_secondary: changePhone2.trim(),
      email: changeEmail.trim(),
    };
    const msg = changeText.trim();
    const hasAnyField = Object.values(patch).some((v) => v.length > 0) || msg.length > 0;
    if (!hasAnyField) {
      setChangeError(t('book.changeTooShort'));
      return;
    }
    setChangeSaving(true);
    setChangeError(null);
    try {
      await onReportChange(patch, msg);
      setChangeText('');
      setChangeOpen(false);
    } catch (err: unknown) {
      setChangeError(ownerVisibleError(err, t('err.save'), t));
    } finally {
      setChangeSaving(false);
    }
  }

  return (
    <div className="min-w-0">
      {/* Keep every panel mounted so forms (esp. owner transfer) retain values and focus. */}
      <div
        role="tabpanel"
        id="apt-panel-object"
        hidden={tab !== 'object'}
        className="min-w-0"
      >
          <div className="space-y-3">
            <section className="rounded-xl border border-border bg-background p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">{t('book.characteristics')}</h3>
                <div className="inline-flex flex-col items-end gap-1">
                  <div className="inline-flex rounded-full bg-accent-bg p-0.5">
                    <button
                      type="button"
                      disabled={listingSaving}
                      onClick={() => onUpdateListing('в собственности')}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        listing === 'в собственности' ? 'bg-accent text-white' : 'text-accent'
                      }`}
                    >
                      {labelListing('в собственности', t)}
                    </button>
                    <button
                      type="button"
                      disabled={listingSaving}
                      onClick={() => onUpdateListing('на продаже')}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        listing === 'на продаже' ? 'bg-warning text-white' : 'text-secondary'
                      }`}
                    >
                      {labelListing('на продаже', t)}
                    </button>
                  </div>
                  {listingError ? (
                    <p className="max-w-[16rem] text-right text-xs text-danger">{listingError}</p>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
                <StatCell
                  value={
                    property.area_sqm != null
                      ? `${String(property.area_sqm).replace('.', ',')} ${t('common.sqm')}`
                      : '—'
                  }
                  label={t('book.areaLabel')}
                />
                <StatCell
                  value={property.floor != null ? String(property.floor) : '—'}
                  label={t('common.floor')}
                />
                <StatCell
                  value={apartmentIdeal ? `${apartmentIdeal} %` : '—'}
                  label={t('book.idealParts')}
                />
                <StatCell value={purpose || t('book.notSpecified')} label={t('book.purpose')} />
                <StatCell
                  value={myShare != null ? `${myShare} %` : '—'}
                  label={t('book.myShareLabel')}
                />
              </div>

              {(sourceLabel || idealNote || meetingRef) && (
                <div className="mt-3 space-y-1 border-t border-border pt-3 text-xs text-secondary">
                  {sourceLabel ? (
                    <p>
                      {t('book.idealSource')}: {sourceLabel}
                    </p>
                  ) : null}
                  {idealNote ? (
                    <p>
                      {t('book.idealNote')}: {idealNote}
                    </p>
                  ) : null}
                  {meetingRef ? (
                    <p>
                      {t('book.meetingRef')}: {meetingRef}
                    </p>
                  ) : null}
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <p className="min-w-0 text-sm text-secondary">
                  <span className="text-muted">{t('book.owner')}: </span>
                  <span className="font-medium text-foreground">{ownerDisplayName}</span>
                </p>
                <button
                  type="button"
                  onClick={() => setChangeOpen((v) => !v)}
                  className="shrink-0 rounded-full border border-border bg-surface px-4 py-2 text-sm text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  {t('book.reportChange')}
                </button>
              </div>
              {bookRequestOpen ? (
                <p className="mt-2 text-xs text-warning">{t('book.changePending')}</p>
              ) : null}
              {changeOpen ? (
                <form onSubmit={submitChange} className="mt-3 space-y-3">
                  <p className="text-xs text-muted">{t('book.changeHint')}</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <OwnerField label={t('book.changeField_area_sqm')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changeArea}
                        onChange={(e) => setChangeArea(e.target.value)}
                        inputMode="decimal"
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_floor')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changeFloor}
                        onChange={(e) => setChangeFloor(e.target.value)}
                        inputMode="numeric"
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_purpose')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changePurpose}
                        onChange={(e) => setChangePurpose(e.target.value)}
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_ideal_parts_percent')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changeIdeal}
                        onChange={(e) => setChangeIdeal(e.target.value)}
                        inputMode="decimal"
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_ownership_share_percent')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changeShare}
                        onChange={(e) => setChangeShare(e.target.value)}
                        inputMode="decimal"
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_first_name')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changeFirst}
                        onChange={(e) => setChangeFirst(e.target.value)}
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_middle_name')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changeMiddle}
                        onChange={(e) => setChangeMiddle(e.target.value)}
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_last_name')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changeLast}
                        onChange={(e) => setChangeLast(e.target.value)}
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_phone')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changePhone}
                        onChange={(e) => setChangePhone(e.target.value)}
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_phone_secondary')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changePhone2}
                        onChange={(e) => setChangePhone2(e.target.value)}
                      />
                    </OwnerField>
                    <OwnerField label={t('book.changeField_email')}>
                      <input
                        className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                        value={changeEmail}
                        onChange={(e) => setChangeEmail(e.target.value)}
                        type="email"
                      />
                    </OwnerField>
                  </div>
                  <textarea
                    className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                    rows={2}
                    value={changeText}
                    onChange={(e) => setChangeText(e.target.value)}
                    placeholder={t('book.changePlaceholder')}
                  />
                  {changeError ? <p className="text-xs text-danger">{changeError}</p> : null}
                  <button
                    type="submit"
                    disabled={changeSaving}
                    className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    {changeSaving ? t('account.sending') : t('book.submitChange')}
                  </button>
                </form>
              ) : null}
            </section>

            {clarification?.needsClarification ? (
              <div className="space-y-2 rounded-xl border border-warning/30 bg-warning/5 px-3 py-3">
                <p className="text-sm font-medium text-foreground">{t('book.needsClarification')}</p>
                {clarification.ownerIssues.length > 0 ? (
                  <ul className="space-y-0.5 text-xs text-secondary">
                    {clarification.ownerIssues.map((issue, idx) => (
                      <li key={`${issue.code}-${idx}`}>{t(`book.issue_${issue.code ?? 'unknown'}`)}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-secondary">{t('book.needsClarificationUk')}</p>
                )}
                {clarification.ownerCanComplete && onClarifyContact ? (
                  <button
                    type="button"
                    onClick={() => setClarifyOpen((v) => !v)}
                    className="rounded-full border border-border bg-background px-4 py-2 text-sm text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    {t('book.completeData')}
                  </button>
                ) : null}
                {clarifyOpen && onClarifyContact ? (
                  <form
                    className="space-y-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setClarifySaving(true);
                      setClarifyError(null);
                      try {
                        await onClarifyContact({
                          email: clarifyEmail.trim() || undefined,
                          first_name: clarifyFirst.trim() || undefined,
                          middle_name: clarifyMiddle.trim() || undefined,
                          last_name: clarifyLast.trim() || undefined,
                        });
                        setClarifyOpen(false);
                      } catch (err: unknown) {
                        setClarifyError(ownerVisibleError(err, t('err.save'), t));
                      } finally {
                        setClarifySaving(false);
                      }
                    }}
                  >
                    <p className="text-xs text-muted">{t('book.completeDataHint')}</p>
                    <OwnerField label={t('login.emailLabel')}>
                      <input
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                        value={clarifyEmail}
                        onChange={(ev) => setClarifyEmail(ev.target.value)}
                      />
                    </OwnerField>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <OwnerField label={t('book.firstName')}>
                        <input
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                          value={clarifyFirst}
                          onChange={(ev) => setClarifyFirst(ev.target.value)}
                        />
                      </OwnerField>
                      <OwnerField label={t('book.middleName')}>
                        <input
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                          value={clarifyMiddle}
                          onChange={(ev) => setClarifyMiddle(ev.target.value)}
                        />
                      </OwnerField>
                      <OwnerField label={t('book.lastName')}>
                        <input
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                          value={clarifyLast}
                          onChange={(ev) => setClarifyLast(ev.target.value)}
                        />
                      </OwnerField>
                    </div>
                    {clarifyError ? <p className="text-xs text-danger">{clarifyError}</p> : null}
                    <button
                      type="submit"
                      disabled={clarifySaving}
                      className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {clarifySaving ? t('account.sending') : t('book.saveContact')}
                    </button>
                  </form>
                ) : null}
              </div>
            ) : null}
          </div>
      </div>

      <div
        role="tabpanel"
        id="apt-panel-people"
        hidden={tab !== 'people'}
        className="min-w-0"
      >
        {ownerCards.length === 0 ? (
          <p className="text-sm text-secondary">{t('book.ownersEmpty')}</p>
        ) : (
          <div className="grid gap-3">
            {ownerCards.map((card) => (
              <article
                key={card.key}
                className="space-y-3 rounded-xl border border-border bg-background px-4 py-3"
              >
                <dl className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-muted">{t('book.ownerFullName')}</dt>
                    <dd className="mt-0.5 text-sm font-medium text-foreground">{card.fullName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('onboarding.entityKind')}</dt>
                    <dd className="mt-0.5 text-sm text-foreground">{card.entityKind}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('book.ownershipShare')}</dt>
                    <dd className="mt-0.5 text-sm text-foreground">{card.share ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">{t('login.emailLabel')}</dt>
                    <dd className="mt-0.5 break-all text-sm text-foreground">
                      {card.email ?? t('book.contactNotAvailable')}
                    </dd>
                  </div>
                  {card.phone ? (
                    <div>
                      <dt className="text-xs text-muted">{t('onboarding.phone')}</dt>
                      <dd className="mt-0.5 text-sm text-foreground">{card.phone}</dd>
                    </div>
                  ) : null}
                </dl>
              </article>
            ))}
          </div>
        )}
      </div>

      <div
        role="tabpanel"
        id="apt-panel-residency"
        hidden={tab !== 'residency'}
        className="min-w-0"
      >
        {residencyPanel ?? (
          <div className="space-y-4">
            <div>
              <p className="text-xs text-muted">{t('account.occupancy')}</p>
              <p className="mt-0.5 text-sm font-medium text-foreground">
                {labelOccupancy(occupancyStatus, t)}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted">{t('book.absence')}</p>
              {absences.length === 0 ? (
                <p className="mt-1 text-sm text-secondary">{t('book.absenceEmpty')}</p>
              ) : (
                <div className="mt-2 grid gap-2">
                  {absences.map((a) => (
                    <PersonCard
                      key={a.id}
                      name={`${fmtDate(a.from_date)} — ${a.to_date ? fmtDate(a.to_date) : '…'}`}
                      role={t('book.absence')}
                      lines={a.note ? [a.note] : []}
                    />
                  ))}
                </div>
              )}
            </div>
            <div>
              <p className="text-xs text-muted">{t('book.occupantsLongStay')}</p>
              {occupantRows.length === 0 ? (
                <p className="mt-1 text-sm text-secondary">{t('book.occupantsEmpty')}</p>
              ) : (
                <div className="mt-2 grid gap-2">
                  {occupantRows.map((row) => (
                    <PersonCard
                      key={row.key}
                      name={row.name}
                      role={labelRegistryRelation('occupant', t)}
                      lines={[
                        `${t('book.registeredAt')}: ${fmtDate(row.in)}`,
                        `${t('book.deregisteredAt')}: ${row.out ? fmtDate(row.out) : t('book.stillRegistered')}`,
                      ]}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div
        role="tabpanel"
        id="apt-panel-animals"
        hidden={tab !== 'animals'}
        className="min-w-0"
      >
        {animalsPanel ??
          (pets.length === 0 ? (
            <p className="text-sm text-secondary">{t('book.animalsEmpty')}</p>
          ) : (
            <div className="grid gap-2">
              {pets.map((pet) => (
                <article key={pet.id} className="rounded-xl border border-border bg-background px-3 py-3 text-sm">
                  <p className="font-medium text-foreground">
                    {pet.species === 'dog'
                      ? t('registry.dog')
                      : pet.species === 'cat'
                        ? t('registry.cat')
                        : t('registry.otherPet')}
                  </p>
                  <p className="mt-0.5 text-secondary">{pet.name || t('book.unnamedAnimal')}</p>
                </article>
              ))}
            </div>
          ))}
      </div>

      <div
        role="tabpanel"
        id="apt-panel-guests"
        hidden={tab !== 'guests'}
        className="min-w-0"
      >
        {guestsPanel ?? <p className="text-sm text-secondary">{t('account.guestModeEmpty')}</p>}
      </div>

      <div
        role="tabpanel"
        id="apt-panel-transfer"
        hidden={tab !== 'transfer'}
        className="min-w-0"
      >
        {transferPanel ?? <p className="text-sm text-secondary">{t('account.ownerTransferHint')}</p>}
      </div>
    </div>
  );
}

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
import { OwnerField, PillTabs } from '@/components/account/ownerUi';
import type { Database } from '@/lib/database.types';
import { useEffect, useState, type ReactNode } from 'react';

type Property = Database['public']['Tables']['properties']['Row'];
type AptTab = 'object' | 'people' | 'residency' | 'animals' | 'extra';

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
  clarification,
  onOpenOccupancy,
  onReportChange,
  onUpdateListing,
  onClarifyContact,
  extra,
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
  clarification?: {
    needsClarification: boolean;
    ownerCanComplete: boolean;
    ownerIssues: Array<{ code?: string; field?: string }>;
  } | null;
  onOpenOccupancy: () => void;
  onReportChange: (message: string) => Promise<void>;
  onUpdateListing: (next: 'в собственности' | 'на продаже') => void;
  onClarifyContact?: (patch: {
    email?: string;
    first_name?: string;
    middle_name?: string;
    last_name?: string;
  }) => Promise<void>;
  extra?: ReactNode;
}) {
  const { t, locale, dateLocale } = useI18n();
  const [tab, setTab] = useState<AptTab>('object');
  const [changeOpen, setChangeOpen] = useState(false);
  const [changeText, setChangeText] = useState('');
  const [changeSaving, setChangeSaving] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [clarifyOpen, setClarifyOpen] = useState(false);
  const [clarifySaving, setClarifySaving] = useState(false);
  const [clarifyError, setClarifyError] = useState<string | null>(null);
  const [clarifyEmail, setClarifyEmail] = useState('');
  const [clarifyFirst, setClarifyFirst] = useState('');
  const [clarifyMiddle, setClarifyMiddle] = useState('');
  const [clarifyLast, setClarifyLast] = useState('');

  const owners = activeBookOwners(people);
  const users = people.filter((p) => p.relation_type === 'user_of_property' && p.deregistered_at == null);
  const bookHousehold = people.filter((p) => p.relation_type === 'household_member');
  const occupants = people.filter((p) => p.relation_type === 'occupant');
  const ownerModeGuests = occupancyStatus === 'owner';
  const household = ownerModeGuests ? guests : householdPeople(guests);
  const guestOccupants = ownerModeGuests ? [] : guests.filter((g) => g.is_permanent === false);

  const apartmentIdeal = formatIdealPartsPercent(property.ideal_parts_percent, locale);
  const myBookOwner = bookOwnerForEmail(people, sessionEmail);

  useEffect(() => {
    setTab('object');
    setChangeOpen(false);
    setTransferOpen(false);
    setClarifyOpen(false);
    setClarifyError(null);
    setClarifyEmail(myBookOwner?.email ?? sessionEmail ?? '');
    setClarifyFirst(myBookOwner?.first_name ?? '');
    setClarifyMiddle(myBookOwner?.middle_name ?? '');
    setClarifyLast(myBookOwner?.last_name ?? '');
  }, [property.id, myBookOwner?.email, myBookOwner?.first_name, myBookOwner?.middle_name, myBookOwner?.last_name, sessionEmail]);
  const myShare = formatOwnershipSharePercent(myBookOwner?.ownership_share_percent, locale);
  const myIdeal = formatIdealPartsPercent(myBookOwner?.ideal_parts_percent, locale);
  const listing = listingStatus(property.status);
  const purpose = (property.purpose ?? '').trim();
  const sourceLabel = labelIdealPartsSource(property.ideal_parts_source, t);
  const meetingRef = (property.ideal_parts_meeting_ref ?? '').trim();
  const idealNote = (property.ideal_parts_note ?? '').trim();
  const agreement = (property.owner_user_management_agreement ?? '').trim();

  const displayedOwners = displayedPropertyOwners(property, people);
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
    for (const p of users) {
      personItems.push({
        key: `u-${p.id}`,
        name: registryPersonLabel(p),
        role: labelRegistryRelation('user_of_property', t),
        lines: [],
      });
    }
  }
  for (const p of bookHousehold) {
    personItems.push({
      key: `bh-${p.id}`,
      name: registryPersonLabel(p),
      role: labelRegistryRelation('household_member', t),
      lines: [p.lives_on_property === false ? t('book.notLiving') : t('book.living')],
    });
  }
  for (const g of household) {
    personItems.push({
      key: `g-${g.id}`,
      name: [g.first_name, g.middle_name, g.last_name].filter(Boolean).join(' '),
      role: labelRegistryRelation('household_member', t),
      lines: [t('book.living')],
    });
  }
  for (const p of occupants) {
    personItems.push({
      key: `oc-${p.id}`,
      name: registryPersonLabel(p),
      role: labelRegistryRelation('occupant', t),
      lines: [
        `${t('book.registeredAt')}: ${fmtDate(p.registered_at)}`,
        `${t('book.deregisteredAt')}: ${p.deregistered_at ? fmtDate(p.deregistered_at) : t('book.stillRegistered')}`,
      ],
    });
  }
  for (const g of guestOccupants) {
    personItems.push({
      key: `go-${g.id}`,
      name: [g.first_name, g.middle_name, g.last_name].filter(Boolean).join(' '),
      role: labelRegistryRelation('occupant', t),
      lines: [
        `${t('book.registeredAt')}: ${fmtDate(g.check_in)}`,
        `${t('book.deregisteredAt')}: ${g.check_out ? fmtDate(g.check_out) : t('book.stillRegistered')}`,
      ],
    });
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

  const tabs: { id: AptTab; label: string }[] = [
    { id: 'object', label: t('book.tabObject') },
    { id: 'people', label: t('book.tabPeople') },
    { id: 'residency', label: t('book.tabResidency') },
    { id: 'animals', label: t('book.tabAnimals') },
    { id: 'extra', label: t('book.tabExtra') },
  ];

  function fmtDate(raw: string | null | undefined) {
    if (!raw) return '—';
    return formatOwnerDate(raw, dateLocale);
  }

  async function submitChange(e: React.FormEvent) {
    e.preventDefault();
    const msg = changeText.trim();
    if (msg.length < 8) {
      setChangeError(t('book.changeTooShort'));
      return;
    }
    setChangeSaving(true);
    setChangeError(null);
    try {
      await onReportChange(msg);
      setChangeText('');
      setChangeOpen(false);
    } catch (err: unknown) {
      setChangeError(ownerVisibleError(err, t('err.save'), t));
    } finally {
      setChangeSaving(false);
    }
  }

  const section = String(property.section_code ?? '').trim();
  const block = String(property.block_code ?? '').trim();
  const locationBits = [
    property.area_sqm != null ? `${property.area_sqm} ${t('common.sqm')}` : t('account.areaUnknown'),
    property.floor != null ? t('account.floorN', { n: property.floor }) : t('account.floorUnknown'),
    section || null,
    block || null,
  ].filter(Boolean);

  return (
    <div className="space-y-3">
      <header className="rounded-xl border border-border bg-surface px-4 py-3">
        <h2 className="text-xl font-semibold tracking-tight text-foreground md:text-2xl">
          {t('book.aptTitle', { n: String(property.apartment_number ?? '—') })}
        </h2>
        <p className="mt-1 text-sm text-secondary">{locationBits.join(' · ')}</p>
        <dl className="mt-3 space-y-1.5 text-sm">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt className="text-muted">{t('account.occupancy')}:</dt>
            <dd className="font-medium text-foreground">{labelOccupancy(occupancyStatus, t)}</dd>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt className="text-muted">{t('book.apartmentIdealParts')}:</dt>
            <dd className="font-medium text-foreground">
              {apartmentIdeal ? `${apartmentIdeal} %` : t('book.idealUnknown')}
            </dd>
          </div>
          {myShare != null ? (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <dt className="text-muted">{t('book.myOwnershipShare')}:</dt>
              <dd className="font-medium text-foreground">{myShare} %</dd>
            </div>
          ) : null}
          {myIdeal != null ? (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <dt className="text-muted">{t('book.myIdealParts')}:</dt>
              <dd className="font-medium text-foreground">{myIdeal} %</dd>
            </div>
          ) : null}
        </dl>
        {apartmentIdeal == null ? <p className="mt-1 text-xs text-muted">{t('book.idealHint')}</p> : null}
        {displayedOwners.length > 0 ? (
          <div className="mt-3 space-y-1.5">
            <p className="text-xs font-medium text-muted">{t('book.currentOwners')}</p>
            <ul className="space-y-1">
              {displayedOwners.map((o) => {
                const share = formatOwnershipSharePercent(o.ownershipSharePercent, locale);
                const ideals = formatIdealPartsPercent(o.idealPartsPercent, locale);
                return (
                  <li key={o.key} className="text-sm text-foreground">
                    <span className="font-medium">{o.name || t('account.occOwnerNameMissing')}</span>
                    {share != null || ideals != null ? (
                      <span className="text-secondary">
                        {' · '}
                        {share != null ? `${share} %` : '—'}
                        {' / '}
                        {ideals != null ? `${ideals} %` : '—'}
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        {clarification?.needsClarification ? (
          <div className="mt-3 space-y-2 rounded-xl border border-warning/30 bg-warning/5 px-3 py-3">
            <p className="text-sm font-medium text-foreground">{t('book.needsClarification')}</p>
            {clarification.ownerIssues.length > 0 ? (
              <ul className="space-y-0.5 text-xs text-secondary">
                {clarification.ownerIssues.map((issue, idx) => (
                  <li key={`${issue.code}-${idx}`}>
                    {t(`book.issue_${issue.code ?? 'unknown'}`)}
                  </li>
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
        <button
          type="button"
          onClick={() => setChangeOpen((v) => !v)}
          className="mt-3 rounded-full border border-border bg-background px-4 py-2 text-sm text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          {t('book.reportChange')}
        </button>
        {bookRequestOpen ? <p className="mt-2 text-xs text-warning">{t('book.changePending')}</p> : null}
        {changeOpen ? (
          <form onSubmit={submitChange} className="mt-3 space-y-2">
            <p className="text-xs text-muted">{t('book.changeHint')}</p>
            <textarea
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
              rows={3}
              value={changeText}
              onChange={(e) => setChangeText(e.target.value)}
              placeholder={t('book.changePlaceholder')}
              required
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
      </header>

      <div>
        <PillTabs aria-label={t('account.apt')} items={tabs} value={tab} onChange={setTab} />

        <div
          role="tabpanel"
          className="mt-3 rounded-xl border border-border bg-surface px-4 py-3"
        >
          {tab === 'object' ? (
            <dl className="space-y-2.5 text-sm">
              <div>
                <dt className="text-xs text-muted">{t('book.number')}</dt>
                <dd className="font-medium text-foreground">{String(property.apartment_number ?? '—')}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('common.floor')}</dt>
                <dd className="font-medium text-foreground">
                  {property.floor != null ? String(property.floor) : t('book.notSpecified')}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('book.purpose')}</dt>
                <dd className="font-medium text-foreground">{purpose || t('book.notSpecified')}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('book.builtArea')}</dt>
                <dd className="font-medium text-foreground">
                  {property.area_sqm != null
                    ? `${property.area_sqm} ${t('common.sqm')}`
                    : t('book.notSpecified')}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t('book.apartmentIdealParts')}</dt>
                <dd className="font-medium text-foreground">
                  {apartmentIdeal ? `${apartmentIdeal} %` : t('book.idealUnknown')}
                </dd>
                {apartmentIdeal == null ? (
                  <p className="mt-0.5 text-xs text-muted">{t('book.idealHint')}</p>
                ) : null}
              </div>
              {myShare != null ? (
                <div>
                  <dt className="text-xs text-muted">{t('book.myOwnershipShare')}</dt>
                  <dd className="font-medium text-foreground">{myShare} %</dd>
                </div>
              ) : null}
              {myIdeal != null ? (
                <div>
                  <dt className="text-xs text-muted">{t('book.myIdealParts')}</dt>
                  <dd className="font-medium text-foreground">{myIdeal} %</dd>
                </div>
              ) : null}
              {sourceLabel ? (
                <div>
                  <dt className="text-xs text-muted">{t('book.idealSource')}</dt>
                  <dd className="font-medium text-foreground">{sourceLabel}</dd>
                </div>
              ) : null}
              {idealNote ? (
                <div>
                  <dt className="text-xs text-muted">{t('book.idealNote')}</dt>
                  <dd className="text-secondary">{idealNote}</dd>
                </div>
              ) : null}
              {meetingRef ? (
                <div>
                  <dt className="text-xs text-muted">{t('book.meetingRef')}</dt>
                  <dd className="text-secondary">{meetingRef}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}

          {tab === 'people' ? (
            personItems.length === 0 ? (
              <p className="text-sm text-secondary">{t('book.peopleEmpty')}</p>
            ) : (
              <div className="grid gap-2">
                {personItems.map((item) => (
                  <PersonCard key={item.key} name={item.name} role={item.role} lines={item.lines} />
                ))}
              </div>
            )
          ) : null}

          {tab === 'residency' ? (
            <div className="space-y-4">
              <div>
                <p className="text-xs text-muted">{t('account.occupancy')}</p>
                <p className="mt-0.5 text-sm font-medium text-foreground">{labelOccupancy(occupancyStatus, t)}</p>
                <button
                  type="button"
                  onClick={onOpenOccupancy}
                  className="mt-2 text-sm text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  {t('book.openOccupancy')} →
                </button>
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
          ) : null}

          {tab === 'animals' ? (
            pets.length === 0 ? (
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
                    <p className="mt-0.5 text-xs text-muted">
                      {pet.is_taken_to_public_places ? t('book.takenPublicYes') : t('book.takenPublicNo')}
                    </p>
                    {pet.passport_no ? (
                      <p className="mt-0.5 text-xs text-muted">
                        {t('book.vetPassport')}: {pet.passport_no}
                      </p>
                    ) : null}
                  </article>
                ))}
              </div>
            )
          ) : null}

          {tab === 'extra' ? (
            <div className="space-y-3">
              {agreement ? (
                <div>
                  <p className="text-xs text-muted">{t('book.agreement')}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-secondary">{agreement}</p>
                </div>
              ) : null}
              <div>
                <p className="text-xs text-muted">{t('account.objectStatus')}</p>
                <div className="mt-2 inline-flex w-full rounded-full bg-background p-1 sm:w-auto">
                  <button
                    type="button"
                    disabled={listingSaving}
                    onClick={() => onUpdateListing('в собственности')}
                    className={`flex-1 rounded-full px-4 py-2 text-sm transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 sm:flex-none ${
                      listing === 'в собственности' ? 'bg-accent-bg text-accent' : 'text-secondary'
                    }`}
                  >
                    {labelListing('в собственности', t)}
                  </button>
                  <button
                    type="button"
                    disabled={listingSaving}
                    onClick={() => onUpdateListing('на продаже')}
                    className={`flex-1 rounded-full px-4 py-2 text-sm transition disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 sm:flex-none ${
                      listing === 'на продаже' ? 'bg-warning/20 text-warning' : 'text-secondary'
                    }`}
                  >
                    {labelListing('на продаже', t)}
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTransferOpen((v) => !v)}
                aria-expanded={transferOpen}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-background px-3 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <span>
                  <span className="block text-sm font-medium text-foreground">{t('account.ownerTransfer')}</span>
                  <span className="block text-xs text-secondary">{t('account.ownerTransferHint')}</span>
                </span>
                <span className="text-muted" aria-hidden>
                  →
                </span>
              </button>
              {transferOpen ? extra : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

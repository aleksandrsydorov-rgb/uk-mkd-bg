'use client';

import { labelOccupantKind } from '@/i18n/labels';
import { useI18n } from '@/i18n/I18nProvider';
import type { OccupantKind } from '@/lib/registry';
import type { ApartmentPet } from '@/lib/registry';
import { formatOwnerDate } from '@/lib/ownerFormat';
import { ownerVisibleError } from '@/lib/ownerError';
import {
  displayedPropertyOwners,
  formatIdealPartsPercent,
  formatOwnershipSharePercent,
  sessionOwnerDisplayName,
  type PropertyRegistryPerson,
} from '@/lib/propertyBook';
import { formatOccupancyPeriod, validateResidenceSave } from '@/lib/residenceStatus';
import { OwnerField } from '@/components/account/ownerUi';
import { useEffect, useState } from 'react';
import { AppDateInput } from '@/components/ui/AppDateInput';

export type OccupancyStatus = 'owner' | 'standby' | 'rented';

export type OccupancyGuest = {
  id: number;
  first_name: string;
  last_name: string;
  middle_name?: string | null;
  birth_year: number | null;
  is_child: boolean;
  check_in: string | null;
  check_out: string | null;
  is_permanent?: boolean | null;
};

export type OccupancySavePayload = {
  occupancy_status: OccupancyStatus;
  occupant_kind: OccupantKind;
  occupant_name: string | null;
  occupant_phone: string | null;
  occupant_email: string | null;
  occupant_from: string | null;
  occupant_until: string | null;
};

export type GuestInsertPayload = {
  first_name: string;
  last_name: string;
  birth_year: number | null;
  is_child: boolean;
  is_permanent: boolean;
  check_in: string | null;
  check_out: string | null;
};

export type PetInsertPayload = {
  species: string;
  name: string | null;
  chip_no: string | null;
  passport_no: string | null;
  is_taken_to_public_places: boolean;
};

const emptyGuestForm = {
  first_name: '',
  last_name: '',
  birth_year: '',
  is_child: false,
  is_permanent: true,
  check_in: '',
  check_out: '',
};

const emptyPetForm = {
  species: 'dog',
  name: '',
  chip_no: '',
  passport_no: '',
  is_taken_to_public_places: false,
};

function ConfirmBar({
  text,
  onYes,
  onNo,
}: {
  text: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm">
      <p className="min-w-0 flex-1 text-foreground">{text}</p>
      <button
        type="button"
        onClick={onYes}
        className="rounded-lg bg-danger-bg px-3 py-1.5 text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {t('common.delete')}
      </button>
      <button
        type="button"
        onClick={onNo}
        className="rounded-lg border border-border px-3 py-1.5 text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {t('common.cancel')}
      </button>
    </div>
  );
}

export function OwnerOccupancy({
  apartmentNumber,
  propertyId,
  occupancyStatus,
  occupantKind,
  occupantName,
  occupantPhone,
  occupantEmail,
  occupantUntil,
  occupantFrom,
  ownerName,
  ownerEmail,
  sessionEmail,
  registryPeople,
  bookRequestOpen,
  guests,
  pets,
  occupancySaving,
  guestAdding,
  petSaving,
  petsLoadFailed,
  onSaveStatus,
  onAddGuest,
  onUpdateGuest,
  onRemoveGuest,
  onAddPet,
  onRemovePet,
  onReportChange,
  mode = 'full',
}: {
  apartmentNumber: string;
  propertyId: number | null;
  occupancyStatus: OccupancyStatus;
  occupantKind: OccupantKind;
  occupantName: string | null;
  occupantPhone: string | null;
  occupantEmail: string | null;
  occupantUntil: string | null;
  occupantFrom: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  sessionEmail: string | null;
  registryPeople: PropertyRegistryPerson[];
  bookRequestOpen?: boolean;
  guests: OccupancyGuest[];
  pets: ApartmentPet[];
  occupancySaving: boolean;
  guestAdding: boolean;
  petSaving: boolean;
  petsLoadFailed?: boolean;
  onSaveStatus: (payload: OccupancySavePayload) => Promise<void>;
  onAddGuest: (payload: GuestInsertPayload) => Promise<void>;
  onUpdateGuest: (id: number, payload: GuestInsertPayload) => Promise<void>;
  onRemoveGuest: (id: number) => Promise<void>;
  onAddPet: (payload: PetInsertPayload) => Promise<void>;
  onRemovePet: (id: number) => Promise<void>;
  onReportChange: (
    patchOrMessage: Record<string, string> | string,
    message?: string,
  ) => Promise<void>;
  /** Split into apartment tabs: residency vs animals. */
  mode?: 'full' | 'residency' | 'pets';
}) {
  const showResidency = mode !== 'pets';
  const showPets = mode !== 'residency';
  const { t, locale, dateLocale } = useI18n();
  const [draft, setDraft] = useState<OccupancyStatus>(occupancyStatus);
  const [rentedKind, setRentedKind] = useState<OccupantKind>(
    occupantKind === 'owner' ? 'tenant' : occupantKind,
  );
  const [until, setUntil] = useState(occupantUntil ?? '');
  const [untilUnknown, setUntilUnknown] = useState(!occupantUntil);
  const [rentedCheckIn, setRentedCheckIn] = useState(occupantFrom ?? '');
  const [standbyFrom, setStandbyFrom] = useState(occupantFrom ?? '');
  const [details, setDetails] = useState({
    name: occupantName ?? '',
    phone: occupantPhone ?? '',
    email: occupantEmail ?? '',
  });
  const [guestOpen, setGuestOpen] = useState(false);
  const [editingGuestId, setEditingGuestId] = useState<number | null>(null);
  const [petOpen, setPetOpen] = useState(false);
  const [guestForm, setGuestForm] = useState(emptyGuestForm);
  const [petForm, setPetForm] = useState(emptyPetForm);
  const [savedFlash, setSavedFlash] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [guestError, setGuestError] = useState<string | null>(null);
  const [petError, setPetError] = useState<string | null>(null);
  const [pendingGuestId, setPendingGuestId] = useState<number | null>(null);
  const [pendingPetId, setPendingPetId] = useState<number | null>(null);
  const [ownerChangeOpen, setOwnerChangeOpen] = useState(false);
  const [ownerChangeText, setOwnerChangeText] = useState('');
  const [ownerChangeSaving, setOwnerChangeSaving] = useState(false);
  const [ownerChangeError, setOwnerChangeError] = useState<string | null>(null);
  const [modeDialogOpen, setModeDialogOpen] = useState(false);

  useEffect(() => {
    setDraft(occupancyStatus);
    setRentedKind(occupantKind === 'owner' ? 'tenant' : occupantKind);
    setUntil(occupantUntil ?? '');
    setUntilUnknown(!occupantUntil);
    setRentedCheckIn(occupantFrom ?? '');
    setStandbyFrom(occupantFrom ?? '');
    setDetails({
      name: occupantName ?? '',
      phone: occupantPhone ?? '',
      email: occupantEmail ?? '',
    });
    setGuestOpen(false);
    setEditingGuestId(null);
    setGuestForm(emptyGuestForm);
    setPetOpen(false);
    setPetForm(emptyPetForm);
    setModeDialogOpen(false);
  }, [
    occupancyStatus,
    occupantKind,
    occupantName,
    occupantPhone,
    occupantEmail,
    occupantUntil,
    occupantFrom,
    propertyId,
  ]);

  const kindForSave: OccupantKind = draft === 'rented' ? rentedKind : 'owner';
  const fromForSave =
    draft === 'rented'
      ? rentedCheckIn || null
      : draft === 'standby' && !untilUnknown
        ? standbyFrom || null
        : null;
  const untilForSave =
    draft === 'standby' ? (untilUnknown ? null : until || null) : draft === 'rented' ? until || null : null;

  const peopleCount = guests.length;
  const displayedOwners = displayedPropertyOwners(
    { owner_name: ownerName, owner_email: ownerEmail },
    registryPeople,
  );
  const primaryOwnerName =
    sessionOwnerDisplayName(registryPeople, sessionEmail) ??
    displayedOwners.find((o) => o.name)?.name ??
    null;
  const ownerNameMissing = displayedOwners.every((o) => !o.name);
  const summaryPeople =
    occupancyStatus === 'owner'
      ? peopleCount === 0
        ? t('account.occLiveAlone')
        : t('account.occYouPlusN', { n: String(peopleCount) })
      : occupancyStatus === 'rented'
        ? t('account.occResidentsN', { n: String(1 + peopleCount) })
        : peopleCount > 0
          ? t('account.occResidentsN', { n: String(peopleCount) })
          : null;
  const rentedPrimaryName = (occupantName ?? '').trim();
  const savedPeriodLabel = formatOccupancyPeriod({
    from: occupantFrom,
    until: occupantUntil,
    formatDate: (iso) => formatOwnerDate(iso, dateLocale),
    openEndedLabel: t('account.occUntilUnknown'),
  });

  function fmtDate(raw: string | null | undefined) {
    if (!raw) return null;
    const formatted = formatOwnerDate(raw, dateLocale);
    return formatted === '—' ? null : formatted;
  }

  function stayLabel(g: OccupancyGuest) {
    if (g.is_permanent !== false) return t('account.occPermanent');
    const from = fmtDate(g.check_in);
    const to = fmtDate(g.check_out);
    if (from && to) return t('account.occStayFromTo', { from, to });
    if (from) return `${t('account.checkIn')}: ${from}`;
    if (to) return `${t('account.checkOut')}: ${to}`;
    return t('account.occUntilUnknown');
  }

  function flash() {
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 2200);
  }

  async function submitOwnerChange(e: React.FormEvent) {
    e.preventDefault();
    const msg = ownerChangeText.trim();
    if (msg.length < 8) {
      setOwnerChangeError(t('book.changeTooShort'));
      return;
    }
    setOwnerChangeSaving(true);
    setOwnerChangeError(null);
    try {
      await onReportChange(msg);
      setOwnerChangeText('');
      setOwnerChangeOpen(false);
      flash();
    } catch (err: unknown) {
      setOwnerChangeError(ownerVisibleError(err, t('err.save'), t));
    } finally {
      setOwnerChangeSaving(false);
    }
  }

  function residenceErrorMessage(codes: string[]): string | null {
    if (codes.includes('rented_requires_until')) return t('account.occRentedUntilRequired');
    if (codes.includes('rented_requires_from')) return t('account.occRentedFromRequired');
    if (codes.includes('until_requires_from')) return t('account.occUntilRequiresFrom');
    if (codes.includes('effective_from_after_until')) return t('account.occInvalidPeriod');
    if (codes.length > 0) return t('err.status');
    return null;
  }

  function syncDraftFromSaved() {
    setDraft(occupancyStatus);
    setRentedKind(occupantKind === 'owner' ? 'tenant' : occupantKind);
    setUntil(occupantUntil ?? '');
    setUntilUnknown(!occupantUntil);
    setRentedCheckIn(occupantFrom ?? '');
    setStandbyFrom(occupantFrom ?? '');
    setDetails({
      name: occupantName ?? '',
      phone: occupantPhone ?? '',
      email: occupantEmail ?? '',
    });
  }

  function openModeDialog(next: OccupancyStatus) {
    setStatusError(null);
    setDraft(next);
    if (next === 'rented') {
      if (occupancyStatus === 'rented') {
        setRentedKind(occupantKind === 'owner' ? 'tenant' : occupantKind);
        setDetails({
          name: occupantName ?? '',
          phone: occupantPhone ?? '',
          email: occupantEmail ?? '',
        });
        setRentedCheckIn(occupantFrom ?? '');
        setUntil(occupantUntil ?? '');
        setUntilUnknown(false);
      } else {
        setRentedKind('tenant');
        setDetails({ name: '', phone: '', email: '' });
        setRentedCheckIn('');
        setUntil('');
        setUntilUnknown(false);
      }
    } else if (next === 'standby') {
      if (occupancyStatus === 'standby') {
        setStandbyFrom(occupantFrom ?? '');
        setUntil(occupantUntil ?? '');
        setUntilUnknown(!occupantUntil);
      } else {
        setStandbyFrom('');
        setUntil('');
        setUntilUnknown(true);
      }
    }
    setModeDialogOpen(true);
  }

  function closeModeDialog() {
    setModeDialogOpen(false);
    setStatusError(null);
    syncDraftFromSaved();
  }

  async function saveStatus() {
    setStatusError(null);
    const coherence = validateResidenceSave({
      occupancy_status: draft,
      occupant_from: fromForSave,
      occupant_until: untilForSave,
    });
    const msg = residenceErrorMessage(coherence);
    if (msg) {
      setStatusError(msg);
      return;
    }
    try {
      await onSaveStatus({
        occupancy_status: draft,
        occupant_kind: kindForSave,
        // Clear tenant contact when leaving «rented» so admin sees the real mode, not stale tenant data.
        occupant_name: draft === 'rented' ? details.name.trim() || null : null,
        occupant_phone: draft === 'rented' ? details.phone.trim() || null : null,
        occupant_email: draft === 'rented' ? details.email.trim() || null : null,
        occupant_from: fromForSave,
        occupant_until: untilForSave,
      });
      setModeDialogOpen(false);
      flash();
    } catch (err) {
      setStatusError(ownerVisibleError(err, t('err.status'), t));
    }
  }

  function payloadFromForm(): GuestInsertPayload {
    return {
      first_name: guestForm.first_name.trim(),
      last_name: guestForm.last_name.trim(),
      birth_year: guestForm.birth_year ? Number(guestForm.birth_year) : null,
      is_child: guestForm.is_child,
      is_permanent: guestForm.is_permanent,
      check_in: guestForm.check_in || null,
      check_out: guestForm.is_permanent ? null : guestForm.check_out || null,
    };
  }

  async function submitGuest(e: React.FormEvent) {
    e.preventDefault();
    setGuestError(null);
    try {
      const payload = payloadFromForm();
      if (
        !payload.is_permanent &&
        payload.check_in &&
        payload.check_out &&
        payload.check_out < payload.check_in
      ) {
        setGuestError(t('account.guestCheckoutBeforeCheckin'));
        return;
      }
      if (editingGuestId != null) {
        await onUpdateGuest(editingGuestId, payload);
      } else {
        await onAddGuest(payload);
      }
      closeGuestDialog();
      flash();
    } catch (err) {
      setGuestError(
        ownerVisibleError(err, editingGuestId != null ? t('err.updateGuest') : t('err.addGuest'), t),
      );
    }
  }

  function openGuestDialog(g?: OccupancyGuest) {
    setGuestError(null);
    setPendingGuestId(null);
    if (g) {
      setEditingGuestId(g.id);
      setGuestForm({
        first_name: g.first_name,
        last_name: g.last_name,
        birth_year: g.birth_year != null ? String(g.birth_year) : '',
        is_child: g.is_child,
        is_permanent: g.is_permanent !== false,
        check_in: g.check_in ? String(g.check_in).slice(0, 10) : '',
        check_out: g.check_out ? String(g.check_out).slice(0, 10) : '',
      });
    } else {
      setEditingGuestId(null);
      setGuestForm({ ...emptyGuestForm, check_in: rentedCheckIn });
    }
    setGuestOpen(true);
  }

  function closeGuestDialog() {
    setGuestOpen(false);
    setEditingGuestId(null);
    setGuestForm(emptyGuestForm);
    setGuestError(null);
  }

  function beginEdit(g: OccupancyGuest) {
    openGuestDialog(g);
  }

  function openPetDialog() {
    setPetError(null);
    setPendingPetId(null);
    setPetForm(emptyPetForm);
    setPetOpen(true);
  }

  function closePetDialog() {
    setPetOpen(false);
    setPetForm(emptyPetForm);
    setPetError(null);
  }

  async function submitPet(e: React.FormEvent) {
    e.preventDefault();
    setPetError(null);
    try {
      await onAddPet({
        species: petForm.species,
        name: petForm.name.trim() || null,
        chip_no: petForm.chip_no.trim() || null,
        passport_no: petForm.passport_no.trim() || null,
        is_taken_to_public_places: petForm.is_taken_to_public_places,
      });
      closePetDialog();
      flash();
    } catch (err) {
      setPetError(ownerVisibleError(err, t('err.save'), t));
    }
  }

  const choices: { id: OccupancyStatus; title: string; hint: string }[] = [
    { id: 'owner', title: t('account.occOwner'), hint: t('account.occOwnerHint') },
    { id: 'standby', title: t('account.occStandby'), hint: t('account.occStandbyHint') },
    { id: 'rented', title: t('account.occRent'), hint: t('account.occRentHint') },
  ];

  const allowAddPeople = occupancyStatus === 'owner' || occupancyStatus === 'rented';
  const showPeople = occupancyStatus === 'owner' || occupancyStatus === 'rented' || guests.length > 0;
  const peopleTitle =
    occupancyStatus === 'owner'
      ? t('account.occLivingWithYou')
      : occupancyStatus === 'rented'
        ? t('account.occOtherResidents')
        : t('account.guests');
  const modeDialogTitle =
    draft === 'standby'
      ? t('account.occStandby')
      : draft === 'rented'
        ? t('account.occRent')
        : t('account.occOwner');

  return (
    <div className="space-y-4">
      {showResidency ? (
      <>
      <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">{t('account.occTitle')}</p>
        <p className="mt-1 text-lg font-semibold text-foreground">
          {occupancyStatus === 'owner'
            ? `${primaryOwnerName || t('account.occOwnerNameMissing')} · ${t('book.owner')}`
            : occupancyStatus === 'rented'
              ? `${rentedPrimaryName || t('account.occNowRented')} · ${t('account.occRent')}`
              : t('account.occNowStandby')}
        </p>
        {summaryPeople ? <p className="mt-1 text-sm text-secondary">{summaryPeople}</p> : null}
        {savedPeriodLabel ? (
          <p className="mt-1 text-sm text-secondary">
            {t('account.stayPeriod')}: {savedPeriodLabel}
          </p>
        ) : null}
        <p className="mt-1 text-sm text-secondary">{t('account.occLead', { n: apartmentNumber })}</p>
        {savedFlash ? <p className="mt-2 text-sm text-success">✓ {t('account.occSaved')}</p> : null}
      </section>

      <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
        <div className="grid gap-2 sm:grid-cols-3">
          {choices.map((choice) => {
            const active = occupancyStatus === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                onClick={() => openModeDialog(choice.id)}
                className={`rounded-xl border px-3 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                  active ? 'border-accent bg-accent-bg' : 'border-border bg-background hover:bg-hover'
                }`}
                data-testid={`occupancy-mode-${choice.id}`}
              >
                <p className="text-sm font-medium text-foreground">{choice.title}</p>
                <p className="mt-1 text-xs text-muted">{choice.hint}</p>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted">{t('account.occModePickHint')}</p>
      </section>

      {modeDialogOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgba(20,25,30,0.36)] p-3 sm:items-center"
          role="presentation"
          onClick={closeModeDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="occupancy-mode-dialog-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-xl md:p-5"
            onClick={(e) => e.stopPropagation()}
            data-testid="occupancy-mode-dialog"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
                  {t('account.occTitle')}
                </p>
                <h3 id="occupancy-mode-dialog-title" className="mt-1 text-lg font-semibold text-foreground">
                  {modeDialogTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeModeDialog}
                className="rounded-lg border border-border px-2.5 py-1.5 text-sm text-secondary hover:bg-hover"
                aria-label={t('common.cancel')}
              >
                ×
              </button>
            </div>

            {draft === 'owner' ? (
              <p className="mt-3 text-sm text-secondary">{t('account.occModeOwnerConfirm')}</p>
            ) : null}

            {draft === 'standby' ? (
              <div className="mt-4 space-y-3">
                <p className="text-sm font-medium text-foreground">{t('account.occStandbyDates')}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {!untilUnknown ? (
                    <label className="text-sm text-secondary">
                      {t('account.checkIn')}
                      <AppDateInput
                        className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                        value={standbyFrom}
                        onChange={(iso) => setStandbyFrom(iso)}
                      />
                    </label>
                  ) : null}
                  <label className="text-sm text-secondary">
                    {t('account.occUntil')}
                    <AppDateInput
                      disabled={untilUnknown}
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-50"
                      value={until}
                      onChange={(iso) => setUntil(iso)}
                    />
                  </label>
                  <label className="flex items-center gap-2 text-sm text-secondary sm:col-span-2">
                    <input
                      type="checkbox"
                      className="accent-accent"
                      checked={untilUnknown}
                      onChange={(e) => {
                        setUntilUnknown(e.target.checked);
                        if (e.target.checked) setUntil('');
                      }}
                    />
                    {t('account.occUntilUnknown')}
                  </label>
                </div>
              </div>
            ) : null}

            {draft === 'rented' ? (
              <div className="mt-4 space-y-3">
                <p className="text-sm text-secondary">{t('account.occModeRentedHint')}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(['tenant', 'user'] as OccupantKind[]).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setRentedKind(kind)}
                      className={`rounded-xl border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        rentedKind === kind
                          ? 'border-accent bg-accent-bg font-medium'
                          : 'border-border bg-background'
                      }`}
                    >
                      {labelOccupantKind(kind, t)}
                    </button>
                  ))}
                </div>
                <OwnerField label={t('registry.occupantName')}>
                  <input
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                    value={details.name}
                    onChange={(e) => setDetails({ ...details, name: e.target.value })}
                    data-testid="occupancy-rented-name"
                  />
                </OwnerField>
                <OwnerField label={t('registry.occupantPhone')}>
                  <input
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                    value={details.phone}
                    onChange={(e) => setDetails({ ...details, phone: e.target.value })}
                  />
                </OwnerField>
                <OwnerField label={t('registry.occupantEmail')}>
                  <input
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                    type="email"
                    value={details.email}
                    onChange={(e) => setDetails({ ...details, email: e.target.value })}
                  />
                </OwnerField>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-sm text-secondary">
                    {t('account.checkIn')}
                    <AppDateInput
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                      value={rentedCheckIn}
                      onChange={(iso) => setRentedCheckIn(iso)}
                      data-testid="occupancy-rented-from"
                    />
                  </label>
                  <label className="text-sm text-secondary">
                    {t('account.checkOut')}
                    <AppDateInput
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                      value={until}
                      onChange={(iso) => setUntil(iso)}
                      data-testid="occupancy-rented-until"
                    />
                  </label>
                </div>
              </div>
            ) : null}

            {statusError ? <p className="mt-3 text-sm text-danger">{statusError}</p> : null}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closeModeDialog}
                className="rounded-xl border border-border px-4 py-2 text-sm text-secondary hover:bg-hover"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={occupancySaving}
                onClick={() => void saveStatus()}
                className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                data-testid="occupancy-mode-save"
              >
                {occupancySaving ? t('common.saving') : t('account.occSaveChanges')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {occupancyStatus === 'owner' ? (
        <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
              {t('account.occWhoLives')}
            </p>
            {allowAddPeople ? (
              <button
                type="button"
                onClick={() => openGuestDialog()}
                className="ml-auto shrink-0 rounded-full border border-border px-3 py-1.5 text-sm text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                data-testid="occupancy-add-resident"
              >
                {t('account.occAddResidentPlus')}
              </button>
            ) : null}
          </div>
          <div className="mt-3 grid gap-2">
            {displayedOwners.map((o) => {
              const share = formatOwnershipSharePercent(o.ownershipSharePercent, locale);
              const ideals = formatIdealPartsPercent(o.idealPartsPercent, locale);
              return (
                <article key={o.key} className="rounded-xl border border-border bg-background px-3 py-3">
                  <p className="text-sm font-medium text-foreground">
                    {o.name || t('account.occOwnerNameMissing')}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">{t('book.owner')}</p>
                  {share != null || ideals != null ? (
                    <p className="mt-0.5 text-xs text-secondary">
                      {share != null ? `${t('book.ownershipShare')}: ${share} %` : null}
                      {share != null && ideals != null ? ' · ' : null}
                      {ideals != null ? `${t('book.ownerIdealParts')}: ${ideals} %` : null}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
          {ownerNameMissing ? (
            <div className="mt-3">
              {bookRequestOpen ? (
                <p className="text-sm text-warning">{t('book.changePending')}</p>
              ) : (
                <button
                  type="button"
                  onClick={() => setOwnerChangeOpen((v) => !v)}
                  className="text-sm text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  {t('book.reportChange')} →
                </button>
              )}
              {ownerChangeOpen && !bookRequestOpen ? (
                <form onSubmit={submitOwnerChange} className="mt-3 grid gap-2">
                  <textarea
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
                    rows={3}
                    placeholder={t('book.changePlaceholder')}
                    value={ownerChangeText}
                    onChange={(e) => setOwnerChangeText(e.target.value)}
                  />
                  {ownerChangeError ? <p className="text-sm text-danger">{ownerChangeError}</p> : null}
                  <button
                    type="submit"
                    disabled={ownerChangeSaving}
                    className="w-fit rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {ownerChangeSaving ? t('common.saving') : t('book.submitChange')}
                  </button>
                </form>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {occupancyStatus === 'rented' && rentedPrimaryName ? (
        <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
              {t('account.occWhoLives')}
            </p>
            {allowAddPeople ? (
              <button
                type="button"
                onClick={() => openGuestDialog()}
                className="ml-auto shrink-0 rounded-full border border-border px-3 py-1.5 text-sm text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                data-testid="occupancy-add-resident"
              >
                {t('account.occAddResidentPlus')}
              </button>
            ) : null}
          </div>
          <article className="mt-3 rounded-xl border border-border bg-background px-3 py-3">
            <p className="text-sm font-medium text-foreground">{rentedPrimaryName}</p>
            <p className="mt-0.5 text-xs text-muted">{labelOccupantKind(occupantKind === 'owner' ? 'tenant' : occupantKind, t)}</p>
            {occupantEmail ? <p className="mt-0.5 text-xs text-secondary">{occupantEmail}</p> : null}
          </article>
        </section>
      ) : null}

      {guestOpen && allowAddPeople ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgba(20,25,30,0.36)] p-3 sm:items-center"
          role="presentation"
          onClick={closeGuestDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="occupancy-guest-dialog-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-xl md:p-5"
            onClick={(e) => e.stopPropagation()}
            data-testid="occupancy-guest-dialog"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
                  {t('account.occWhoLives')}
                </p>
                <h3 id="occupancy-guest-dialog-title" className="mt-1 text-lg font-semibold text-foreground">
                  {editingGuestId != null ? t('account.occEdit') : t('account.occAddResidentPlus')}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeGuestDialog}
                className="rounded-lg border border-border px-2.5 py-1.5 text-sm text-secondary hover:bg-hover"
                aria-label={t('common.cancel')}
              >
                ×
              </button>
            </div>
            <form onSubmit={submitGuest} className="mt-4 grid gap-3">
              <OwnerField label={t('account.firstName')}>
                <input
                  required
                  autoFocus
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={guestForm.first_name}
                  onChange={(e) => setGuestForm({ ...guestForm, first_name: e.target.value })}
                />
              </OwnerField>
              <OwnerField label={t('account.lastName')}>
                <input
                  required
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={guestForm.last_name}
                  onChange={(e) => setGuestForm({ ...guestForm, last_name: e.target.value })}
                />
              </OwnerField>
              <OwnerField label={t('account.birthYear')}>
                <input
                  type="number"
                  min="1900"
                  max={new Date().getFullYear()}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={guestForm.birth_year}
                  onChange={(e) => setGuestForm({ ...guestForm, birth_year: e.target.value })}
                />
              </OwnerField>
              <label className="flex items-center gap-2 text-sm text-secondary">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={guestForm.is_child}
                  onChange={(e) => setGuestForm({ ...guestForm, is_child: e.target.checked })}
                />
                {t('account.child')}
              </label>
              <label className="flex items-center gap-2 text-sm text-secondary">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={guestForm.is_permanent}
                  onChange={(e) => setGuestForm({ ...guestForm, is_permanent: e.target.checked })}
                />
                {t('account.occPermanent')}
              </label>
              <label className="text-sm text-secondary">
                {t('account.checkIn')}
                <AppDateInput
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={guestForm.check_in}
                  onChange={(iso) => setGuestForm({ ...guestForm, check_in: iso })}
                />
              </label>
              {!guestForm.is_permanent ? (
                <label className="text-sm text-secondary">
                  {t('account.checkOut')}
                  <AppDateInput
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                    value={guestForm.check_out}
                    onChange={(iso) => setGuestForm({ ...guestForm, check_out: iso })}
                  />
                </label>
              ) : null}
              {guestError ? <p className="text-sm text-danger">{guestError}</p> : null}
              <div className="mt-1 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={closeGuestDialog}
                  className="rounded-xl border border-border px-4 py-2 text-sm text-secondary hover:bg-hover"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={guestAdding}
                  className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {guestAdding
                    ? t('common.saving')
                    : editingGuestId != null
                      ? t('common.save')
                      : t('account.occAddResidentPlus')}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {showPeople ? (
        <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-foreground">
              {peopleTitle}
              {guests.length > 0 ? ` · ${guests.length}` : ''}
            </h3>
            {/* Add button lives on «Кто проживает» when that card is shown; fallback here otherwise. */}
            {allowAddPeople &&
            !(occupancyStatus === 'owner' || (occupancyStatus === 'rented' && rentedPrimaryName)) ? (
              <button
                type="button"
                onClick={() => openGuestDialog()}
                className="ml-auto shrink-0 rounded-full border border-border px-3 py-1.5 text-sm text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                data-testid="occupancy-add-resident"
              >
                {t('account.occAddResidentPlus')}
              </button>
            ) : null}
          </div>
          {guests.length === 0 ? (
            <p className="mt-2 text-sm text-secondary">
              {occupancyStatus === 'owner' ? t('account.occLiveAlone') : t('account.guestsEmpty')}
            </p>
          ) : null}
          {guestError && !guestOpen ? <p className="mt-2 text-sm text-danger">{guestError}</p> : null}
          {guests.length > 0 ? (
            <div className="mt-3 grid gap-2">
              {guests.map((g) => (
                <article key={g.id} className="rounded-xl border border-border bg-background px-3 py-3">
                  <p className="text-sm font-medium text-foreground">
                    {g.first_name} {g.last_name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {g.is_child
                      ? `${t('account.child')} · ${t('account.occHouseholdMember')}`
                      : t('account.occHouseholdMember')}
                  </p>
                  <p className="mt-0.5 text-xs text-secondary">{stayLabel(g)}</p>
                  <div className="mt-2 flex flex-wrap gap-3">
                    {allowAddPeople ? (
                      <button
                        type="button"
                        onClick={() => beginEdit(g)}
                        className="text-xs text-accent hover:underline"
                      >
                        {t('account.occEdit')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setPendingGuestId(g.id)}
                      className="text-xs text-danger hover:underline"
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                  {pendingGuestId === g.id ? (
                    <ConfirmBar
                      text={t('confirm.removeGuestNamed', { n: `${g.first_name} ${g.last_name}` })}
                      onNo={() => setPendingGuestId(null)}
                      onYes={() => {
                        void onRemoveGuest(g.id)
                          .then(() => {
                            setPendingGuestId(null);
                            if (editingGuestId === g.id) {
                              closeGuestDialog();
                            }
                          })
                          .catch((err) =>
                            setGuestError(ownerVisibleError(err, t('err.removeGuest'), t)),
                          );
                      }}
                    />
                  ) : null}
                </article>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
      </>
      ) : null}

      {showPets ? (
      <section className="rounded-xl border border-border bg-surface p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">{t('registry.petsTitle')}</h3>
          <button
            type="button"
            onClick={() => openPetDialog()}
            className="ml-auto shrink-0 rounded-full border border-border px-3 py-1.5 text-sm text-secondary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            data-testid="occupancy-add-pet"
          >
            {t('account.addPetPlus')}
          </button>
        </div>
        {petsLoadFailed ? <p className="mt-2 text-sm text-danger">{t('account.petsLoadFail')}</p> : null}
        {pets.length === 0 ? <p className="mt-2 text-sm text-secondary">{t('account.petsEmpty')}</p> : null}
        {petError && !petOpen ? <p className="mt-2 text-sm text-danger">{petError}</p> : null}
        {pets.length > 0 ? (
          <div className="mt-3 grid gap-2">
            {pets.map((pet) => (
              <article key={pet.id} className="rounded-xl border border-border bg-background px-3 py-3 text-sm">
                <p className="font-medium text-foreground">
                  {pet.species === 'dog'
                    ? t('registry.dog')
                    : pet.species === 'cat'
                      ? t('registry.cat')
                      : t('registry.otherPet')}
                  {pet.name ? ` · ${pet.name}` : ''}
                </p>
                {pet.chip_no ? (
                  <p className="mt-0.5 text-xs text-muted">
                    {t('registry.chip')}: {pet.chip_no}
                  </p>
                ) : null}
                {pet.passport_no ? (
                  <p className="mt-0.5 text-xs text-muted">
                    {t('book.vetPassport')}: {pet.passport_no}
                  </p>
                ) : null}
                <p className="mt-0.5 text-xs text-muted">
                  {pet.is_taken_to_public_places ? t('book.takenPublicYes') : t('book.takenPublicNo')}
                </p>
                <button
                  type="button"
                  onClick={() => setPendingPetId(pet.id)}
                  className="mt-2 text-xs text-danger hover:underline"
                >
                  {t('common.delete')}
                </button>
                {pendingPetId === pet.id ? (
                  <ConfirmBar
                    text={t('confirm.removePetNamed', { n: pet.name || t('book.unnamedAnimal') })}
                    onNo={() => setPendingPetId(null)}
                    onYes={() => {
                      void onRemovePet(pet.id)
                        .then(() => setPendingPetId(null))
                        .catch((err) => setPetError(ownerVisibleError(err, t('err.delete'), t)));
                    }}
                  />
                ) : null}
              </article>
            ))}
          </div>
        ) : null}
      </section>
      ) : null}

      {petOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgba(20,25,30,0.36)] p-3 sm:items-center"
          role="presentation"
          onClick={closePetDialog}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="occupancy-pet-dialog-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-xl md:p-5"
            onClick={(e) => e.stopPropagation()}
            data-testid="occupancy-pet-dialog"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-muted">
                  {t('registry.petsTitle')}
                </p>
                <h3 id="occupancy-pet-dialog-title" className="mt-1 text-lg font-semibold text-foreground">
                  {t('account.addPetPlus')}
                </h3>
              </div>
              <button
                type="button"
                onClick={closePetDialog}
                className="rounded-lg border border-border px-2.5 py-1.5 text-sm text-secondary hover:bg-hover"
                aria-label={t('common.cancel')}
              >
                ×
              </button>
            </div>
            <form onSubmit={submitPet} className="mt-4 grid gap-3">
              <OwnerField label={t('registry.petsTitle')}>
                <select
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={petForm.species}
                  onChange={(e) => setPetForm({ ...petForm, species: e.target.value })}
                >
                  <option value="dog">{t('registry.dog')}</option>
                  <option value="cat">{t('registry.cat')}</option>
                  <option value="other">{t('registry.otherPet')}</option>
                </select>
              </OwnerField>
              <OwnerField label={t('registry.petName')}>
                <input
                  autoFocus
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={petForm.name}
                  onChange={(e) => setPetForm({ ...petForm, name: e.target.value })}
                />
              </OwnerField>
              <OwnerField label={t('registry.chip')}>
                <input
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={petForm.chip_no}
                  onChange={(e) => setPetForm({ ...petForm, chip_no: e.target.value })}
                />
              </OwnerField>
              <OwnerField label={t('book.vetPassport')}>
                <input
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  value={petForm.passport_no}
                  onChange={(e) => setPetForm({ ...petForm, passport_no: e.target.value })}
                />
              </OwnerField>
              <label className="flex items-center gap-2 text-sm text-secondary">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={petForm.is_taken_to_public_places}
                  onChange={(e) => setPetForm({ ...petForm, is_taken_to_public_places: e.target.checked })}
                />
                {t('book.takenPublicYes')}
              </label>
              {petError ? <p className="text-sm text-danger">{petError}</p> : null}
              <div className="mt-1 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={closePetDialog}
                  className="rounded-xl border border-border px-4 py-2 text-sm text-secondary hover:bg-hover"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={petSaving}
                  className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {petSaving ? t('common.saving') : t('registry.addPet')}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

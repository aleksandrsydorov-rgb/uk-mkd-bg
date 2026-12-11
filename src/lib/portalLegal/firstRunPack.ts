import type { SupabaseClient } from '@supabase/supabase-js';
import { legalAdminCall } from '@/lib/portalLegal/adminClient';
import {
  FIRST_RUN_LEGAL_KINDS,
  firstRunLegalTemplate,
  type FirstRunLegalKind,
  type LegalLocale,
} from '@/lib/portalLegal/firstRunTemplates';
import {
  applyOperatorContactsToLegalBody,
  formatOperatorImprintBody,
  parsePublicOperatorFacts,
} from '@/lib/portalLegal/operatorFacts';

export type LegalPackKindStatus = {
  kind: FirstRunLegalKind;
  visitorRevisionId: string | null;
  published: boolean;
  draftId: string | null;
  hasBgText: boolean;
  ready: boolean;
};

export type LegalPackStatus = {
  today: string;
  kinds: LegalPackKindStatus[];
  allPublished: boolean;
};

type RevisionRow = {
  id: string;
  status: string;
  visitor_current?: boolean;
  title?: string | null;
};

type KindBlock = {
  document_kind: string;
  visitor_revision_id: string | null;
  revisions: RevisionRow[];
};

type Catalog = { today: string; kinds: KindBlock[] };

type TextRow = { locale: string; title: string; body: string };
type RevisionDetail = {
  id: string;
  document_kind: string;
  status: string;
  texts: TextRow[];
};

const LOCALES: LegalLocale[] = ['bg', 'ru', 'en'];

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function loadLegalPackStatus(supabase: SupabaseClient): Promise<
  { ok: true; status: LegalPackStatus } | { ok: false; message: string }
> {
  const result = await legalAdminCall(supabase, 'portal_legal_admin_catalog', {});
  if (!result.ok) return { ok: false, message: result.message };
  const catalog = result.data as Catalog;
  const kinds: LegalPackKindStatus[] = FIRST_RUN_LEGAL_KINDS.map((kind) => {
    const block = catalog.kinds.find((row) => row.document_kind === kind);
    const published = Boolean(block?.visitor_revision_id);
    const draft = block?.revisions.find((row) => row.status === 'draft') ?? null;
    return {
      kind,
      visitorRevisionId: block?.visitor_revision_id ?? null,
      published,
      draftId: draft?.id ?? null,
      hasBgText: false,
      ready: published,
    };
  });
  return {
    ok: true,
    status: {
      today: catalog.today || todayIso(),
      kinds,
      allPublished: kinds.every((row) => row.published),
    },
  };
}

async function ensureDraft(
  supabase: SupabaseClient,
  kind: FirstRunLegalKind,
  effective: string,
  existingDraftId: string | null,
  visitorRevisionId: string | null,
): Promise<{ ok: true; draftId: string } | { ok: false; message: string }> {
  if (existingDraftId) return { ok: true, draftId: existingDraftId };
  const created = await legalAdminCall(supabase, 'portal_legal_admin_create_draft', {
    p_kind: kind,
    p_effective: effective,
    p_from_revision: visitorRevisionId,
  });
  if (!created.ok) return { ok: false, message: created.message };
  return { ok: true, draftId: String(created.data) };
}

/** Fill empty draft locales from the mandatory first-run starter pack. */
export async function fillLegalDraftFromTemplates(
  supabase: SupabaseClient,
  draftId: string,
  options?: { locales?: readonly LegalLocale[] },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const detailResult = await legalAdminCall(supabase, 'portal_legal_admin_revision', {
    p_revision_id: draftId,
  });
  if (!detailResult.ok || !detailResult.data) {
    return { ok: false, message: detailResult.ok ? 'portal_legal_not_found' : detailResult.message };
  }
  const detail = detailResult.data as RevisionDetail;
  const kind = detail.document_kind as FirstRunLegalKind;
  if (!FIRST_RUN_LEGAL_KINDS.includes(kind)) return { ok: true };
  const { data: factsRaw } = await supabase.rpc('public_portal_operator_facts');
  const facts = parsePublicOperatorFacts(factsRaw);
  const locales = options?.locales ?? LOCALES;

  for (const locale of locales) {
    const template = firstRunLegalTemplate(kind, locale);
    const existingText = detail.texts.find((row) => row.locale === locale);

    // Operator page: always rebuild BG/RU/EN imprint from the complex card.
    if (kind === 'operator_contacts') {
      const body = formatOperatorImprintBody(facts, locale);
      if (!body.trim()) continue;
      if (existingText?.body === body && existingText.title === template.title) continue;
      const saved = await legalAdminCall(supabase, 'portal_legal_admin_save_text', {
        p_revision_id: draftId,
        p_locale: locale,
        p_title: template.title,
        p_body: body,
      });
      if (!saved.ok) return { ok: false, message: saved.message };
      continue;
    }

    if (existingText?.body.trim()) {
      const enriched = applyOperatorContactsToLegalBody(existingText.body, locale, facts);
      if (enriched === existingText.body) continue;
      const saved = await legalAdminCall(supabase, 'portal_legal_admin_save_text', {
        p_revision_id: draftId,
        p_locale: locale,
        p_title: existingText.title || template.title,
        p_body: enriched,
      });
      if (!saved.ok) return { ok: false, message: saved.message };
      continue;
    }
    if (!template.body.trim()) continue;
    const body = applyOperatorContactsToLegalBody(template.body, locale, facts);
    const saved = await legalAdminCall(supabase, 'portal_legal_admin_save_text', {
      p_revision_id: draftId,
      p_locale: locale,
      p_title: template.title,
      p_body: body,
    });
    if (!saved.ok) return { ok: false, message: saved.message };
  }
  return { ok: true };
}

/** Fill any missing locales (BG/RU/EN) from templates — same path for cookies and house_rules. */
export async function ensureLegalWorkingTranslations(
  supabase: SupabaseClient,
  draftId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  return fillLegalDraftFromTemplates(supabase, draftId);
}

/** Create drafts (from previous published when present) and fill missing locale texts from templates. */
export async function prepareLegalPackDrafts(
  supabase: SupabaseClient,
  status: LegalPackStatus,
): Promise<{ ok: true; status: LegalPackStatus } | { ok: false; message: string }> {
  const effective = status.today || todayIso();
  for (const row of status.kinds) {
    if (row.published && !row.draftId) continue;
    const draft = await ensureDraft(
      supabase,
      row.kind,
      effective,
      row.draftId,
      row.visitorRevisionId,
    );
    if (!draft.ok) return draft;
    const filled = await fillLegalDraftFromTemplates(supabase, draft.draftId);
    if (!filled.ok) return filled;
  }
  return loadLegalPackStatus(supabase);
}

/** Publish every kind that is not yet visitor-current (same path as cookies for house_rules). */
export async function publishLegalPack(
  supabase: SupabaseClient,
  status: LegalPackStatus,
): Promise<{ ok: true; status: LegalPackStatus } | { ok: false; message: string }> {
  const prepared = await prepareLegalPackDrafts(supabase, status);
  if (!prepared.ok) return prepared;
  const next = prepared.status;

  for (const row of next.kinds) {
    if (row.published) continue;
    let draftId = row.draftId;
    if (!draftId) {
      const ensured = await ensureDraft(
        supabase,
        row.kind,
        next.today || todayIso(),
        null,
        row.visitorRevisionId,
      );
      if (!ensured.ok) return ensured;
      draftId = ensured.draftId;
      const filled = await fillLegalDraftFromTemplates(supabase, draftId);
      if (!filled.ok) return filled;
    }

    const translations = await ensureLegalWorkingTranslations(supabase, draftId);
    if (!translations.ok) return translations;

    const published = await legalAdminCall(supabase, 'portal_legal_admin_publish', {
      p_revision_id: draftId,
      p_acceptance_required: row.kind === 'portal_terms',
      p_offer_acknowledgement: row.kind === 'privacy',
      p_approval_ref: null,
      p_approval_date: null,
    });
    if (!published.ok) return { ok: false, message: published.message };
  }

  return loadLegalPackStatus(supabase);
}

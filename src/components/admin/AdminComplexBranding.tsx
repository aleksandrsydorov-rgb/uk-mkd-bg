'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { AppFilePicker, formatAcceptHint } from '@/components/ui/AppFilePicker';
import { toUserFacingMessage } from '@/lib/userFacingError';
import {
  COMPLEX_BRANDING_BUCKET,
  complexLogoStoragePath,
  fetchComplexBranding,
  resolveComplexLogoHref,
  DEFAULT_COMPLEX_MARK,
} from '@/lib/complexBranding';
import {
  messageForUploadError,
  privateUploadRejectReason,
  uploadPrivateFile,
} from '@/lib/privateMedia';
import { useComplexBranding } from '@/components/ComplexBrandingProvider';
import {
  AdminPrimaryButton,
  AdminSecondaryButton,
  adminCardClass,
} from '@/components/admin/AdminUi';

const LOGO_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

export function AdminComplexBranding({
  supabase,
  t,
  canEdit,
}: {
  supabase: SupabaseClient<Database>;
  t: (key: string, vars?: Record<string, string>) => string;
  canEdit: boolean;
}) {
  const branding = useComplexBranding();
  const [previewHref, setPreviewHref] = useState(DEFAULT_COMPLEX_MARK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);

  const syncPreview = useCallback(async () => {
    try {
      const snap = await fetchComplexBranding(supabase);
      const href = await resolveComplexLogoHref(supabase, snap.logoPath);
      setPreviewHref(href);
    } catch {
      setPreviewHref(DEFAULT_COMPLEX_MARK);
    }
  }, [supabase]);

  useEffect(() => {
    void syncPreview();
  }, [syncPreview, branding.logoPath]);

  async function onUpload() {
    if (!canEdit || !file) return;
    const rejected = privateUploadRejectReason(COMPLEX_BRANDING_BUCKET, file);
    if (rejected === 'size') {
      setError(t('err.uploadSize'));
      return;
    }
    if (rejected === 'type') {
      setError(t('err.uploadType'));
      return;
    }
    setBusy(true);
    setError(null);
    setNote(null);
    const path = complexLogoStoragePath(file.name);
    try {
      await uploadPrivateFile(supabase, COMPLEX_BRANDING_BUCKET, path, file);
      const { error: rpcErr } = await supabase.rpc('admin_set_complex_logo', { p_path: path });
      if (rpcErr) {
        await supabase.storage.from(COMPLEX_BRANDING_BUCKET).remove([path]);
        throw rpcErr;
      }
      setFile(null);
      setNote(t('admin.settingsComplexLogoSaved'));
      await branding.refresh();
      await syncPreview();
    } catch (err: unknown) {
      const uploadMsg = messageForUploadError(err, t('err.uploadType'), t('err.uploadSize'));
      setError(
        uploadMsg ?? toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onRemoveLogo() {
    if (!canEdit) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const { error: rpcErr } = await supabase.rpc('admin_set_complex_logo', { p_path: null });
      if (rpcErr) throw rpcErr;
      setNote(t('admin.settingsComplexLogoSaved'));
      await branding.refresh();
      await syncPreview();
    } catch (err: unknown) {
      setError(toUserFacingMessage(err, t, { fallback: t('admin.errGeneric') }));
    } finally {
      setBusy(false);
    }
  }

  const displayName = branding.complexName.trim() || '—';

  return (
    <section className={`${adminCardClass} space-y-4 p-4`}>
      <div>
        <h3 className="text-sm font-semibold text-foreground">{t('admin.settingsComplexBrandingTitle')}</h3>
        <p className="mt-1 text-sm text-secondary">{t('admin.settingsComplexBrandingLead')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white px-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewHref}
            alt=""
            className="h-10 w-auto max-w-[140px] object-contain"
          />
        </span>
        <div className="min-w-0 text-sm">
          <p className="font-semibold text-foreground">{displayName}</p>
          <p className="text-xs text-muted">{t('admin.settingsComplexBrandingNameHint')}</p>
        </div>
      </div>
      {canEdit ? (
        <div className="space-y-3 border-t border-border pt-4">
          <AppFilePicker
            accept={LOGO_ACCEPT}
            hint={formatAcceptHint(LOGO_ACCEPT, (key) => t(key))}
            label={t('admin.settingsComplexLogoReplace')}
            files={file ? [file] : []}
            onChange={(files) => setFile(files[0] ?? null)}
            disabled={busy}
          />
          <div className="flex flex-wrap gap-2">
            <AdminPrimaryButton
              type="button"
              disabled={busy || !file}
              onClick={() => void onUpload()}
            >
              {busy ? t('common.saving') : t('common.save')}
            </AdminPrimaryButton>
            {branding.hasCustomLogo ? (
              <AdminSecondaryButton type="button" disabled={busy} onClick={() => void onRemoveLogo()}>
                {t('admin.settingsComplexLogoRemove')}
              </AdminSecondaryButton>
            ) : null}
          </div>
        </div>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {note ? <p className="text-sm text-success">{note}</p> : null}
    </section>
  );
}
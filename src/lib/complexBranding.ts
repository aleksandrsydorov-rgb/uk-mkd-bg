import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { storageExtension } from '@/lib/privateMedia';

export const COMPLEX_BRANDING_BUCKET = 'complex-branding';
/** Neutral product mark for complexes without a custom logo (not Amadeus-specific). */
export const DEFAULT_COMPLEX_MARK = '/brand/dom-control-mark.svg';

export type ComplexBrandingRpc = {
  complex_name?: string;
  logo_path?: string | null;
  has_custom_logo?: boolean;
};

export type ComplexBrandingSnapshot = {
  complexName: string;
  logoPath: string | null;
  hasCustomLogo: boolean;
};

export function parseComplexBrandingRpc(data: unknown): ComplexBrandingSnapshot {
  const row = (data && typeof data === 'object' ? data : {}) as ComplexBrandingRpc;
  const complexName = String(row.complex_name ?? '').trim();
  const logoPath = String(row.logo_path ?? '').trim() || null;
  return {
    complexName,
    logoPath,
    hasCustomLogo: row.has_custom_logo === true || Boolean(logoPath),
  };
}

export async function fetchComplexBranding(
  supabase: SupabaseClient<Database>,
): Promise<ComplexBrandingSnapshot> {
  const { data, error } = await supabase.rpc('get_complex_branding');
  if (error) throw error;
  return parseComplexBrandingRpc(data);
}

export function complexLogoStoragePath(fileName: string): string {
  return `logo/${crypto.randomUUID()}.${storageExtension(fileName)}`;
}

const SIGNED_LOGO_SECONDS = 3600;

export async function resolveComplexLogoHref(
  supabase: SupabaseClient<Database>,
  logoPath: string | null,
  origin?: string,
): Promise<string> {
  if (!logoPath) {
    const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
    return base ? `${base}${DEFAULT_COMPLEX_MARK}` : DEFAULT_COMPLEX_MARK;
  }
  const { data, error } = await supabase.storage
    .from(COMPLEX_BRANDING_BUCKET)
    .createSignedUrl(logoPath, SIGNED_LOGO_SECONDS);
  if (error || !data?.signedUrl) {
    const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
    return base ? `${base}${DEFAULT_COMPLEX_MARK}` : DEFAULT_COMPLEX_MARK;
  }
  return data.signedUrl;
}

export async function fetchUrlAsDataUrl(href: string): Promise<string> {
  const res = await fetch(href, { credentials: 'omit' });
  if (!res.ok) throw new Error('logo_fetch_failed');
  const blob = await res.blob();
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('logo_read_failed'));
    reader.readAsDataURL(blob);
  });
}

export async function resolveComplexLogoDataUrl(
  supabase: SupabaseClient<Database>,
  logoPath: string | null,
  cachedHref?: string | null,
): Promise<string> {
  const href = cachedHref ?? (await resolveComplexLogoHref(supabase, logoPath));
  try {
    return await fetchUrlAsDataUrl(href);
  } catch {
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    const fallback = base ? `${base}${DEFAULT_COMPLEX_MARK}` : DEFAULT_COMPLEX_MARK;
    return fetchUrlAsDataUrl(fallback);
  }
}
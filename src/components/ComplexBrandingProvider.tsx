'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { createClient } from '@/lib/supabase/client';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import {
  DEFAULT_COMPLEX_MARK,
  fetchComplexBranding,
  resolveComplexLogoDataUrl,
  resolveComplexLogoHref,
  type ComplexBrandingSnapshot,
} from '@/lib/complexBranding';
import { setPlatformDownloadComplexName } from '@/lib/platformDownloadFileName';

type ComplexBrandingContextValue = {
  complexName: string;
  logoHref: string;
  logoPath: string | null;
  hasCustomLogo: boolean;
  loading: boolean;
  refresh: () => Promise<void>;
  getLogoDataUrl: () => Promise<string>;
};

const emptySnapshot: ComplexBrandingSnapshot = {
  complexName: '',
  logoPath: null,
  hasCustomLogo: false,
};

const ComplexBrandingContext = createContext<ComplexBrandingContextValue | null>(null);

export function ComplexBrandingProvider({
  children,
  supabase: supabaseProp,
}: {
  children: ReactNode;
  supabase?: SupabaseClient<Database>;
}) {
  const [supabase] = useState(() => supabaseProp ?? createClient());
  const [snapshot, setSnapshot] = useState<ComplexBrandingSnapshot>(emptySnapshot);
  const [logoHref, setLogoHref] = useState(DEFAULT_COMPLEX_MARK);
  const [loading, setLoading] = useState(true);
  const [logoDataUrlCache, setLogoDataUrlCache] = useState<string | null>(null);

  const applySnapshot = useCallback(
    async (next: ComplexBrandingSnapshot) => {
      setSnapshot(next);
      setPlatformDownloadComplexName(next.complexName);
      const href = await resolveComplexLogoHref(supabase, next.logoPath);
      setLogoHref(href);
      setLogoDataUrlCache(null);
    },
    [supabase],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchComplexBranding(supabase);
      await applySnapshot(next);
    } catch {
      await applySnapshot(emptySnapshot);
    } finally {
      setLoading(false);
    }
  }, [applySnapshot, supabase]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const getLogoDataUrl = useCallback(async () => {
    if (logoDataUrlCache) return logoDataUrlCache;
    const dataUrl = await resolveComplexLogoDataUrl(supabase, snapshot.logoPath, logoHref);
    setLogoDataUrlCache(dataUrl);
    return dataUrl;
  }, [logoDataUrlCache, logoHref, snapshot.logoPath, supabase]);

  const value = useMemo<ComplexBrandingContextValue>(
    () => ({
      complexName: snapshot.complexName,
      logoHref,
      logoPath: snapshot.logoPath,
      hasCustomLogo: snapshot.hasCustomLogo,
      loading,
      refresh,
      getLogoDataUrl,
    }),
    [snapshot, logoHref, loading, refresh, getLogoDataUrl],
  );

  return (
    <ComplexBrandingContext.Provider value={value}>{children}</ComplexBrandingContext.Provider>
  );
}

export function useComplexBranding(): ComplexBrandingContextValue {
  const ctx = useContext(ComplexBrandingContext);
  if (!ctx) {
    const base =
      typeof window !== 'undefined' ? `${window.location.origin}${DEFAULT_COMPLEX_MARK}` : DEFAULT_COMPLEX_MARK;
    return {
      complexName: '',
      logoHref: base,
      logoPath: null,
      hasCustomLogo: false,
      loading: false,
      refresh: async () => {},
      getLogoDataUrl: async () => base,
    };
  }
  return ctx;
}
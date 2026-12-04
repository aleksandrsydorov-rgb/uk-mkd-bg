'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useI18n } from '@/i18n/I18nProvider';
import { bucketForStoredPath, normalizeStoredObjectPath } from '@/lib/privateMedia';

const SIGNED_URL_SECONDS = 600;

export type SignedUrlState = {
  href: string | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  retry: () => void;
};

export function useSignedStorageUrl(stored: string | null | undefined): SignedUrlState {
  const [href, setHref] = useState<string | null>(null);
  const [status, setStatus] = useState<SignedUrlState['status']>('idle');
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const path = normalizeStoredObjectPath(stored);
    const bucket = bucketForStoredPath(stored);
    if (!path || !bucket) {
      setHref(null);
      setStatus(stored?.trim() ? 'error' : 'idle');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    setHref(null);
    const supabase = createClient();
    void supabase.storage
      .from(bucket)
      .createSignedUrl(path, SIGNED_URL_SECONDS)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data?.signedUrl) {
          setHref(null);
          setStatus('error');
          return;
        }
        setHref(data.signedUrl);
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) {
          setHref(null);
          setStatus('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [stored, attempt]);

  return { href, status, retry };
}

export function SignedStorageLink({
  stored,
  className,
  children,
}: {
  stored: string | null | undefined;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { href, status, retry } = useSignedStorageUrl(stored);
  if (!stored) return null;
  if (status === 'error') {
    return (
      <button
        type="button"
        className={className}
        onClick={() => retry()}
        title={t('err.mediaOpenFailed')}
      >
        {children}
      </button>
    );
  }
  if (!href) {
    return (
      <span className={className} aria-busy={status === 'loading' || undefined}>
        {children}
      </span>
    );
  }
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  );
}

export function SignedStorageImage({
  stored,
  alt,
  className,
}: {
  stored: string;
  alt: string;
  className?: string;
}) {
  const { t } = useI18n();
  const { href, status, retry } = useSignedStorageUrl(stored);
  const shell = className ?? 'h-16 w-16 rounded-lg border border-border object-cover';

  if (status === 'loading' || status === 'idle') {
    return (
      <div
        className={`${shell} animate-pulse bg-hover`}
        aria-busy="true"
        aria-label={alt}
      />
    );
  }

  if (!href || status === 'error') {
    return (
      <button
        type="button"
        onClick={() => retry()}
        className="inline-flex min-h-24 min-w-[7rem] max-w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-hover/80 px-3 py-2 text-center"
        title={t('err.mediaOpenFailed')}
        aria-label={alt || t('err.mediaOpenFailed')}
      >
        <span className="max-w-[14rem] truncate text-[11px] font-medium text-secondary">
          {alt?.trim() || t('err.mediaOpenFailed')}
        </span>
        <span className="text-[10px] text-muted">{t('err.mediaOpenFailed')}</span>
      </button>
    );
  }

  return (
    <a href={href} target="_blank" rel="noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={href} alt={alt} className={shell} />
    </a>
  );
}

export function SignedStorageVideo({
  stored,
  className,
  fileName,
}: {
  stored: string;
  className?: string;
  fileName?: string | null;
}) {
  const { href, status } = useSignedStorageUrl(stored);
  const shell = className ?? 'max-h-56 max-w-full rounded-xl bg-black';

  if (status === 'loading' || status === 'idle') {
    return (
      <div
        className={`${shell} min-h-32 animate-pulse bg-hover`}
        aria-busy="true"
        aria-label={fileName ?? 'video'}
      />
    );
  }

  if (!href || status === 'error') {
    return (
      <SignedStorageLink
        stored={stored}
        className="inline-flex max-w-full items-center gap-2 rounded-lg bg-hover px-3 py-2 text-sm hover:bg-hover"
      >
        <span aria-hidden>🎬</span>
        <span className="truncate">{fileName?.trim() || '…'}</span>
      </SignedStorageLink>
    );
  }

  return (
    <video
      src={href}
      controls
      playsInline
      preload="metadata"
      className={shell}
      aria-label={fileName ?? undefined}
    >
      <track kind="captions" />
    </video>
  );
}

'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { bucketForStoredPath, normalizeStoredObjectPath } from '@/lib/privateMedia';

const SIGNED_URL_SECONDS = 600;

export type SignedUrlState = {
  href: string | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
};

export function useSignedStorageUrl(stored: string | null | undefined): SignedUrlState {
  const [href, setHref] = useState<string | null>(null);
  const [status, setStatus] = useState<SignedUrlState['status']>('idle');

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
  }, [stored]);

  return { href, status };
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
  const { href, status } = useSignedStorageUrl(stored);
  if (!stored) return null;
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
  const { href, status } = useSignedStorageUrl(stored);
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
      <div
        className={`${shell} inline-flex items-center justify-center bg-hover px-1 text-center text-[10px] font-semibold leading-tight text-secondary`}
        title={alt}
      >
        IMG
      </div>
    );
  }

  return (
    <a href={href} target="_blank" rel="noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={href} alt={alt} className={shell} />
    </a>
  );
}

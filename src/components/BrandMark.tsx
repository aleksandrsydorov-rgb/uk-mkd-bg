'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useI18n } from '@/i18n/I18nProvider';
import { useComplexBranding } from '@/components/ComplexBrandingProvider';
import { DEFAULT_COMPLEX_MARK } from '@/lib/complexBranding';

export function BrandMark({
  href = '/',
  compact = false,
  showTagline = true,
  prominent = false,
}: {
  href?: string;
  compact?: boolean;
  showTagline?: boolean;
  prominent?: boolean;
}) {
  const { t } = useI18n();
  const branding = useComplexBranding();
  // Sidebar brand = THIS complex name (from first-run), never the platform product label.
  const displayName = branding.complexName.trim() || (branding.loading ? '' : '—');
  const customLogo = branding.hasCustomLogo && branding.logoHref;
  const markBox = prominent
    ? 'h-11 px-1.5'
    : compact
      ? 'h-8 px-1'
      : 'h-9 px-1.5';
  const markImg = prominent ? 'h-9' : compact ? 'h-7' : 'h-8';
  const nameClass = prominent
    ? 'text-base font-bold tracking-[0.06em] sm:text-lg'
    : compact
      ? 'text-sm'
      : 'text-base sm:text-lg';

  return (
    <Link href={href} className="flex min-w-0 items-center gap-2.5">
      <span
        className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ${markBox}`}
      >
        {customLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoHref} alt="" className={`w-auto object-contain ${markImg}`} />
        ) : (
          <Image
            src={DEFAULT_COMPLEX_MARK}
            alt=""
            width={580}
            height={350}
            className={`w-auto object-contain ${markImg}`}
          />
        )}
      </span>
      <span className="min-w-0">
        <span className={`block truncate font-bold tracking-[0.02em] text-foreground ${nameClass}`}>
          {displayName}
        </span>
        {showTagline && !compact && (
          <span className="block truncate text-[11px] font-normal text-secondary">
            {t('brand.tagline')}
          </span>
        )}
      </span>
    </Link>
  );
}

/** Neutral product mark (universal image; no complex-specific logo baked in). */
export function AmadeusFullLogo() {
  return (
    <div className="inline-flex max-w-[220px] rounded-xl bg-white p-2">
      <Image
        src={DEFAULT_COMPLEX_MARK}
        alt="DOM CONTROL"
        width={580}
        height={350}
        className="h-auto w-full object-contain"
      />
    </div>
  );
}

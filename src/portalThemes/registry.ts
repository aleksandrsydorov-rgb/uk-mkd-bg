import type { ComponentType } from 'react';
import type { PortalLandingLoginProps } from '@/portalThemes/types';

export type { PortalLandingLoginProps };

/**
 * Paid landing themes (e.g. Amadeus 11) are not shipped in the universal image.
 * Rebuild a design-pack image that registers themes here when NEXT_PUBLIC_PORTAL_LANDING=1.
 */
export type PortalLandingThemeId = string;

const THEMES: Record<string, ComponentType<PortalLandingLoginProps>> = {};

/** No default paid theme in the universal distribution. */
export const DEFAULT_PORTAL_LANDING_THEME: PortalLandingThemeId = '';

export function resolvePortalLandingTheme(
  themeId: string | null | undefined = DEFAULT_PORTAL_LANDING_THEME,
): ComponentType<PortalLandingLoginProps> | null {
  const key = String(themeId ?? '').trim();
  if (!key) return null;
  return THEMES[key] ?? null;
}

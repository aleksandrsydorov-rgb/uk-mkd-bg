import type { ComponentType } from 'react';
import { AmadeusLanding } from '@/portalThemes/amadeus11/AmadeusLanding';
import type { PortalLandingLoginProps } from '@/portalThemes/types';

export type { PortalLandingLoginProps };

/**
 * Themes live in the universal system image as optional packs.
 * Per-complex enablement is runtime AMADEUS_PUBLIC_PORTAL_LANDING(+_THEME),
 * not a rebuild per complex. Add new complex skins here once; roll one digest.
 */
export type PortalLandingThemeId = 'amadeus11' | (string & {});

const THEMES: Record<string, ComponentType<PortalLandingLoginProps>> = {
  amadeus11: AmadeusLanding,
};

export function resolvePortalLandingTheme(
  themeId: string | null | undefined,
): ComponentType<PortalLandingLoginProps> | null {
  const key = String(themeId ?? '').trim();
  if (!key) return null;
  return THEMES[key] ?? null;
}

export function listPortalLandingThemeIds(): string[] {
  return Object.keys(THEMES).sort();
}

import type { ComponentType } from 'react';
import { AmadeusLanding } from '@/portalThemes/amadeus11/AmadeusLanding';
import type { PortalLandingLoginProps } from '@/portalThemes/types';

export type { PortalLandingLoginProps };

export type PortalLandingThemeId = 'amadeus11';

const THEMES: Record<
  PortalLandingThemeId,
  ComponentType<PortalLandingLoginProps>
> = {
  amadeus11: AmadeusLanding,
};

/** Theme shipped with this image. Extend when more paid skins exist. */
export const DEFAULT_PORTAL_LANDING_THEME: PortalLandingThemeId =
  (process.env.NEXT_PUBLIC_PORTAL_LANDING_THEME as PortalLandingThemeId | undefined) ||
  'amadeus11';

export function resolvePortalLandingTheme(
  themeId: string | null | undefined = DEFAULT_PORTAL_LANDING_THEME,
): ComponentType<PortalLandingLoginProps> | null {
  const key = String(themeId ?? DEFAULT_PORTAL_LANDING_THEME) as PortalLandingThemeId;
  return THEMES[key] ?? null;
}

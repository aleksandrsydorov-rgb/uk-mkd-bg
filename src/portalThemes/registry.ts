/**
 * In-image theme registry removed: complex landings ship as host-mounted design packs.
 * Kept as a thin stub so older imports fail closed (always null).
 */
import type { ComponentType } from 'react';
import type { PortalLandingLoginProps } from '@/portalThemes/types';

export type { PortalLandingLoginProps };
export type PortalLandingThemeId = string;

export function resolvePortalLandingTheme(
  _themeId: string | null | undefined,
): ComponentType<PortalLandingLoginProps> | null {
  return null;
}

export function listPortalLandingThemeIds(): string[] {
  return [];
}

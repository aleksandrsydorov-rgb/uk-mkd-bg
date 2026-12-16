/**
 * Paid marketing landing is a per-complex runtime concern (AMADEUS_PUBLIC_*),
 * not a separate full app image and not an admin module toggle.
 *
 * - Bare complex: leave AMADEUS_PUBLIC_PORTAL_LANDING unset → simple login.
 * - Designed complex: AMADEUS_PUBLIC_PORTAL_LANDING=1 + THEME=amadeus11 (etc.).
 * One universal system image serves all complexes; control panel rolls one digest.
 */

import {
  readBrowserPublicConfig,
  readServerPublicConfig,
} from '@/lib/runtimePublicConfig';

function truthyFlag(v: string | boolean | null | undefined): boolean {
  if (v === true) return true;
  const s = String(v ?? '')
    .trim()
    .toLowerCase();
  return s === '1' || s === 'true' || s === 'on' || s === 'yes';
}

/** Resolve landing flag from runtime public config (browser or server). */
export function isPortalLandingEnabled(): boolean {
  const cfg =
    typeof window !== 'undefined' ? readBrowserPublicConfig() : readServerPublicConfig();
  if (truthyFlag(cfg.portalLanding)) return true;
  // Local-dev fallback only (not used in universal image runtime).
  return truthyFlag(process.env.NEXT_PUBLIC_PORTAL_LANDING);
}

/** Theme id when landing is on (e.g. amadeus11). Empty → no theme component. */
export function portalLandingThemeId(): string {
  const cfg =
    typeof window !== 'undefined' ? readBrowserPublicConfig() : readServerPublicConfig();
  const fromCfg = String(cfg.portalLandingTheme ?? '').trim();
  if (fromCfg) return fromCfg;
  return String(process.env.NEXT_PUBLIC_PORTAL_LANDING_THEME ?? '').trim();
}

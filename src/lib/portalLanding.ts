/**
 * Paid marketing landing is a host-mounted design pack (outside the universal image).
 * Presence of /portal-design/MANIFEST.json (+ landing.js) enables the landing.
 * Without a pack, the app serves the neutral system login only.
 */

import {
  isDesignPackLandingActive,
  readDesignPackManifest,
} from '@/lib/designPack/paths';
import { readBrowserPublicConfig } from '@/lib/runtimePublicConfig';

/** Resolve landing flag (server: filesystem pack; browser: injected public config). */
export function isPortalLandingEnabled(): boolean {
  if (typeof window === 'undefined') {
    return isDesignPackLandingActive();
  }
  return Boolean(readBrowserPublicConfig().portalLanding);
}

/** Pack id when landing is on. Empty → bare login. */
export function portalLandingThemeId(): string {
  if (typeof window === 'undefined') {
    return readDesignPackManifest()?.id || '';
  }
  return String(readBrowserPublicConfig().portalLandingTheme ?? '').trim();
}

export function readServerDesignPublicFields(): {
  portalLanding: boolean;
  portalLandingTheme: string;
} {
  const active = isDesignPackLandingActive();
  const id = active ? readDesignPackManifest()?.id || '' : '';
  return { portalLanding: active, portalLandingTheme: id };
}

import { afterEach, describe, expect, it } from 'vitest';
import { isPortalLandingEnabled, portalLandingThemeId } from '@/lib/portalLanding';
import { readServerPublicConfig } from '@/lib/runtimePublicConfig';
import { resolvePortalLandingTheme } from '@/portalThemes/registry';

const KEYS = [
  'AMADEUS_PUBLIC_PORTAL_LANDING',
  'AMADEUS_PUBLIC_PORTAL_LANDING_THEME',
  'NEXT_PUBLIC_PORTAL_LANDING',
  'NEXT_PUBLIC_PORTAL_LANDING_THEME',
  'AMADEUS_PUBLIC_SUPABASE_URL',
  'AMADEUS_PUBLIC_SUPABASE_ANON_KEY',
  'AMADEUS_PUBLIC_SITE_URL',
] as const;

afterEach(() => {
  for (const k of KEYS) delete process.env[k];
});

describe('portal landing runtime (universal image)', () => {
  it('defaults to bare login', () => {
    process.env.AMADEUS_PUBLIC_SUPABASE_URL = 'https://abc.supabase.co';
    process.env.AMADEUS_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    expect(isPortalLandingEnabled()).toBe(false);
    expect(portalLandingThemeId()).toBe('');
    expect(resolvePortalLandingTheme(portalLandingThemeId())).toBeNull();
  });

  it('enables amadeus11 from AMADEUS_PUBLIC_* without NEXT_PUBLIC bake', () => {
    process.env.AMADEUS_PUBLIC_SUPABASE_URL = 'https://abc.supabase.co';
    process.env.AMADEUS_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    process.env.AMADEUS_PUBLIC_PORTAL_LANDING = '1';
    process.env.AMADEUS_PUBLIC_PORTAL_LANDING_THEME = 'amadeus11';
    expect(isPortalLandingEnabled()).toBe(true);
    expect(portalLandingThemeId()).toBe('amadeus11');
    expect(resolvePortalLandingTheme('amadeus11')).toBeTruthy();
    const cfg = readServerPublicConfig();
    expect(cfg.portalLanding).toBe(true);
    expect(cfg.portalLandingTheme).toBe('amadeus11');
  });

  it('defaults theme to amadeus11 when landing on and theme omitted', () => {
    process.env.AMADEUS_PUBLIC_PORTAL_LANDING = 'true';
    expect(readServerPublicConfig().portalLandingTheme).toBe('amadeus11');
  });
});

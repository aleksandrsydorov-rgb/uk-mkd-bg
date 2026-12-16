import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  isDesignPackLandingActive,
  readDesignPackManifest,
  resolveDesignPackFile,
} from '@/lib/designPack/paths';
import { isPortalLandingEnabled, portalLandingThemeId } from '@/lib/portalLanding';
import { resolvePortalLandingTheme } from '@/portalThemes/registry';

const KEYS = ['DOM_CONTROL_DESIGN_DIR', 'DOM_CONTROL_DESIGN_DISABLE', 'AMADEUS_PUBLIC_PORTAL_LANDING'] as const;

afterEach(() => {
  for (const k of KEYS) delete process.env[k];
});

describe('design pack landing (universal image)', () => {
  it('defaults to bare login without mounted pack', () => {
    process.env.DOM_CONTROL_DESIGN_DIR = join(tmpdir(), 'dc-design-missing-' + Date.now());
    expect(isDesignPackLandingActive()).toBe(false);
    expect(isPortalLandingEnabled()).toBe(false);
    expect(portalLandingThemeId()).toBe('');
    expect(resolvePortalLandingTheme('amadeus11')).toBeNull();
  });

  it('activates when MANIFEST + entry exist on disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dc-design-'));
    try {
      writeFileSync(
        join(dir, 'MANIFEST.json'),
        JSON.stringify({
          schema: 1,
          id: 'amadeus11',
          version: '1.0.0',
          landing: true,
          entry: 'landing.js',
          css: ['theme.css'],
        }),
      );
      writeFileSync(join(dir, 'landing.js'), 'window.DomControlDesign={mount(){return{update(){},unmount(){}}}}');
      writeFileSync(join(dir, 'theme.css'), '.x{}');
      mkdirSync(join(dir, 'public'), { recursive: true });
      writeFileSync(join(dir, 'public', 'x.txt'), 'ok');

      process.env.DOM_CONTROL_DESIGN_DIR = dir;
      expect(isDesignPackLandingActive()).toBe(true);
      expect(readDesignPackManifest()?.id).toBe('amadeus11');
      expect(resolveDesignPackFile('public/x.txt')).toContain('x.txt');
      expect(resolveDesignPackFile('../etc/passwd')).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('force-off via DOM_CONTROL_DESIGN_DISABLE even if pack present', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dc-design-'));
    try {
      writeFileSync(
        join(dir, 'MANIFEST.json'),
        JSON.stringify({
          schema: 1,
          id: 'amadeus11',
          version: '1.0.0',
          landing: true,
          entry: 'landing.js',
        }),
      );
      writeFileSync(join(dir, 'landing.js'), '//');
      process.env.DOM_CONTROL_DESIGN_DIR = dir;
      process.env.DOM_CONTROL_DESIGN_DISABLE = '1';
      expect(isDesignPackLandingActive()).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

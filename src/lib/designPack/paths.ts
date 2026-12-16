import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, normalize, relative, resolve, sep } from 'node:path';

export type DesignPackManifest = {
  schema: number;
  id: string;
  version: string;
  landing: boolean;
  entry: string;
  css?: string[];
};

/** Default mount inside the container (compose bind-mount). */
const DEFAULT_DIR = '/portal-design';

export function designPackRoot(): string {
  const raw = String(process.env.DOM_CONTROL_DESIGN_DIR || DEFAULT_DIR).trim();
  return raw || DEFAULT_DIR;
}

function packJoin(...parts: string[]): string {
  // Host mount is outside the app tree — never let Turbopack trace the repo.
  return join(/* turbopackIgnore: true */ designPackRoot(), ...parts);
}

export function readDesignPackManifest(): DesignPackManifest | null {
  try {
    const manifestPath = packJoin('MANIFEST.json');
    if (!existsSync(/* turbopackIgnore: true */ manifestPath)) return null;
    if (!statSync(/* turbopackIgnore: true */ manifestPath).isFile()) return null;
    const raw = readFileSync(/* turbopackIgnore: true */ manifestPath, 'utf8');
    const data = JSON.parse(raw) as DesignPackManifest;
    if (!data || Number(data.schema) !== 1) return null;
    if (!data.id || !data.entry) return null;
    const entryPath = packJoin(String(data.entry));
    if (!existsSync(/* turbopackIgnore: true */ entryPath)) return null;
    if (!statSync(/* turbopackIgnore: true */ entryPath).isFile()) return null;
    return {
      schema: 1,
      id: String(data.id),
      version: String(data.version || ''),
      landing: Boolean(data.landing),
      entry: String(data.entry),
      css: Array.isArray(data.css) ? data.css.map(String) : [],
    };
  } catch {
    return null;
  }
}

/** Landing is on only when a valid pack is mounted (env cannot invent a theme). */
export function isDesignPackLandingActive(): boolean {
  const forceOff = String(process.env.DOM_CONTROL_DESIGN_DISABLE || '')
    .trim()
    .toLowerCase();
  if (forceOff === '1' || forceOff === 'true' || forceOff === 'yes') return false;
  const legacy = String(process.env.AMADEUS_PUBLIC_PORTAL_LANDING || '')
    .trim()
    .toLowerCase();
  if (legacy === '0' || legacy === 'false' || legacy === 'off' || legacy === 'no') return false;
  const m = readDesignPackManifest();
  return Boolean(m?.landing);
}

/** Resolve a file under the design pack root; null if missing or escapes root. */
export function resolveDesignPackFile(relPath: string): string | null {
  const root = resolve(/* turbopackIgnore: true */ designPackRoot());
  const cleaned = String(relPath || '')
    .replace(/^\/+/, '')
    .replace(/\\/g, '/');
  if (!cleaned || cleaned.includes('\0')) return null;
  const abs = resolve(/* turbopackIgnore: true */ root, cleaned);
  const rel = relative(root, abs);
  if (!rel || rel.startsWith('..') || normalize(rel).startsWith(`..${sep}`)) return null;
  if (!existsSync(/* turbopackIgnore: true */ abs)) return null;
  if (!statSync(/* turbopackIgnore: true */ abs).isFile()) return null;
  return abs;
}

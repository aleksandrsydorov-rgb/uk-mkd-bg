import { isDesignPackLandingActive, readDesignPackManifest } from '@/lib/designPack/paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const manifest = readDesignPackManifest();
  return Response.json({
    active: isDesignPackLandingActive(),
    manifest: manifest
      ? {
          id: manifest.id,
          version: manifest.version,
          landing: manifest.landing,
          entry: manifest.entry,
          css: manifest.css || [],
        }
      : null,
  });
}

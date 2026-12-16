import { HomePortal } from '@/components/public/HomePortal';
import { isDesignPackLandingActive, readDesignPackManifest } from '@/lib/designPack/paths';

export const dynamic = 'force-dynamic';

/**
 * Public entry: server reads host-mounted design pack so first paint is pack or
 * neutral login — no client-only busy frame / white flash.
 */
export default function HomePage() {
  const manifest = readDesignPackManifest();
  const active = isDesignPackLandingActive();
  return (
    <HomePortal
      initialDesign={{
        active,
        manifest: manifest
          ? {
              id: manifest.id,
              version: manifest.version,
              entry: manifest.entry,
              css: manifest.css || [],
            }
          : null,
      }}
    />
  );
}

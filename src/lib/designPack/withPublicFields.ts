import type { AmadeusPublicConfig } from '@/lib/runtimePublicConfig';
import { isDesignPackLandingActive, readDesignPackManifest } from '@/lib/designPack/paths';

/** Attach host-mounted design pack flags (server-only). */
export function withDesignPackPublicFields(cfg: AmadeusPublicConfig): AmadeusPublicConfig {
  const portalLanding = isDesignPackLandingActive();
  return {
    ...cfg,
    portalLanding,
    portalLandingTheme: portalLanding ? readDesignPackManifest()?.id || '' : '',
  };
}

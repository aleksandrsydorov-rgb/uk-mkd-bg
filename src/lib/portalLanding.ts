/**
 * Paid marketing landing is an image-pack concern, not an admin module toggle.
 *
 * Base distribution: unset / anything else → simple login + legal footer.
 * Amadeus (paid) image: bake NEXT_PUBLIC_PORTAL_LANDING=1 at build time.
 */
export function isPortalLandingEnabled(): boolean {
  const env = String(process.env.NEXT_PUBLIC_PORTAL_LANDING ?? '').trim().toLowerCase();
  return env === '1' || env === 'true' || env === 'on';
}

'use client';

import { SimpleLoginShell } from '@/components/public/SimpleLoginShell';
import { usePortalLogin } from '@/lib/auth/usePortalLogin';
import { isPortalLandingEnabled, portalLandingThemeId } from '@/lib/portalLanding';
import { resolvePortalLandingTheme } from '@/portalThemes/registry';

/**
 * Public entry: bare login by default.
 * Per-complex design: AMADEUS_PUBLIC_PORTAL_LANDING=1 + THEME (runtime) — not a rebuild.
 */
export default function HomePage() {
  const login = usePortalLogin();
  const Theme =
    isPortalLandingEnabled() ? resolvePortalLandingTheme(portalLandingThemeId()) : null;

  if (Theme) {
    return (
      <Theme
        email={login.email}
        onEmailChange={login.setEmail}
        password={login.password}
        onPasswordChange={login.setPassword}
        loginError={login.loginError}
        loginLoading={login.loginLoading}
        onSubmit={login.handleLogin}
        cabinetHref={login.cabinetHref}
        cabinetLabel={login.cabinetLabel}
      />
    );
  }

  return (
    <SimpleLoginShell
      email={login.email}
      onEmailChange={login.setEmail}
      password={login.password}
      onPasswordChange={login.setPassword}
      loginError={login.loginError}
      loginLoading={login.loginLoading}
      onSubmit={login.handleLogin}
      cabinetHref={login.cabinetHref}
      cabinetLabel={login.cabinetLabel}
    />
  );
}

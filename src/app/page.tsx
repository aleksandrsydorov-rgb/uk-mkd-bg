'use client';

import { SimpleLoginShell } from '@/components/public/SimpleLoginShell';
import { usePortalLogin } from '@/lib/auth/usePortalLogin';
import { isPortalLandingEnabled } from '@/lib/portalLanding';
import { resolvePortalLandingTheme } from '@/portalThemes/registry';

/**
 * Public entry (base distribution = bare login + legal footer).
 * Amadeus design image sets NEXT_PUBLIC_PORTAL_LANDING=1 at build — not an admin toggle.
 */
export default function HomePage() {
  const login = usePortalLogin();
  const Theme = isPortalLandingEnabled() ? resolvePortalLandingTheme() : null;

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
    />
  );
}

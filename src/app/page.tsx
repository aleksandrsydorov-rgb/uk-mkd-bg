'use client';

import { useEffect, useState } from 'react';
import { DesignPackHost } from '@/components/public/DesignPackHost';
import { SimpleLoginShell } from '@/components/public/SimpleLoginShell';
import { usePortalLogin } from '@/lib/auth/usePortalLogin';

type DesignStatus = {
  active: boolean;
  manifest: { id: string; version: string; entry: string; css?: string[] } | null;
};

/**
 * Public entry: neutral system login by default.
 * Optional host-mounted design pack (/portal-design) enables a complex landing
 * without baking themes into the universal image.
 */
export default function HomePage() {
  const login = usePortalLogin();
  const [design, setDesign] = useState<DesignStatus | null>(null);
  const [designFailed, setDesignFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/design/status', { cache: 'no-store' });
        const json = (await res.json()) as DesignStatus;
        if (!cancelled) setDesign(json);
      } catch {
        if (!cancelled) setDesign({ active: false, manifest: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const useDesign = Boolean(design?.active && design.manifest && !designFailed);

  if (design === null) {
    return <div className="min-h-dvh bg-background" aria-busy="true" />;
  }

  if (useDesign && design.manifest) {
    return (
      <DesignPackHost
        manifest={design.manifest}
        email={login.email}
        onEmailChange={login.setEmail}
        password={login.password}
        onPasswordChange={login.setPassword}
        loginError={login.loginError}
        loginLoading={login.loginLoading}
        onSubmit={login.handleLogin}
        cabinetHref={login.cabinetHref}
        cabinetLabel={login.cabinetLabel}
        onLoadFailed={() => setDesignFailed(true)}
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

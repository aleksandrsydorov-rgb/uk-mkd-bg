'use client';

import { useCallback, useEffect, useState } from 'react';
import { DesignPackHost } from '@/components/public/DesignPackHost';
import { SimpleLoginShell } from '@/components/public/SimpleLoginShell';
import { usePortalLogin } from '@/lib/auth/usePortalLogin';

export type HomeDesignStatus = {
  active: boolean;
  manifest: { id: string; version: string; entry: string; css?: string[] } | null;
};

/**
 * Public entry client shell. initialDesign comes from the server so the first
 * paint already knows pack vs neutral — no intermediate blank/white frame.
 */
export function HomePortal({ initialDesign }: { initialDesign: HomeDesignStatus }) {
  const login = usePortalLogin();
  const [design, setDesign] = useState<HomeDesignStatus>(initialDesign);
  const [designFailed, setDesignFailed] = useState(false);
  // Stable identity — DesignPackHost mount effect must not remount on every parent render
  // (that unmounts the login slot mid Chrome autofill / Password Manager PIN).
  const onDesignLoadFailed = useCallback(() => setDesignFailed(true), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/design/status', { cache: 'no-store' });
        const json = (await res.json()) as HomeDesignStatus;
        if (!cancelled) setDesign(json);
      } catch {
        /* keep initialDesign */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const useDesign = Boolean(design.active && design.manifest && !designFailed);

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
        onLoadFailed={onDesignLoadFailed}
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

'use client';

import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import * as jsxRuntime from 'react/jsx-runtime';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { LoginScreen } from '@/components/LoginScreen';
import { PublicFooter } from '@/components/public/PublicFooter';
import { useI18n } from '@/i18n/I18nProvider';

type Manifest = {
  id: string;
  version: string;
  entry: string;
  css?: string[];
};

type Bridge = {
  t: (key: string, vars?: Record<string, string | number>) => string;
  cabinetHref: string;
  cabinetLabel: string;
  onLoginSlot: (el: HTMLElement | null) => void;
  onFooterSlot: (el: HTMLElement | null) => void;
  onLangSlotDesktop: (el: HTMLElement | null) => void;
  onLangSlotMobile: (el: HTMLElement | null) => void;
};

type MountApi = {
  update: (bridge: Bridge) => void;
  unmount: () => void;
};

declare global {
  interface Window {
    React?: typeof React;
    ReactDOM?: typeof ReactDOM;
    ReactDOMClient?: typeof ReactDOMClient;
    jsxRuntime?: typeof jsxRuntime;
    DomControlDesign?: { mount: (el: HTMLElement, bridge: Bridge) => MountApi };
  }
}

function loadCss(href: string): Promise<() => void> {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.dcDesign = '1';
    link.onload = () => resolve(() => link.remove());
    link.onerror = () => reject(new Error(`design css failed: ${href}`));
    document.head.appendChild(link);
  });
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-dc-design-entry="1"]`);
    if (existing) {
      resolve();
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.dataset.dcDesignEntry = '1';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`design entry failed: ${src}`));
    document.head.appendChild(s);
  });
}

export function DesignPackHost({
  manifest,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  loginError,
  loginLoading,
  onSubmit,
  cabinetHref,
  cabinetLabel,
  onLoadFailed,
}: {
  manifest: Manifest;
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  loginError?: string;
  loginLoading?: boolean;
  onSubmit: (e: React.FormEvent) => void;
  cabinetHref: string;
  cabinetLabel: string;
  onLoadFailed?: () => void;
}) {
  const { t } = useI18n();
  const [mountEl, setMountEl] = useState<HTMLDivElement | null>(null);
  const [loginEl, setLoginEl] = useState<HTMLElement | null>(null);
  const [footerEl, setFooterEl] = useState<HTMLElement | null>(null);
  const [langDesktopEl, setLangDesktopEl] = useState<HTMLElement | null>(null);
  const [langMobileEl, setLangMobileEl] = useState<HTMLElement | null>(null);
  const apiRef = useRef<MountApi | null>(null);
  // Defer clearing portal hosts so a pack bridge re-render that briefly passes
  // null (ref cleanup) does not unmount LoginScreen mid Chrome autofill.
  const slotClearTimers = useRef<Partial<Record<'login' | 'footer' | 'langD' | 'langM', number>>>({});

  function makeSlotSetter(
    key: 'login' | 'footer' | 'langD' | 'langM',
    setEl: (el: HTMLElement | null) => void,
  ) {
    return (el: HTMLElement | null) => {
      const prev = slotClearTimers.current[key];
      if (prev) window.clearTimeout(prev);
      if (el) {
        setEl(el);
        return;
      }
      slotClearTimers.current[key] = window.setTimeout(() => {
        setEl(null);
        delete slotClearTimers.current[key];
      }, 0);
    };
  }

  const onLoginSlot = useMemo(() => makeSlotSetter('login', setLoginEl), []);
  const onFooterSlot = useMemo(() => makeSlotSetter('footer', setFooterEl), []);
  const onLangSlotDesktop = useMemo(() => makeSlotSetter('langD', setLangDesktopEl), []);
  const onLangSlotMobile = useMemo(() => makeSlotSetter('langM', setLangMobileEl), []);

  const bridge: Bridge = useMemo(
    () => ({
      t: (key, vars) => t(key, vars),
      cabinetHref,
      cabinetLabel,
      onLoginSlot,
      onFooterSlot,
      onLangSlotDesktop,
      onLangSlotMobile,
    }),
    [t, cabinetHref, cabinetLabel, onLoginSlot, onFooterSlot, onLangSlotDesktop, onLangSlotMobile],
  );
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;

  useEffect(() => {
    window.React = React;
    window.ReactDOM = ReactDOM;
    window.ReactDOMClient = ReactDOMClient;
    window.jsxRuntime = jsxRuntime;
  }, []);

  const onLoadFailedRef = useRef(onLoadFailed);
  onLoadFailedRef.current = onLoadFailed;
  const cssKey = (manifest.css || []).join('|');

  useEffect(() => {
    if (!mountEl) return;
    let cancelled = false;
    const cleaners: Array<() => void> = [];
    const ver = encodeURIComponent(manifest.version || '0');

    (async () => {
      try {
        // CSS must apply before mount — pack utilities are not in the universal image.
        for (const name of manifest.css || ['theme.css']) {
          const rel = name.replace(/^\/+/, '');
          const unload = await loadCss(`/_dc_design/${rel}?v=${ver}`);
          if (cancelled) {
            unload();
            return;
          }
          cleaners.push(unload);
        }
        await loadScript(`/_dc_design/${manifest.entry.replace(/^\/+/, '')}?v=${ver}`);
        if (cancelled) return;
        const mount = window.DomControlDesign?.mount;
        if (!mount) throw new Error('DomControlDesign.mount missing');
        apiRef.current = mount(mountEl, bridgeRef.current);
      } catch {
        if (!cancelled) onLoadFailedRef.current?.();
      }
    })();

    return () => {
      cancelled = true;
      const api = apiRef.current;
      apiRef.current = null;
      // Defer unmount so we never tear down the pack root mid-render (HMR / parent re-render).
      queueMicrotask(() => {
        try {
          api?.unmount();
        } catch {
          /* ignore */
        }
        for (const fn of cleaners) fn();
      });
    };
  }, [mountEl, manifest.entry, manifest.version, cssKey]);

  useEffect(() => {
    apiRef.current?.update(bridge);
  }, [bridge]);

  // Pack CSS/JS load after first paint; native hash scroll often runs too early and
  // leaves the viewport on the hero. Re-anchor once the login slot exists.
  useEffect(() => {
    if (!loginEl || typeof window === 'undefined') return;
    const hash = window.location.hash;
    if (hash !== '#resident-login' && hash !== '#residents') return;
    const run = () => {
      document.getElementById('resident-login')?.scrollIntoView({
        block: 'start',
        inline: 'nearest',
        behavior: 'auto',
      });
    };
    run();
    const t1 = window.setTimeout(run, 50);
    const t2 = window.setTimeout(run, 300);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [loginEl]);

  return (
    <>
      <div ref={setMountEl} className="min-h-dvh" />
      {loginEl
        ? createPortal(
            <LoginScreen
              embedded
              email={email}
              onEmailChange={onEmailChange}
              password={password}
              onPasswordChange={onPasswordChange}
              loginError={loginError}
              loginLoading={loginLoading}
              onSubmit={onSubmit}
            />,
            loginEl,
          )
        : null}
      {footerEl
        ? createPortal(<PublicFooter cabinetHref={cabinetHref} variant="full" />, footerEl)
        : null}
      {langDesktopEl ? createPortal(<LanguageSwitcher compact />, langDesktopEl) : null}
      {langMobileEl ? createPortal(<LanguageSwitcher compact />, langMobileEl) : null}
    </>
  );
}

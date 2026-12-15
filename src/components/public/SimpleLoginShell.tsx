'use client';

import { BrandMark } from '@/components/BrandMark';
import { LoginScreen } from '@/components/LoginScreen';
import { PublicFooter } from '@/components/public/PublicFooter';
import { useI18n } from '@/i18n/I18nProvider';

/** Base portal entry: login form + legal footer (no marketing landing). */
export function SimpleLoginShell({
  email,
  onEmailChange,
  password,
  onPasswordChange,
  loginError,
  loginLoading,
  onSubmit,
}: {
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  loginError?: string;
  loginLoading?: boolean;
  onSubmit: (e: React.FormEvent) => void;
}) {
  const { t } = useI18n();

  return (
    <div className="relative flex min-h-dvh flex-col bg-background text-foreground">
      <div className="flex flex-1 items-center justify-center px-4 py-[max(1.5rem,env(safe-area-inset-top))]">
        <div id="resident-login" className="w-full max-w-md px-4">
          <div className="mb-6 flex justify-center">
            <BrandMark compact showTagline={false} />
          </div>
          <h1 className="mb-1 text-center text-xl font-semibold">{t('login.title')}</h1>
          <p className="mb-4 text-center text-sm text-secondary">{t('login.hint')}</p>
          <div className="rounded-2xl border border-border bg-surface p-6 shadow-card">
            <LoginScreen
              embedded={false}
              formOnly
              email={email}
              onEmailChange={onEmailChange}
              password={password}
              onPasswordChange={onPasswordChange}
              loginError={loginError}
              loginLoading={loginLoading}
              onSubmit={onSubmit}
            />
          </div>
        </div>
      </div>
      <PublicFooter cabinetHref="#resident-login" variant="legal" />
    </div>
  );
}

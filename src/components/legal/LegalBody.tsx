'use client';

import { type ReactNode } from 'react';
import { useI18n } from '@/i18n/I18nProvider';

/** Standard municipal quiet-hours ordinance — hide the long slug behind a short label. */
const NESEBAR_ORDINANCE_URL_PREFIX =
  'https://os-nessebar.eu/naredbi/naredba-1-za-osiguryavane-na-obshtestveniya-red';

const KV_LABEL =
  /^(Категория|Сбор|Събиране|Цель|Цел|Основание|Срок хранения|Срок|Category|Collection|Purpose|Basis|Retention|Оператор|Operator|ЕИК|EIK|Registration no\.|Управител|Управитель|Manager|Телефон|Phone|Имейл|E-mail|Email|Электронная почта|Адрес по регистъра|Адрес по реестру|Registry address|Адрес для корреспонденции|Адрес за кореспонденция|Correspondence address|Адрес|Address)\s*:/i;

/** Numbered / lettered list rows (`1) …`, `a) …`) — never treat as headings. */
const LIST_ITEM = /^\d+\)\s+\S|^[a-zа-я]\)\s+\S/i;

function isSectionHeading(line: string) {
  if (KV_LABEL.test(line)) return false;
  if (LIST_ITEM.test(line)) return false;
  if (/:\s*\S/.test(line) || /:$/.test(line)) return false;
  if (/^\d+\.\s+\S/.test(line)) {
    return line.length <= 90 && !/[.!?…]$/.test(line);
  }
  // "Категория 1 — …" subheads for privacy table blocks
  if (/^(Категория|Category)\s+\d+\s+[—–-]/i.test(line)) {
    return line.length <= 120;
  }
  return (
    line.length <= 72 &&
    !/^[-=•]/.test(line) &&
    !/^https?:\/\//i.test(line) &&
    !/[.!?…;]$/.test(line)
  );
}

function linkLabelForUrl(url: string, locale: string) {
  const normalized = url.replace(/\/$/, '');
  if (url.startsWith(NESEBAR_ORDINANCE_URL_PREFIX)) {
    if (locale === 'ru') return 'Наредба № 1 · община Несебыр';
    if (locale === 'en') return 'Ordinance No. 1 · Nesebar Municipality';
    return 'Наредба № 1 · Община Несебър';
  }
  if (/eur-lex\.europa\.eu/i.test(normalized) && /32016R0679/i.test(normalized)) {
    if (locale === 'ru') return 'ст. 12–22 GDPR';
    if (locale === 'en') return 'Art. 12–22 GDPR';
    return 'чл. 12–22 GDPR';
  }
  if (/edps\.europa\.eu/i.test(normalized)) {
    if (locale === 'ru') return 'EDPS';
    if (locale === 'en') return 'EDPS';
    return 'EDPS';
  }
  if (/cpdp\.bg/i.test(normalized)) {
    if (locale === 'ru') return 'КЗЛД';
    if (locale === 'en') return 'CPDP';
    return 'КЗЛД';
  }
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host;
  } catch {
    return url;
  }
}

function renderInlineLinks(text: string, locale: string) {
  const parts: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s]+)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const label = match[1];
    const wrappedUrl = match[2];
    const bareUrl = match[3];
    const href = wrappedUrl || bareUrl || '';
    const content = label || linkLabelForUrl(href, locale);
    parts.push(
      <a key={`a-${key++}`} href={href} rel="noreferrer">
        {content}
      </a>,
    );
    last = match.index + match[0].length;
  }
  if (last === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function LegalBody({ textId, body }: { textId: string; body: string }) {
  const { locale } = useI18n();
  return (
    <div className="legal-body">
      {body.split('\n').map((line, index) => {
        const key = `${textId}-${index}`;
        const trimmed = line.trim();
        if (!trimmed) return <div key={key} className="legal-body-gap" aria-hidden />;
        if (isSectionHeading(trimmed)) {
          const categorySub = /^(Категория|Category)\s+\d+\s+[—–-]/i.test(trimmed);
          return (
            <h3
              key={key}
              className={categorySub ? 'legal-body-subheading' : 'legal-body-heading'}
            >
              {trimmed}
            </h3>
          );
        }
        if (KV_LABEL.test(trimmed)) {
          const idx = trimmed.indexOf(':');
          const label = trimmed.slice(0, idx + 1);
          const value = trimmed.slice(idx + 1).trim();
          return (
            <p key={key} className="legal-body-kv">
              <strong>{label}</strong>
              {value ? <> {renderInlineLinks(value, locale)}</> : null}
            </p>
          );
        }
        const listClass = LIST_ITEM.test(trimmed) ? ' legal-body-list' : '';
        return (
          <p key={key} className={listClass || undefined}>
            {renderInlineLinks(line, locale)}
          </p>
        );
      })}
    </div>
  );
}

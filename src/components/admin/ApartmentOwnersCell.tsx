'use client';

import {
  apartmentBookOwnerDisplayName,
  type ApartmentBookOwnerRow,
} from '@/lib/apartmentBookOwners';

/** Renders every active Book owner for an apartment row (name + email). */
export function ApartmentOwnersCell({
  owners,
  unnamedFallback,
  emptyLabel = '—',
  className,
}: {
  owners: ApartmentBookOwnerRow[] | undefined;
  unnamedFallback: string;
  emptyLabel?: string;
  className?: string;
}) {
  if (!owners?.length) {
    return <span className={className ?? 'text-secondary'}>{emptyLabel}</span>;
  }
  return (
    <div className={`space-y-1 ${className ?? ''}`}>
      {owners.map((o) => {
        const name = apartmentBookOwnerDisplayName(o, unnamedFallback);
        const email = String(o.email ?? '').trim();
        return (
          <div key={o.id} className="min-w-0">
            <p className="break-words font-medium leading-5 text-foreground">{name}</p>
            {email ? (
              <p className="break-words text-[11px] leading-4 text-muted">{email}</p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

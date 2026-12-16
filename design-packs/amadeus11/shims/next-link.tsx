import type { AnchorHTMLAttributes, ReactNode } from 'react';

/** Browser shim: design pack must not depend on next/link. */
export default function Link({
  href,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode }) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

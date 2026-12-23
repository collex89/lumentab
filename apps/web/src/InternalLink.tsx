import type { MouseEvent, ReactNode } from 'react';
import { navigate } from './navigation';

/** A link to another page of the app, opened without loading everything again. */
export function InternalLink({
  href,
  className,
  isCurrent = false,
  children,
}: {
  href: string;
  className?: string;
  /** Whether this is the page being shown. */
  isCurrent?: boolean;
  children: ReactNode;
}) {
  function follow(event: MouseEvent) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href);
  }
  return (
    <a
      href={href}
      className={className}
      aria-current={isCurrent ? 'page' : undefined}
      onClick={follow}
    >
      {children}
    </a>
  );
}

import type { HTMLAttributes, ReactNode } from 'react';

export function Card({
  className = '',
  children,
  glow = false,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { glow?: boolean }) {
  return (
    <div
      className={`rounded-[20px] border border-cream/10 bg-night/90 p-4 shadow-card ${
        glow ? 'ring-1 ring-gold/25' : ''
      } ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export function SectionTitle({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-2 flex items-end justify-between gap-3">
      <h2 className="text-base tracking-wide text-cream/90">{children}</h2>
      {action}
    </div>
  );
}

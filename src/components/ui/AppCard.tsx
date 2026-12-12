import type { HTMLAttributes, ReactNode } from 'react';

interface AppCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export default function AppCard({ children, className = '', ...rest }: AppCardProps) {
  return (
    <div
      className={`rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 shadow-sm ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

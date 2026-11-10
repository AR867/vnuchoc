/** Design system · empty screen: what is missing, why, and the one thing to do about it. */
import React from 'react';

export const EmptyState: React.FC<{ icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode; className?: string }> = ({
  icon,
  title,
  children,
  action,
  className = '',
}) => (
  <div className={`flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-sky-200 p-6 text-center dark:border-slate-600 ${className}`}>
    {icon ? <div aria-hidden="true" className="text-sky-700 dark:text-sky-300">{icon}</div> : null}
    <p className="text-xl font-extrabold text-slate-900 dark:text-white">{title}</p>
    {children ? <p className="max-w-md text-base leading-relaxed text-slate-700 dark:text-slate-200">{children}</p> : null}
    {action}
  </div>
);

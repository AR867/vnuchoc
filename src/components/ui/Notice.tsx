/**
 * Design system · Notice (info / success / warning / error).
 * Meaning never rests on colour alone: every kind has its own icon and a title word. Errors are announced
 * at once (role="alert"), the rest politely (role="status").
 */
import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';

export type NoticeKind = 'info' | 'success' | 'warning' | 'error';

const KIND: Record<NoticeKind, { icon: React.ReactNode; box: string; title: string }> = {
  info: {
    icon: <Info className="h-6 w-6" />,
    box: 'border-sky-600 bg-sky-50 text-sky-950 dark:bg-sky-950/60 dark:text-sky-50 dark:border-sky-400',
    title: 'Подсказка',
  },
  success: {
    icon: <CheckCircle2 className="h-6 w-6" />,
    box: 'border-emerald-700 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-50 dark:border-emerald-400',
    title: 'Готово',
  },
  warning: {
    icon: <AlertTriangle className="h-6 w-6" />,
    box: 'border-amber-600 bg-amber-50 text-amber-950 dark:bg-amber-950/60 dark:text-amber-50 dark:border-amber-400',
    title: 'Важно',
  },
  error: {
    icon: <XCircle className="h-6 w-6" />,
    box: 'border-red-700 bg-red-50 text-red-950 dark:bg-red-950/60 dark:text-red-50 dark:border-red-400',
    title: 'Не получилось',
  },
};

export interface NoticeProps {
  kind?: NoticeKind;
  /** replaces the default word («Подсказка», «Важно»…) */
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const Notice: React.FC<NoticeProps> = ({ kind = 'info', title, children, action, className = '' }) => {
  const k = KIND[kind];
  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      className={`flex gap-3 rounded-2xl border-l-8 p-4 text-base leading-relaxed ${k.box} ${className}`}
    >
      <span aria-hidden="true" className="mt-0.5 shrink-0">{k.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="font-extrabold">{title ?? k.title}</p>
        <div className="mt-0.5">{children}</div>
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    </div>
  );
};

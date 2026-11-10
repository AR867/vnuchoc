/** Design system · Card. A calm white surface with a soft shadow; `as` keeps the markup semantic (section, article…). */
import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article' | 'aside';
  /** `soft` = light-blue tint for secondary information */
  tone?: 'plain' | 'soft';
}

export const Card: React.FC<CardProps> = ({ as: Tag = 'div', tone = 'plain', className = '', children, ...rest }) => (
  <Tag
    className={[
      'rounded-3xl border p-5 sm:p-6',
      tone === 'soft'
        ? 'border-sky-100 bg-sky-50 dark:border-slate-700 dark:bg-slate-800/70'
        : 'border-sky-100 bg-white shadow-[0_10px_28px_-14px_rgba(3,105,161,0.28)] dark:border-slate-700 dark:bg-slate-900',
      className,
    ].join(' ')}
    {...rest}
  >
    {children}
  </Tag>
);

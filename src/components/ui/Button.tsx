/**
 * Design system · Button. One component for every action, so size, contrast and focus are the same everywhere.
 *  - sizes in rem (they follow the «text size» setting), touch target ≥ 48 px (`md`) / 60 px (`lg`)
 *  - white text on sky-700 (contrast 5.9:1); visible keyboard focus ring; never colour alone: icon + words
 */
import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'lg';
  icon?: React.ReactNode;
  fullWidth?: boolean;
}

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-sky-700 text-white shadow-md shadow-sky-900/20 hover:bg-sky-800 dark:hover:bg-sky-600',
  secondary:
    'bg-white text-slate-900 border-2 border-sky-200 hover:bg-sky-50 dark:bg-slate-800 dark:text-white dark:border-slate-600 dark:hover:bg-slate-700',
  ghost: 'bg-transparent text-sky-800 hover:bg-sky-100 dark:text-sky-200 dark:hover:bg-slate-800',
  danger: 'bg-red-700 text-white shadow-md shadow-red-900/20 hover:bg-red-800',
};

const SIZE = {
  md: 'min-h-[48px] px-5 py-2.5 text-base',
  lg: 'min-h-[60px] px-6 py-3.5 text-lg sm:text-xl',
} as const;

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'lg', icon, fullWidth, className = '', children, type = 'button', ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={[
        'inline-flex items-center justify-center gap-3 rounded-2xl font-bold leading-tight',
        'transition-colors motion-reduce:transition-none active:scale-[0.99] motion-reduce:active:scale-100',
        'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900',
        'disabled:cursor-not-allowed disabled:opacity-60',
        VARIANT[variant],
        SIZE[size],
        fullWidth ? 'w-full' : '',
        className,
      ].join(' ')}
      {...rest}
    >
      {icon ? <span aria-hidden="true" className="shrink-0">{icon}</span> : null}
      <span className="min-w-0 text-left">{children}</span>
    </button>
  );
});

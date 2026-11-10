/** Design system · waiting state. Three dots + a spoken/visible word; the dots stand still with «reduce motion». */
import React from 'react';

export const LoadingDots: React.FC<{ label?: string; className?: string }> = ({ label = 'Винни думает…', className = '' }) => (
  <div role="status" className={`inline-flex items-center gap-3 text-base font-bold text-sky-900 dark:text-sky-100 ${className}`}>
    <span aria-hidden="true" className="inline-flex gap-1.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-3 w-3 rounded-full bg-sky-600 animate-bounce motion-reduce:animate-none dark:bg-sky-300"
          style={{ animationDelay: `${i * 140}ms` }}
        />
      ))}
    </span>
    <span>{label}</span>
  </div>
);

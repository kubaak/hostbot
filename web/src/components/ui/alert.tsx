import { cva, type VariantProps } from 'class-variance-authority';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

const alertVariants = cva('rounded-md border px-4 py-3 text-sm', {
  variants: {
    variant: {
      error: 'border-red-200 bg-red-50 text-red-900',
      success: 'border-teal-200 bg-primary-subtle text-teal-900',
      info: 'border-stone-200 bg-white text-stone-800',
    },
  },
  defaultVariants: {
    variant: 'info',
  },
});

interface AlertProps extends VariantProps<typeof alertVariants> {
  title: string;
  details?: readonly string[];
  children?: ReactNode;
  className?: string;
}

/** Errors interrupt screen readers (role="alert"); other variants don't. */
export function Alert({
  variant,
  title,
  details = [],
  children,
  className,
}: AlertProps) {
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(alertVariants({ variant }), className)}
    >
      <p className="font-medium">{title}</p>
      {details.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}

import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { FieldLabel } from './field-label';

interface TextFieldProps extends Omit<ComponentProps<'input'>, 'id'> {
  label: string;
  hint?: ReactNode;
  error?: string;
  /**
   * Fields are required unless marked optional: required ones get a "*" after
   * the label and `aria-required`. Neither sets the native `required`
   * attribute, so validation stays with the form's schema.
   */
  optional?: boolean;
}

/**
 * Labelled input with hint and error text wired up for screen readers.
 * Accepts react-hook-form's `register()` props directly.
 */
export function TextField({
  label,
  hint,
  error,
  optional = false,
  className,
  ...inputProps
}: TextFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  const describedBy =
    [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <FieldLabel htmlFor={id} label={label} optional={optional} />
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-required={optional ? undefined : true}
        aria-describedby={describedBy}
        className={cn(
          'h-10 rounded-md border border-stone-300 bg-white px-3 text-base shadow-sm sm:text-sm',
          'focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-primary/30',
          'aria-invalid:border-red-600',
        )}
        {...inputProps}
      />
      {hint && (
        <p id={hintId} className="text-sm text-stone-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

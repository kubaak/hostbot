import { useEffect, useId, useRef, useState } from 'react';
import { strings } from '@/locales';
import { Button } from './button';

interface ConfirmActionProps {
  /** Label of the button that opens the confirm step. */
  label: string;
  /** Explains what confirming does. */
  message: string;
  confirmLabel: string;
  /** Shown on the trigger while the action runs. */
  pendingLabel?: string;
  pending?: boolean;
  /** Blocks the trigger and the confirm step, for example while a related
   * request is running. */
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
  onConfirm: () => void;
}

/**
 * A button that asks for confirmation inline instead of using
 * `window.confirm`. Opening moves focus to the message; cancelling or
 * confirming returns it to the trigger.
 */
export function ConfirmAction({
  label,
  message,
  confirmLabel,
  pendingLabel,
  pending = false,
  disabled = false,
  variant = 'secondary',
  onConfirm,
}: ConfirmActionProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const messageId = useId();

  // Focus goes back to the trigger, but not while it is disabled: after a
  // confirm that waits until the request has finished.
  const refocus = useRef<'none' | 'now' | 'after-pending'>('none');
  const sawPending = useRef(false);

  useEffect(() => {
    if (open || refocus.current === 'none') return;

    if (refocus.current === 'after-pending') {
      if (pending) sawPending.current = true;
      if (pending || !sawPending.current) return;
    }

    refocus.current = 'none';
    sawPending.current = false;

    // Something else (such as a freshly shown link) may have taken focus.
    const active = document.activeElement;
    if (!active || active === document.body) triggerRef.current?.focus();
  }, [open, pending]);

  const close = (confirmed: boolean) => {
    refocus.current = confirmed ? 'after-pending' : 'now';
    sawPending.current = false;
    setOpen(false);
  };

  if (!open) {
    return (
      <Button
        ref={triggerRef}
        variant={variant === 'danger' ? 'secondary' : variant}
        size="sm"
        pending={pending}
        disabled={disabled}
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => messageRef.current?.focus());
        }}
      >
        {pending && pendingLabel ? pendingLabel : label}
      </Button>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby={messageId}
      className="flex flex-col gap-3 rounded-md border border-stone-300 bg-stone-50 p-3"
      onKeyDown={(event) => {
        if (event.key === 'Escape') close(false);
      }}
    >
      <p
        id={messageId}
        ref={messageRef}
        tabIndex={-1}
        className="text-sm text-stone-800 outline-none"
      >
        {message}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant={variant}
          size="sm"
          disabled={disabled}
          onClick={() => {
            onConfirm();
            close(true);
          }}
        >
          {confirmLabel}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => close(false)}>
          {strings.bookings.confirm.cancel}
        </Button>
      </div>
    </div>
  );
}

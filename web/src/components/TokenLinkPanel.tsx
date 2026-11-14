import { useEffect, useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { strings } from '@/locales';

export type LinkKind = 'coordinator' | 'guest';

/**
 * The shareable link for a one-time token. The token sits in the URL fragment,
 * so it never reaches a server log. Callers keep the token in component state
 * only: not in the query cache, the URL or the console.
 */
function buildPublicLink(kind: LinkKind, token: string): string {
  return `${window.location.origin}/${kind}#token=${token}`;
}

export function TokenLinkPanel({
  kind,
  token,
  title,
  onDismiss,
  focusOnMount = false,
}: {
  kind: LinkKind;
  token: string;
  title?: string;
  onDismiss?: () => void;
  /** Moves focus to the panel, for when it appears after an action. */
  focusOnMount?: boolean;
}) {
  const text = strings.bookings.link;
  const inputId = useId();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'unavailable'>(
    'idle',
  );

  useEffect(() => {
    if (focusOnMount) panelRef.current?.focus();
  }, [focusOnMount]);

  const link = buildPublicLink(kind, token);
  const labelText =
    kind === 'coordinator' ? text.coordinatorLabel : text.guestLabel;

  const copy = async () => {
    if (!navigator.clipboard) {
      setCopyState('unavailable');
      return;
    }

    try {
      await navigator.clipboard.writeText(link);
      setCopyState('copied');
    } catch {
      setCopyState('unavailable');
    }
  };

  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      role="region"
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : labelText}
      className="flex flex-col gap-3 rounded-md border border-teal-200 bg-primary-subtle p-4 outline-none"
    >
      {title && (
        <p id={titleId} className="font-medium text-teal-900">
          {title}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="text-sm font-medium text-stone-800">
          {labelText}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id={inputId}
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
            className="h-10 min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-3 text-sm shadow-sm"
          />
          <Button variant="secondary" onClick={() => void copy()}>
            {copyState === 'copied' ? text.copied : text.copy}
          </Button>
        </div>
        {copyState === 'unavailable' && (
          <p role="status" className="text-sm text-stone-700">
            {text.copyUnavailable}
          </p>
        )}
      </div>
      <Alert variant="info" title={text.warning} />
      {onDismiss && (
        <div>
          <Button variant="ghost" size="sm" onClick={onDismiss}>
            {text.dismiss}
          </Button>
        </div>
      )}
    </div>
  );
}

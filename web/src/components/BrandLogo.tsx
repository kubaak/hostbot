import { cn } from '@/lib/cn';
import { strings } from '@/locales';

/** The doorway mark from the coming-soon page, followed by the app name. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 font-semibold tracking-tight',
        className,
      )}
    >
      <svg
        viewBox="0 0 32 36"
        aria-hidden="true"
        className="h-[1.15em] w-auto shrink-0 fill-none stroke-primary stroke-[2.5] [stroke-linecap:round] [stroke-linejoin:round]"
      >
        <path d="M5 33V15a11 11 0 0 1 22 0v18H5Z" />
        <path d="M13 33V14l10-4v23M18 22h.01" />
      </svg>
      <span>{strings.appName}</span>
    </span>
  );
}

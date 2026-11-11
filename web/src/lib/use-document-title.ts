import { useEffect } from 'react';
import { strings } from '@/locales';

/** Sets the tab title, which screen readers also announce on navigation. */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · ${strings.appName}`;
  }, [title]);
}

import { createContext, useContext } from 'react';
import type { Host } from '@/api/types';

/** Provided by HostLayout once the session has resolved to a host. */
export const CurrentHostContext = createContext<Host | null>(null);

/** The signed-in host. Only usable below HostLayout. */
export function useCurrentHost(): Host {
  const host = useContext(CurrentHostContext);

  if (!host) {
    throw new Error('useCurrentHost() must be used inside HostLayout');
  }

  return host;
}

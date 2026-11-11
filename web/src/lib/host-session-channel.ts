export const HOST_SESSION_CHANNEL = 'hostomat:host-session';

const SESSION_CHANGED = 'changed';

let channel: BroadcastChannel | null | undefined;

/**
 * One channel per tab. A BroadcastChannel doesn't receive its own messages,
 * so using it for both sending and listening keeps a tab from reacting to its
 * own announcements.
 */
function getChannel(): BroadcastChannel | null {
  if (channel === undefined) {
    channel =
      typeof BroadcastChannel === 'undefined'
        ? null
        : new BroadcastChannel(HOST_SESSION_CHANNEL);
  }

  return channel;
}

/**
 * Tells other tabs that this tab signed in or out, so they recheck the session
 * now rather than on their next focus. The message carries no data: each tab
 * asks the API who is signed in. A usability aid, not an authorization check.
 */
export function announceHostSessionChange(): void {
  getChannel()?.postMessage(SESSION_CHANGED);
}

export function subscribeToHostSessionChanges(
  listener: () => void,
): () => void {
  const current = getChannel();

  if (!current) return () => {};

  const onMessage = (event: MessageEvent) => {
    if (event.data === SESSION_CHANGED) listener();
  };

  current.addEventListener('message', onMessage);

  return () => current.removeEventListener('message', onMessage);
}

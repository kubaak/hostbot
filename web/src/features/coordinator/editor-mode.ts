import type { CoordinatorGuestRegistration } from '@/api/types';

/**
 * - `add`: a new registration, empty form (ADR 0004).
 * - `edit`: details the coordinator or host wrote, loaded for editing.
 * - `replace`: guest-written details, never loaded; an empty form whose save
 *   discards them.
 */
export type EditorMode = 'add' | 'edit' | 'replace';

/** The editor an existing registration offers, from its author. */
export function editorModeFor(
  registration: CoordinatorGuestRegistration,
): Exclude<EditorMode, 'add'> {
  return registration.author === 'guest' ? 'replace' : 'edit';
}

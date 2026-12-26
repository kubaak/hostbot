import type { CoordinatorGuestSlot } from '@/api/types';

/**
 * - `fill`: a pending registration, empty form.
 * - `edit`: details the coordinator or host wrote, loaded for editing.
 * - `replace`: guest-written details, never loaded; an empty form whose save
 *   discards them.
 */
export type EditorMode = 'fill' | 'edit' | 'replace';

/** The editor a slot offers, from its status and author. */
export function editorModeFor(slot: CoordinatorGuestSlot): EditorMode {
  if (slot.status === 'pending') return 'fill';
  // A submitted slot without an author counts as the guest's (fail closed).
  return slot.author === 'coordinator' || slot.author === 'host'
    ? 'edit'
    : 'replace';
}

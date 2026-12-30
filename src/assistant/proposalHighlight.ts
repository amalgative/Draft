/**
 * Transient highlight store for entities created or modified by an active AI
 * proposal while the drafter decides Keep / Discard (`plan.md` Phase 7.3).
 *
 * Keyed by `Drawing` via `WeakMap` so closed drawings are collected cleanly.
 */

export interface ProposalHighlight {
  readonly created: ReadonlySet<string>;
  readonly modified: ReadonlySet<string>;
}

const highlights = new WeakMap<object, ProposalHighlight>();
const listeners = new Set<() => void>();

const notify = (): void => {
  for (const fn of [...listeners]) fn();
};

/** Set or clear pending AI proposal highlights for `drawing`. */
export function setProposalHighlight(
  drawing: object,
  ids: { readonly created: readonly string[]; readonly modified: readonly string[] } | null,
): void {
  if (!ids || (ids.created.length === 0 && ids.modified.length === 0)) {
    if (!highlights.has(drawing)) return;
    highlights.delete(drawing);
    notify();
    return;
  }
  highlights.set(drawing, {
    created: new Set(ids.created),
    modified: new Set(ids.modified),
  });
  notify();
}

/** Read current pending AI proposal highlights for `drawing`, or null. */
export function proposalHighlightFor(drawing: object): ProposalHighlight | null {
  return highlights.get(drawing) ?? null;
}

/** Subscribe to proposal highlight changes across drawings. */
export function onProposalHighlightChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

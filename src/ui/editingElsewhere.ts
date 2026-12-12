/**
 * Is the caret somewhere the keys already belong?
 *
 * ⚠⚠ **ONE answer, because two callers ask it about the same keystroke.**
 * §10.1's capture — "a drafter typing at the drawing lands in the command line
 * without clicking it" — must not fire while a layer name is being renamed, and
 * a prompt that pulls the caret to itself must not either. Those are the same
 * question, and answering it twice is how one of them ends up treating a
 * `<textarea>` as empty space.
 *
 * ⚠ **A LEAF module: it imports nothing.** `CommandLine.tsx` once exported
 * constants that a command module imported, closing a cycle through the
 * registry — cold loads survived and every HMR update silently served the old
 * module. A shared predicate is exactly the kind of thing that gets imported
 * from everywhere, so it lives where it can pull nothing in behind it.
 */
export function editingElsewhere(): boolean {
  const el = document.activeElement as HTMLElement | null;
  return (
    !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)
  );
}

import type { NewFileOptions } from "../commands/file/newFileOptions";

/**
 * The seam between the NEW command and the window that asks for the setup.
 *
 * ⚠ **The same shape as `fileDialogRequest`, deliberately.** A command awaits a
 * promise; a mounted surface answers it. Two seams that do the same job in two
 * ways would be two things to learn and two places for the "nothing mounted"
 * case to be got wrong — and that case is the one that matters, because a
 * headless run must degrade to "cancelled" rather than to a hang.
 *
 * ⚠⚠ **NOT in `ui/common/`, and the gate there is what said so.** It was written
 * beside the chooser's seam out of symmetry, and `portable.test.ts` refused it:
 * a new-drawing setup carries §18 author tags, branch names and Draft's own unit
 * list, so it belongs to this application and cannot travel. The chooser's seam
 * can, because a path is a path. The two look alike and only one is portable —
 * exactly the distinction a rule enforced by a test can hold and a comment
 * cannot.
 */

type Listener = (resolve: (options: NewFileOptions | null) => void) => void;

let listener: Listener | null = null;

/** Mount the surface that answers. Returns its own unsubscribe. */
export function serveNewFile(fn: Listener): () => void {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

/**
 * Ask for a new drawing's setup. Resolves null if cancelled or unmounted.
 *
 * ⚠ Resolves NULL rather than throwing when nothing is mounted: a test or a
 * script has no window, and every caller already treats null as "the drafter
 * said no" and stops.
 */
export function requestNewFile(): Promise<NewFileOptions | null> {
  const fn = listener;
  if (!fn) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    fn((options) => {
      if (done) return;
      done = true;
      resolve(options);
    });
  });
}

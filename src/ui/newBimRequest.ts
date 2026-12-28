import type { NewBimOptions } from "../commands/file/newBimOptions";

type Listener = (resolve: (options: NewBimOptions | null) => void) => void;

let listener: Listener | null = null;

/** Mount the surface that answers `file.newBim` setup prompts. Returns its unsubscribe. */
export function serveNewBim(fn: Listener): () => void {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

/** Whether a UI dialog is currently mounted to answer `file.newBim`. */
export function hasNewBimServer(): boolean {
  return listener !== null;
}

/** Ask for a new BIM project's setup. Resolves null if cancelled or unmounted. */
export function requestNewBim(): Promise<NewBimOptions | null> {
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

import type { BaseUnit, LengthType } from "../engine/units/units";

export interface NewSystemOptions {
  name: string;
  category: string;
  lengthType: LengthType;
  baseUnit: BaseUnit;
}

type Listener = (resolve: (options: NewSystemOptions | null) => void) => void;

let listener: Listener | null = null;

/** Mount the surface that answers `file.newSystem` setup prompts. Returns its unsubscribe. */
export function serveNewSystem(fn: Listener): () => void {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

/** Whether a UI dialog is currently mounted to answer `file.newSystem`. */
export function hasNewSystemServer(): boolean {
  return listener !== null;
}

/** Ask for a new system definition's setup. Resolves null if cancelled or unmounted. */
export function requestNewSystem(): Promise<NewSystemOptions | null> {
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

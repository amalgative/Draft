/**
 * The Assistant panel's conversation: the questions asked about one drawing,
 * the text waiting in its input, and whether its input should take the caret.
 *
 * ⚠⚠ **A STORE OUTSIDE REACT, because three doors write it and only one of
 * them is a component.** A question reaches the assistant from the panel's own
 * field, from a command-line line that starts with a backtick
 * (`commands/askPrefix.ts`), and from `ASSISTANT`'s own prompt. The panel's
 * input used to be React state — so a question typed anywhere else could not be
 * put into it, and a question that could not be sent was simply gone.
 *
 * ⚠ **Keyed by DRAWING**, for §7.3's reason: consent is per drawing, and so is
 * what was asked about it. Two open drawings keep two conversations; a closed
 * one is collected with it (a `WeakMap`).
 *
 * ⚠ Pure but for its own state. No session, no fetch, no React.
 */

export interface AskedLine {
  readonly question: string;
  /**
   * ⚠ `false` when the assistant could not take the question — no provider
   * ready, no key, no consent. **It is kept anyway**, which is the point of
   * recording it: the command line explains why, and the panel keeps the words.
   */
  readonly sent: boolean;
}

export interface AskThread {
  readonly lines: readonly AskedLine[];
  /** What the panel's input holds. ⚠ An unsent question is put back here. */
  readonly draft: string;
  /** ⚠ A request, consumed once by `takeAskFocus`; see there. */
  readonly focusWanted: boolean;
}

/**
 * ⚠ A cap, for §10.4's reason: a log nobody bounds is a log that eventually
 * costs something. Fifty questions about one drawing is a long afternoon.
 */
export const ASK_THREAD_KEPT = 50;

const EMPTY: AskThread = { lines: [], draft: "", focusWanted: false };
const threads = new WeakMap<object, AskThread>();
const listeners = new Set<() => void>();

const put = (owner: object, next: AskThread): void => {
  threads.set(owner, next);
  for (const fn of [...listeners]) fn();
};

/** The conversation about `owner` (a `Drawing`). Never null: an empty one if nothing was asked. */
export const askThread = (owner: object): AskThread => threads.get(owner) ?? EMPTY;

/**
 * Put a question into the conversation.
 *
 * ⚠⚠ **An UNSENT question also becomes the draft**, so it is in the input when
 * the panel can take it — the drafter does not have to type it twice. A SENT
 * one clears a draft that was the same words, and leaves any other draft alone:
 * the drafter may have started the next question already.
 */
export function recordQuestion(owner: object, question: string, sent: boolean): void {
  const was = askThread(owner);
  const lines = [...was.lines, { question, sent }].slice(-ASK_THREAD_KEPT);
  const draft = !sent ? question : was.draft === question ? "" : was.draft;
  put(owner, { ...was, lines, draft });
}

/** The panel's input, typed into. */
export function setAskDraft(owner: object, draft: string): void {
  const was = askThread(owner);
  if (was.draft === draft) return;
  put(owner, { ...was, draft });
}

/** Ask for the panel's input to take the caret — a bare backtick at the command line. */
export function requestAskFocus(owner: object): void {
  put(owner, { ...askThread(owner), focusWanted: true });
}

/**
 * Consume a focus request: true once per request.
 *
 * ⚠⚠ **CONSUMED whether or not the caret could actually move.** The panel asks
 * this only once it knows whether its input is enabled; a request left pending
 * because the input was disabled would fire minutes later, when a probe
 * finished, and pull the caret out of whatever the drafter was doing then.
 * ⚠ It does not notify: the panel is already rendering when it asks.
 */
export function takeAskFocus(owner: object): boolean {
  const was = askThread(owner);
  if (!was.focusWanted) return false;
  threads.set(owner, { ...was, focusWanted: false });
  return true;
}

/** Called on every change to any conversation. Returns the unsubscribe. */
export function onAskThreadChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

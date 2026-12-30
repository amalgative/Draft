import type { AskAttachment, ProviderId } from "./providers";

/**
 * The Assistant panel's conversation: the questions asked about one drawing,
 * the structured responses received, queued image attachments, the draft text
 * waiting in its input, and whether its input should take the caret.
 *
 * Keyed by DRAWING (`WeakMap`), matching §7.3's per-drawing consent boundary.
 */

export interface AskedLine {
  readonly question: string;
  /** `false` when the assistant could not take the question. */
  readonly sent: boolean;
}

export interface AssistantResponseEntry {
  readonly provider: ProviderId;
  readonly note: string | null;
  readonly commands: readonly string[];
  readonly outputs: readonly string[];
  readonly mutated: boolean;
}

export interface AskProgressState {
  readonly round: number;
  readonly maxRounds: number;
  readonly phase: "asking" | "inspecting" | "capturing" | "applying";
}

export interface PendingProposalDiff {
  readonly steps: number;
  readonly createdCount: number;
  readonly modifiedCount: number;
  readonly commands: readonly string[];
  readonly layers: readonly { readonly name: string; readonly count: number }[];
}

export interface AskThread {
  readonly lines: readonly AskedLine[];
  readonly responses: readonly AssistantResponseEntry[];
  readonly attachments: readonly AskAttachment[];
  /** What the panel's input holds. An unsent question is put back here. */
  readonly draft: string;
  /** Consumed once by `takeAskFocus`. */
  readonly focusWanted: boolean;
  /** Live multi-round agent progress indicator, or `null` when idle. */
  readonly progress: AskProgressState | null;
  /** Diff breakdown of the currently pending Keep/Discard proposal, or `null`. */
  readonly pendingDiff: PendingProposalDiff | null;
}

export const ASK_THREAD_KEPT = 50;
export const MAX_ASK_ATTACHMENTS = 4;

const EMPTY: AskThread = {
  lines: [],
  responses: [],
  attachments: [],
  draft: "",
  focusWanted: false,
  progress: null,
  pendingDiff: null,
};
const threads = new WeakMap<object, AskThread>();
const listeners = new Set<() => void>();

const put = (owner: object, next: AskThread): void => {
  threads.set(owner, next);
  for (const fn of [...listeners]) fn();
};

/** The conversation about `owner` (a `Drawing`). Never null. */
export const askThread = (owner: object): AskThread => threads.get(owner) ?? EMPTY;

/** Put a question into the conversation. */
export function recordQuestion(owner: object, question: string, sent: boolean): void {
  const was = askThread(owner);
  const lines = [...was.lines, { question, sent }].slice(-ASK_THREAD_KEPT);
  const draft = !sent ? question : was.draft === question ? "" : was.draft;
  put(owner, { ...was, lines, draft });
}

/** Record an executed assistant response alongside the conversation thread. */
export function recordResponse(owner: object, entry: AssistantResponseEntry): void {
  const was = askThread(owner);
  const responses = [...was.responses, entry].slice(-ASK_THREAD_KEPT);
  put(owner, { ...was, responses });
}

/** Queue an image/sketch/viewport attachment (capped at `MAX_ASK_ATTACHMENTS`). */
export function addAttachment(owner: object, attachment: AskAttachment): boolean {
  const was = askThread(owner);
  if (was.attachments.length >= MAX_ASK_ATTACHMENTS) return false;
  put(owner, { ...was, attachments: [...was.attachments, attachment] });
  return true;
}

/** Remove one queued attachment by id. */
export function removeAttachment(owner: object, id: string): void {
  const was = askThread(owner);
  const next = was.attachments.filter((a) => a.id !== id);
  if (next.length === was.attachments.length) return;
  put(owner, { ...was, attachments: next });
}

/** Consume and return all queued attachments for the next prompt. */
export function takeAttachments(owner: object): readonly AskAttachment[] {
  const was = askThread(owner);
  if (was.attachments.length === 0) return [];
  const taken = was.attachments;
  put(owner, { ...was, attachments: [] });
  return taken;
}

/** Clear all queued attachments for a drawing. */
export function clearAttachments(owner: object): void {
  const was = askThread(owner);
  if (was.attachments.length === 0) return;
  put(owner, { ...was, attachments: [] });
}

/** Compact multi-turn conversation summary for prompt context injection. */
export function recentConversationContext(owner: object, maxTurns = 6): string {
  const was = askThread(owner);
  const sentQuestions = was.lines.filter((l) => l.sent).slice(-maxTurns);
  const recentResponses = was.responses.slice(-maxTurns);
  if (!sentQuestions.length && !recentResponses.length) return "";
  const parts: string[] = [];
  for (let i = 0; i < Math.max(sentQuestions.length, recentResponses.length); i++) {
    const q = sentQuestions[i];
    if (q) parts.push(`User: ${q.question.slice(0, 240)}`);
    const r = recentResponses[i];
    if (r) {
      const cmdPart = r.commands.length ? ` [${r.commands.join(", ")}]` : "";
      const notePart = r.note ? ` ${r.note.slice(0, 200)}` : "";
      parts.push(`Assistant${cmdPart}:${notePart}`);
    }
  }
  return parts.join("\n");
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

/** Consume a focus request: true once per request. */
export function takeAskFocus(owner: object): boolean {
  const was = askThread(owner);
  if (!was.focusWanted) return false;
  threads.set(owner, { ...was, focusWanted: false });
  return true;
}

/** Update live multi-round agent progress pill state. */
export function setAskProgress(owner: object, progress: AskProgressState | null): void {
  const was = askThread(owner);
  if (was.progress === progress) return;
  put(owner, { ...was, progress });
}

/** Update diff metadata for the pending Keep/Discard proposal card. */
export function setPendingDiff(owner: object, pendingDiff: PendingProposalDiff | null): void {
  const was = askThread(owner);
  if (was.pendingDiff === pendingDiff) return;
  put(owner, { ...was, pendingDiff });
}

/** Called on every change to any conversation. Returns the unsubscribe. */
export function onAskThreadChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

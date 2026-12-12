import { failureText } from "../failureText";

/**
 * **What a failure SAYS, for a sentence that quotes it** — the message, not
 * `String(err)`.
 *
 * ⚠⚠ `String(new Error("x"))` is `"Error: x"`, so every refusal that quoted
 * a caught error read *"Save failed: Error: …"* — the JavaScript class name
 * inside a drafter's sentence, in English whatever the language (found by the
 * 0.6.4 browser drive test, 2026-09-23). The frame already says it failed;
 * the class name adds nothing a drafter can act on.
 *
 * ⛔ **And since 0.6.7 an ENGINE's exception says Draft's clause instead of the
 * engine's** — `failureText`, which this is: *"LINE failed: Type error"* was
 * the engine talking to a drafter.
 *
 * ⚠ A thrown non-Error (a string, a Tauri `invoke` rejection, which is the
 * Rust side's message as a plain string) is shown as it is.
 *
 * ▶ `exportNamesAndErrors.test.ts` holds `src/commands` to it: no `String(err)`
 * substituted into a catalogue sentence.
 */
export function errorText(err: unknown): string {
  return failureText(err);
}

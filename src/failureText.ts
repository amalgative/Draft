import { t } from "./i18n/t";

/**
 * ⛔⛔ **An ENGINE's exception is not a sentence** — `TypeError`, `RangeError`
 * and the rest of the language's own, whose message is whatever the engine
 * says: *"Type error"* in WebKitGTK, *"Cannot read properties of undefined
 * (reading 'x')"* in V8, in English whatever the drafter's language.
 *
 * ⚠ Everything ELSE keeps its words: a host call's rejection is the
 * platform's message as a string (*"No such file or directory"*), and Draft's
 * own `Error`s mostly carry a catalogue sentence (`browserFiles.refuse.…`).
 * Only the engine's own classes are the text a drafter must never see.
 *
 * ⚠ At the top of `src/`, rather than beside `errorText` in `commands/`, so the
 * layers below commands — `io/`, `ipc/`, `recovery/`, `state/` — can use it
 * without reaching up; and not in `i18n/`, which the catalogue's consumer
 * census skips, so its key would read as unused.
 */
export function isEngineError(err: unknown): boolean {
  return (
    err instanceof TypeError ||
    err instanceof RangeError ||
    err instanceof SyntaxError ||
    err instanceof ReferenceError ||
    err instanceof EvalError ||
    err instanceof URIError
  );
}

/**
 * **What a failure SAYS, for a sentence that quotes it.**
 *
 * - an ENGINE's exception: Draft's own clause (`error.unexpected`), and the
 *   engine's text to the console — the only log a desktop build has, so a
 *   report can still name the fault (found 2026-10-20: *"Could not read …:
 *   Type error"*);
 * - any other `Error`: its message — `String(new Error("x"))` is `"Error: x"`,
 *   the class name inside a drafter's sentence;
 * - anything else (a host rejection is a plain string): as it is.
 */
export function failureText(err: unknown): string {
  if (isEngineError(err)) {
    console.error(err);
    return t("error.unexpected");
  }
  if (err instanceof Error) return err.message || err.name;
  return String(err);
}

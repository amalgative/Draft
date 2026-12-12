import { t } from "../../i18n/t";
import { isEngineError } from "../../failureText";
import { errorText } from "../errorText";

/** `failureText`'s test, re-exported for the readers that named it here. */
export { isEngineError };

/**
 * IMPORT's and OPEN's *"Could not read {path}: …"* — with the platform's words
 * where there are some, and a sentence of Draft's own where the failure is
 * the ENGINE's (found 2026-10-20: *"Could not read …: Type error"*).
 *
 * ⚠ A whole sentence rather than `errorText`'s clause in the `{error}` slot:
 * this one can say that the drawing was not changed, which a generic clause
 * cannot. The engine's text still goes to the console.
 */
export function couldNotReadMessage(path: string, err: unknown): string {
  if (isEngineError(err)) {
    console.error(`reading ${path}:`, err);
    return t("file.refuse.couldNotReadUnexpected", { path });
  }
  return t("file.refuse.couldNotRead", { path, error: errorText(err) });
}

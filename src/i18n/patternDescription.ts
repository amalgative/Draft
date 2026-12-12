import type { PatternDescription } from "../engine/hatch/pattern";
import { t } from "./t";

/**
 * The drafter-facing description of a hatch pattern, in the active language
 * where there is one to be had.
 *
 * ⚠⚠ **`entityTypeName`'s shape, and for its reason.** The engine holds the
 * DATA — a catalogue key for a shipped pattern, the author's prose for an
 * imported one — and this resolves it for READING only. Putting `t` inside
 * `pattern.ts` would give the geometry module a runtime dependency on the
 * catalogue for the sake of one string; it imports `StringKey` as a type and
 * nothing else, and that is worth keeping.
 *
 * ⛔ **An imported description is returned VERBATIM and untranslated, on
 * purpose.** It is whatever language the firm that wrote the `.pat` file used.
 * Pretending otherwise would mean inventing a key for prose nobody has
 * translated — the shape the i18n census exists to catch.
 */
export const patternDescription = (d: PatternDescription): string =>
  d.kind === "key" ? t(d.key) : d.text;

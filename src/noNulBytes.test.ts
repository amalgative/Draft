import { describe, expect, it } from "vitest";

/**
 * No source file contains a literal NUL byte.
 *
 * ⚠⚠ **Written because one got in, in the session that added `tableKey`.** A NUL
 * pasted into a template literal made `versionLog.ts` read as BINARY to `grep`,
 * `file` and everything else that samples for one — so the file was silently
 * unsearchable while compiling cleanly and passing every one of its tests.
 *
 * ⚠ **The same trap is documented in the collaboration server**, whose
 * `sync-core/collection.ts` records that its neighbour *"had five literal NUL bytes
 * in it and could not be grepped"*, from a composite key built as
 * `docId + NUL + markupId`. That repo has a gate for it; Draft did not, and the
 * trap arrived here by a completely unrelated route. **Twice across the family is
 * the threshold this repo sets for writing a gate rather than a note.**
 *
 * ⚠ **The byte is CONSTRUCTED rather than written**, and that is not fussiness: a
 * gate containing a literal NUL in order to search for one would flag its own file
 * on the first run, and the obvious fix — excluding itself — is how a sweep starts
 * having exceptions.
 */
const NUL = String.fromCharCode(0);

const SOURCES = import.meta.glob("./**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

describe("source files are text", () => {
  it("contains no literal NUL byte", () => {
    const offenders = Object.entries(SOURCES)
      .filter(([, text]) => text.includes(NUL))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });

  it("and the sweep can actually SEE a NUL, rather than passing vacuously", () => {
    // ⚠ The vacuity guard. A sweep whose detector is broken reports a clean repo
    // forever — which is exactly how the byte survived long enough to be committed.
    expect(`a${NUL}b`.includes(NUL)).toBe(true);
    // And it is reading real files rather than an empty glob.
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
  });
});

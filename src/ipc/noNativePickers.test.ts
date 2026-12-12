import { describe, expect, it } from "vitest";

/**
 * No surface opens the PLATFORM's file dialog.
 *
 * ⚠⚠ **Because a survey missed one, and the survey was mine.** Four pickers were
 * converted to Draft's own chooser by sweeping `ipc/commands.ts` — and a fifth,
 * `pickImportFile`, lives in `io/convert/host.ts`, so the sweep never saw it.
 * `DWGIN` and `IDENTIFY` went on opening a GTK dialog after every other route
 * had stopped, which would have read as a bug in whichever of the two a drafter
 * met first rather than as the leftover it was.
 *
 * ⚠ **A grep is the right shape here** precisely because the failure was "I
 * looked in one place". The import is the thing that cannot hide: a native
 * dialog needs `@tauri-apps/plugin-dialog`, wherever the caller lives.
 *
 * ⚠ The SAVE side of that plugin is not in question — nothing in Draft uses it
 * either, and if a future file needs one it should add itself to `ALLOWED` with
 * a reason rather than quietly reintroducing a second kind of dialog.
 */

const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Files permitted to reach for the platform dialog. Empty, and meant to stay so. */
const ALLOWED: string[] = [];

describe("every file dialog is Draft's own", () => {
  it("⚠ the sweep is actually reading something", () => {
    // The vacuity guard: a glob that matched nothing would pass the test below
    // by finding no files at all, which is how a sweep lies.
    const files = Object.keys(SOURCES);
    expect(files.length, "no source files scanned").toBeGreaterThan(200);
    expect(
      files.some((f) => f.includes("convert/host")),
      "the file the original survey missed must be in range",
    ).toBe(true);
  });

  it("nothing imports the platform's dialog plugin", () => {
    const offenders = Object.entries(SOURCES)
      .filter(([name]) => !name.endsWith(".test.ts") && !ALLOWED.some((a) => name.includes(a)))
      .filter(([, text]) => /from\s+["']@tauri-apps\/plugin-dialog["']/.test(text))
      .map(([name]) => name);
    expect(offenders, "a native file dialog, where Draft has its own").toEqual([]);
  });
});

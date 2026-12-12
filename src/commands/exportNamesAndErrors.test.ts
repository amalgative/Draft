import { describe, expect, it } from "vitest";
import { exportBaseName, documentLabel } from "../state/documents";
import { errorText } from "./errorText";
import { t } from "../i18n/t";
import { Drawing } from "../engine/scene/drawing";
import { plotFileName } from "./layout/writePlot";

/**
 * ## Two defects from the 0.6.4 browser drive test (2026-09-23)
 *
 * **D6** — OPEN `drive-save-Drawing1.amdr` (its drawing was created as
 * `Drawing1`), and the tab read the FILE's name while DWGOUT offered
 * `Drawing1.dwg`. Every export's default was `drawing.name`, the name stored
 * inside the file.
 *
 * **"Save failed: Error: …"** — `String(err)` substituted into a sentence
 * prints the JavaScript class name.
 *
 * ⚠ Each is held TWO ways: the function's behaviour, and a census of
 * `src/commands` for the call form that caused it — because the defect was a
 * pattern at a dozen sites, and the thirteenth would be written the old way.
 */

const SOURCES: Record<string, string> = import.meta.glob("./**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Source with comments and nothing else removed — a note may quote the old form. */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const commandFiles = () =>
  Object.entries(SOURCES).filter(([name]) => !name.endsWith(".test.ts") && !name.endsWith("errorText.ts"));

describe("⛔ D6 — an export offers the name the TAB shows, not the one inside the file", () => {
  it("a drawing opened from a file is offered under the FILE's name", () => {
    const d = new Drawing("d", "Drawing1");
    d.filePath = "fsa:k3/drive-save-Drawing1.amdr";
    expect(exportBaseName(d)).toBe("drive-save-Drawing1");
    expect(exportBaseName(d)).toBe(documentLabel(d));
    expect(plotFileName(exportBaseName(d), "Sheet 1", 1)).toMatch(/^drive-save-Drawing1/);
  });

  it("⚠ a drawing with no file keeps its own name — nothing changes for a new drawing", () => {
    expect(exportBaseName(new Drawing("d", "Drawing3"))).toBe("Drawing3");
  });

  it("⛔ no default file name in src/commands is built from `drawing.name`", () => {
    const files = commandFiles();
    expect(files.length, "the census read nothing").toBeGreaterThan(100);
    const offenders = files.flatMap(([name, text]) =>
      code(text)
        .split("\n")
        .map((line, i) => ({ line, at: `${name}:${i + 1}` }))
        .filter(({ line }) => /\$\{\s*(ctx\.)?drawing\.name\s*\}\s*[.-]|plotFileName\(\s*(ctx\.)?drawing\.name\b/.test(line))
        .map(({ at }) => at),
    );
    expect(offenders, "a default file name from the name INSIDE the file — use exportBaseName").toEqual([]);
  });
});

describe("⛔ a caught error is quoted by its MESSAGE, never as `Error: …`", () => {
  it("errorText", () => {
    expect(errorText(new Error("disk full"))).toBe("disk full");
    // ⚠ Until 0.6.7 an ENGINE's exception was quoted too — `"Failed to fetch"`
    // here. It is Draft's own clause now (`failureText`); the engine's goes to
    // the console.
    const was = console.error;
    console.error = () => {};
    try {
      expect(errorText(new TypeError("Failed to fetch"))).toBe(t("error.unexpected"));
    } finally {
      console.error = was;
    }
    expect(errorText("the Rust side said no")).toBe("the Rust side said no");
    expect(errorText(Object.assign(new Error(""), { name: "AbortError" }))).toBe("AbortError");
  });

  it("⛔ no `String(err)` is substituted into a catalogue sentence in src/commands", () => {
    const offenders = commandFiles().flatMap(([name, text]) =>
      code(text)
        .split("\n")
        .map((line, i) => ({ line, at: `${name}:${i + 1}` }))
        .filter(({ line }) => /\bt(Plural)?\(\s*"/.test(line) && /String\(\s*(err|error|e)\s*\)/.test(line))
        .map(({ at }) => at),
    );
    expect(offenders, "String(err) prints `Error: …` — use errorText").toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { Drawing } from "./engine/scene/drawing";
import { documentLabel } from "./state/documents";
import { plotStampIdentity } from "./commands/layout/plotStampIdentity";
import { planSet } from "./commands/layout/plotSet";
import { packageDrawing } from "./io/transmittal";
import { exportBaseName } from "./state/documents";

/**
 * ⛔⛔ **`drawing.name` is the name stored INSIDE the file, not the one the
 * drafter sees** (ruled 2026-10-21, after CLOSE's echo — DRIVE nd1). It is the
 * `DrawingN` a document was made as, and no SAVE AS changes it; the tab reads
 * `documentLabel` — the file, then a `displayName`, then the stored name. So a
 * drawing saved as `inch.amdr` was stamped "Drawing2" on its plots, offered in
 * PUBLISH's preset list as "Drawing2" when unsaved, packaged as *"Transmittal
 * for: Drawing2"*, and its node graph saved as `Drawing2.graph.txt`.
 *
 * ⚠ The census reads every source file for a READ of `drawing.name` and holds
 * each to the list below, with its reason. A new one fails until somebody says
 * why it is not the label.
 */
const SOURCES: Record<string, string> = import.meta.glob(["./**/*.ts", "./**/*.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Comments blanked, so a NOTE quoting `drawing.name` is not a read. */
const code = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => m.replace(/./g, " "))
    .replace(/([^:"'`])\/\/[^\n]*/g, "$1");

/**
 * Where reading the STORED name is right, and why. ⚠ By file: a second read in
 * one of these files is not caught, which is the stated limit of this census.
 */
const ALLOWED: Record<string, string> = {
  "state/documents.ts": "`documentLabel`'s own last resort: a drawing with no file and no displayName IS its name",
  "io/amdr.ts": "writing the stored name into the file — the field itself",
  "commands/file/templateCommands.ts": "the name KEPT across `adoptFrom` — identity, restored, never shown from here",
  "bridge/discovery.ts": "a driver's identity record beside the id — machine-facing, not drafter text",
  "bridge/geometry.ts": "a driver's identity record beside the id — machine-facing, not drafter text",
  "ui/PublishWindow.tsx": "the preset choice's `from` KEY (path, or name for an unsaved tab) — identity; its `label` is `documentLabel`",
  "engine/export/mesh.ts":
    "the STL/OBJ solid NAME inside the exported file — the format's own model name; the FILE is named by `exportBaseName`",
  "io/stepExport.ts":
    "the STEP PRODUCT name inside the exported file — the format's own model name; the FILE is named by `exportBaseName`",
  "bim/views/publish.ts":
    "cloning the Drawing instance with its own identity for PDF sheet publishing — never rendered as a label",
};

describe("⛔⛔ census: no drafter-facing text reads the STORED name", () => {
  const files = Object.entries(SOURCES)
    .filter(([p]) => !/\.test\.tsx?$/.test(p) && !p.includes("__fixtures__") && !p.startsWith("./testing/"))
    .map(([p, text]) => [p.replace(/^\.\//, ""), code(text)] as const);
  const reads = files.flatMap(([p, text]) =>
    text
      .split("\n")
      .map((line, i) => ({ line, at: `${p}:${i + 1}`, p }))
      // A READ: `drawing.name` not followed by an assignment.
      .filter(({ line }) => /\bdrawing\.name\b(?!\s*=[^=])/.test(line)),
  );

  it("⚠ the census reads something", () => {
    expect(files.length).toBeGreaterThan(500);
    expect(reads.some((r) => r.p === "state/documents.ts"), "the scan is blind").toBe(true);
  });

  it("⛔ every read is allowed, with its reason", () => {
    expect(reads.filter((r) => !(r.p in ALLOWED)).map((r) => `${r.at}  ${r.line.trim()}`)).toEqual([]);
  });

  it("⚠ every allowance is still needed", () => {
    expect(Object.keys(ALLOWED).filter((f) => !reads.some((r) => r.p === f))).toEqual([]);
  });
});

/** Saved as `inch.amdr`; still `Drawing2` inside. */
function savedAsInch(): Drawing {
  const d = new Drawing("d2", "Drawing2");
  d.filePath = "/work/inch.amdr";
  expect(documentLabel(d), "the fixture's tab does not read inch").toBe("inch");
  return d;
}

describe("⛔ each surface names the drawing as its tab does", () => {
  it("the plot stamp: the tab's name, and no login", () => {
    expect(plotStampIdentity(savedAsInch())).toEqual({ drawingName: "inch", login: "" });
  });

  it("⛔ a SET's stamp, through `planSet`: 'inch', not 'Drawing2', and not the author tag", () => {
    const d = savedAsInch();
    const sheet = d.addLayout("A-101", { width: 36, height: 24 }, "layout:A-101");
    d.setLayoutIssue(sheet.id, undefined, {
      paperIs: "sheet",
      scaleMode: { kind: "actual" },
      areaId: "sheet",
      monochrome: false,
      stamp: { enabled: true, drawingName: true, login: true },
    });
    const r = planSet(d, [d.layout(sheet.id)!], { pointsPerPaperUnit: 72, unit: "inches", unitName: "in" });
    expect("plans" in r, JSON.stringify(r)).toBe(true);
    const values = (r as { plans: { options: { stampValues?: { drawingName?: string; login?: string } } }[] }).plans[0]!
      .options.stampValues;
    expect(values?.drawingName).toBe("inch");
    expect(values?.login).toBe("");
  });

  it("the transmittal manifest names the drawing by the title its caller gives", async () => {
    const d = savedAsInch();
    const t = await packageDrawing({
      drawing: d,
      title: exportBaseName(d),
      drawingFile: { name: "/work/inch.amdr", bytes: new Uint8Array([1]) },
      read: async () => new Uint8Array(),
    });
    const text = new TextDecoder("latin1").decode(t.zip);
    expect(text).toContain("Transmittal for: inch");
    expect(text).not.toContain("Drawing2");
  });
});

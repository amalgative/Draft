import { describe, expect, it } from "vitest";
import { PUBLISH_NOTE_CLASS, publishList, type PublishIo, type PublishResult } from "./publish";
import { echoPublished } from "./publishCommand";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, makeText } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { serialize } from "../../io/amdr";
import type { PublishList } from "../../io/publishList";
import { setLanguageSource, resetLanguageSource } from "../../i18n/t";
import source from "./publish.ts?raw";

/**
 * ⛔ **PUBLISH said every note in red** — a font substitution on a sheet with no
 * text exactly as loud as a reference missing from the issue (DRIVE nd1). Ruled
 * 2026-10-21: harmless notes grey, as PLOT says the same notes on its success
 * line; real problems red. Each note carries its class FROM ITS SOURCE
 * (`PUBLISH_NOTE_CLASS`), and the command line and the window both echo
 * through `echoPublished`, so the two doors class a note the same way.
 */

const A = "/jobs/x/plans.amdr";

function sheetDrawing(withText: boolean): Drawing {
  const d = new Drawing("plans", "plans");
  const sheet = d.addLayout("A-101", { width: 36, height: 24 }, "layout:A-101");
  d.setActiveSpace(sheet.id);
  d.add(makeLine(d.nextId(), pt(1, 1), pt(35, 23), d.activeLayer));
  if (withText) {
    // A family the standard fourteen do not name and no host font answers in a
    // test: it plots in a look-alike, and the composer SAYS so.
    d.setTextStyles(d.textStyles().map((st, i) => (i === 0 ? { ...st, font: "Probe Face, sans-serif" } : st)) as never);
    d.add(makeText(d.nextId(), pt(2, 2), "TITLE", 0.5, d.activeLayer));
  }
  return d;
}

function io(file: Drawing, over: Partial<PublishIo> = {}): PublishIo {
  return {
    readDrawing: async (p) => (p === A ? JSON.stringify(serialize(file)) : null),
    openDrawing: async () => null,
    writeFile: async () => {},
    stagingPath: async (n) => n,
    spool: async () => ({ ok: true, message: "" }),
    canSpool: () => true,
    printInBrowser: async () => "dialog",
    reloadReferences: async () => [],
    now: () => new Date(2026, 9, 21),
    ...over,
  };
}

const LIST: PublishList = {
  name: "Issue",
  entries: [{ drawing: A, sheetId: "layout:A-101", sheet: "A-101", enabled: true }],
  settings: { kind: "each" },
  output: { kind: "pdf", pdf: "combined", path: "/out/x.pdf" },
};

/** Comments blanked, so a NOTE about `note(` is not a call. */
const code = source
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
  .replace(/^[ \t]*\/\/.*$/gm, (m) => m.replace(/./g, " "));

describe("⛔⛔ census: every note PUBLISH can carry has a class", () => {
  /** Every `note(…, "source")` and `publishNote(…, "source")` — calls across lines too. */
  const named = [...code.matchAll(/\b(?:note|publishNote)\(([^()]|\([^()]*\))*?,\s*"(\w+)"\s*\)/g)].map((m) => m[2]!);

  it("⚠ the scan finds the sites it must", () => {
    expect(named.length, "no classed note sites found — the scan is blind").toBeGreaterThanOrEqual(6);
  });

  it("⛔ every source a note names is classed", () => {
    expect(named.filter((s) => !(s in PUBLISH_NOTE_CLASS))).toEqual([]);
  });

  it("⚠ every class is a source something uses — no class kept for a note that went", () => {
    expect(Object.keys(PUBLISH_NOTE_CLASS).filter((k) => !named.includes(k))).toEqual([]);
  });

  it("⛔ nothing writes a note into the result except through `record`", () => {
    // `record` is the one push; a second would be a note with no source.
    expect([...code.matchAll(/\bnotes\.push\(/g)].length).toBe(1);
    // ⚠ And the composer's strings never pass through unclassed: every read of
    // a composition's `degraded` is the loop that classes it.
    const reads = [...code.matchAll(/\br\.degraded\b/g)].length;
    const classed = [...code.matchAll(/for \(const d of r\.degraded\) note\(d, "composer"\);/g)].length;
    expect(reads).toBeGreaterThan(0);
    expect(classed).toBe(reads);
  });

  it("⚠ the classes are the ruling's", () => {
    expect(PUBLISH_NOTE_CLASS).toEqual({
      unsavedTab: "warning",
      referenceReload: "warning",
      border: "note",
      setWindow: "note",
      composer: "note",
    });
  });
});

describe("⛔ each note arrives with its class, and is echoed in it", () => {
  /** What `echoPublished` said, as [kind, text]. */
  const echoed = (r: PublishResult) => {
    const out: [string | undefined, string][] = [];
    echoPublished({ echo: (text: string, kind?: string) => void out.push([kind, text]) } as never, r);
    return out;
  };

  it("⛔ a font substitution (the composer) is a NOTE, echoed grey", async () => {
    setLanguageSource(() => "en-US");
    try {
      const r = await publishList(LIST, null, { io: io(sheetDrawing(true)) });
      expect(r.ok, r.message).toBe(true);
      const fonts = r.notes.filter((n) => /font|face/i.test(n.text));
      expect(fonts.length, "the premise: a text in a non-standard face yields a font note").toBeGreaterThan(0);
      for (const n of fonts) expect(n.kind, n.text).toBe("note");
      for (const [kind, text] of echoed(r)) if (fonts.some((n) => n.text === text)) expect(kind, text).toBe("info");
    } finally {
      resetLanguageSource();
    }
  });

  it("⛔ a reference that would not reload is a WARNING, echoed red", async () => {
    const failed = "Reference site.dwg could not be found.";
    const r = await publishList(LIST, null, { io: io(sheetDrawing(false), { reloadReferences: async () => [failed] }) });
    expect(r.notes).toContainEqual({ text: failed, kind: "warning" });
    expect(echoed(r)).toContainEqual(["error", failed]);
  });

  it("⚠ an unsaved tab is a WARNING, echoed red", async () => {
    const tab = sheetDrawing(false);
    tab.add(makeLine(tab.nextId(), pt(0, 0), pt(1, 1), tab.activeLayer));
    const r = await publishList(LIST, null, {
      io: io(sheetDrawing(false), { openDrawing: async (p) => (p === A ? { drawing: tab, baseUnit: "inches" } : null) }),
    });
    const unsaved = r.notes.filter((n) => n.text.includes("NOT included"));
    expect(unsaved).toHaveLength(1);
    expect(unsaved[0]!.kind).toBe("warning");
    expect(echoed(r)).toContainEqual(["error", unsaved[0]!.text]);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandContext, StringRequest, StringResult } from "../types";
import {
  OPEN_DOORS,
  becomesSaveTarget,
  doorFor,
  kindMatchesName,
  openDrawingAt,
  ownFormat,
  saveCommand,
  saveKindProblem,
  systemOpenLines,
  verdictFor,
  type OpenTarget,
} from "./fileCommands";
import { OPEN_EXTENSIONS, REFERENCE_EXTENSIONS, SYSTEM_DOOR, isSystemPath } from "./openFormats";
import { detachFromTemplate, saveTemplateCommand } from "./templateCommands";
import { newSystemCommand, systemPropertyLines, systemPropsCommand } from "./systemCommands";
import {
  SYSTEM_EXTENSION,
  newSystemDefinition,
  type SystemDefinition,
} from "../../engine/system/systemDefinition";
import { openDrawingRequest, referenceDrawingRequest, amdrRead, amdrWrite } from "../../ipc/commands";
import { rememberFile, resetWritten, writtenBytes } from "../../ipc/browserFiles";
import { documentLabel, exportBaseName, resetDocuments, serveDocuments, tabLabel, documents } from "../../state/documents";
import { deserialize, serialize } from "../../io/amdr";
import { extensionFormat, formatLabel } from "../../io/convert/sniff";

/**
 * ⛔⛔ **The `.amsys` DOCUMENT KIND** — *Draft — System Definition Spec* §2:
 * what the file IS, how one is made, opened, saved and told apart from `.amdr`
 * and `.amdt`, and what the app says about one.
 *
 * ⚠⚠ **The rule under all of it: the KIND is the CONTENT, the NAME must agree
 * before the file is OWNED.** A system is a drawing carrying a record (§2.1:
 * *"opens in an ordinary Draft window"*). OPEN opens either; SAVE refuses the
 * two crossed cases; OPEN does not take ownership of a name that says the wrong
 * kind, so SAVE asks rather than refuses.
 */

const def = (over: Partial<SystemDefinition["meta"]> = {}): SystemDefinition => {
  const d = newSystemDefinition({ id: "sys-1", name: "Frame", category: "c1" });
  return { ...d, meta: { ...d.meta, ...over } };
};

function systemDrawing(): Drawing {
  const d = new Drawing("d1", "Frame");
  d.setSystem(def());
  d.markSaved();
  return d;
}

class MemoryStorage {
  private map = new Map<string, string>();
  getItem = (k: string): string | null => this.map.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.map.set(k, v);
  removeItem = (k: string): void => void this.map.delete(k);
  clear = (): void => this.map.clear();
  key = (i: number): string | null => [...this.map.keys()][i] ?? null;
  get length(): number {
    return this.map.size;
  }
}

const quiet = { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} };

/** A command context whose string prompts are answered from `answers`, honouring `validate`. */
function contextFor(
  drawing: Drawing,
  answers: (string | { keyword: string } | null)[],
  echoes: { text: string; kind?: string }[],
  asked: StringRequest[] = [],
): CommandContext {
  const session = new CommandSession(drawing, quiet);
  return {
    drawing,
    versions: session.versions,
    history: historyFor(drawing),
    echo: (text: string, kind?: string) => echoes.push({ text, kind }),
    getString: async (req: StringRequest): Promise<StringResult> => {
      asked.push(req);
      // Re-prompt as the session does: an answer `validate` rejects is not returned.
      for (;;) {
        const a = answers.shift();
        if (a === undefined || a === null) return { kind: "cancelled" };
        if (typeof a !== "string") return { kind: "keyword", keyword: a.keyword };
        const problem = req.validate?.(a);
        if (problem) {
          echoes.push({ text: problem, kind: "error" });
          continue;
        }
        return { kind: "string", value: a };
      }
    },
  } as unknown as CommandContext;
}

beforeEach(() => resetDocuments());

describe("⛔⛔ OPEN has a door for .amsys — and it is OPEN's own door", () => {
  it("⛔ .amsys is on OPEN's list, and the extension is the system's", () => {
    expect(OPEN_EXTENSIONS).toContain("amsys");
    expect(SYSTEM_DOOR).toBe(SYSTEM_EXTENSION);
  });

  it("⛔⛔ the door IS openDrawingAt — the same body, so the log, recent list and xrefs cannot drift", () => {
    expect(verdictFor("/lib/frame.amsys")).toEqual({ kind: "open" });
    expect(doorFor("/lib/frame.amsys")).toBe("amsys");
    expect(doorFor("/lib/plan.amdr")).toBe("amdr");
    // A renamed file falls back to the drawing door, as it always has.
    expect(doorFor("/lib/plan.backup")).toBe("amdr");
    expect(OPEN_DOORS.amsys).toBe(openDrawingAt);
  });

  it("⛔⛔ the OPEN chooser opens on a row that SHOWS system definitions", () => {
    // The chooser shows only the selected row, and opens on the first.
    const first = openDrawingRequest().formats[0]!;
    expect([...first.extensions].sort()).toEqual([...OPEN_EXTENSIONS].sort());
    // …and each door has a row of its own, labelled.
    const own = openDrawingRequest().formats.find((f) => f.extensions.length === 1 && f.extensions[0] === "amsys");
    expect(own?.label).toBe("Amalgative system definition");
  });

  it("⚠ IDENTIFY names a .amsys for what it is, not as a drawing", () => {
    expect(extensionFormat("/lib/frame.amsys")).toBe("amsys");
    expect(formatLabel("amsys")).toBe("Amalgative system definition");
  });
});

describe("⛔⛔ §10 — XREF's chooser never offers a system definition", () => {
  it("⛔⛔ the reference chooser offers drawings and foreign CAD/vector formats, and NEVER system definitions", () => {
    const offered = referenceDrawingRequest().formats[0]!.extensions;
    expect(offered).not.toContain("amsys");
    expect([...offered]).toEqual([...REFERENCE_EXTENSIONS]);
    for (const ext of ["amdr", "dwg", "dxf", "3dm", "ai", "svg", "ifc", "step", "stp", "stl", "obj"]) {
      expect(offered).toContain(ext);
    }
  });

  it("⚠ includes Amalgative drawing and foreign format rows, and never Amalgative system definition", () => {
    const labels = referenceDrawingRequest().formats.map((f) => f.label);
    expect(labels).toContain("Amalgative drawing");
    expect(labels).toContain("DWG");
    expect(labels).toContain("3DM");
    expect(labels).toContain("AI");
    expect(labels).not.toContain("Amalgative system definition");
  });
});

describe("⛔⛔ the NAME must say the KIND before OPEN owns the file", () => {
  it.each([
    ["/lib/frame.amsys", true, true],
    ["/lib/frame.amsys", false, false],
    ["/lib/frame.amdr", true, false],
    ["/lib/frame.amdr", false, true],
    ["/lib/frame.renamed", false, true],
    ["/lib/frame.renamed", true, false],
  ] as const)("%s holding a system: %s → owned: %s", (path, isSystem, owned) => {
    expect(kindMatchesName(path, isSystem)).toBe(owned);
    expect(becomesSaveTarget(path, { isSystem })).toBe(owned);
  });

  it("⚠ the older reasons still win: a version-open and a template own nothing", () => {
    expect(becomesSaveTarget("/lib/frame.amsys", { isSystem: true, atVersion: true })).toBe(false);
    expect(becomesSaveTarget("/lib/frame.amdt", { isSystem: false })).toBe(false);
  });

  it("⚠ a caller that does not say is asking about a DRAWING — every old caller keeps its answer", () => {
    expect(becomesSaveTarget("/lib/plan.amdr")).toBe(true);
    expect(becomesSaveTarget("/lib/frame.amsys")).toBe(false);
  });
});

describe("⛔⛔ OPEN, through the real door, from a real file", () => {
  /** Write `drawing`'s file, hand it to OPEN as a chosen file named `name`, and open it. */
  async function openAs(drawing: Drawing, name: string) {
    resetWritten();
    (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
    await amdrWrite("write.amdr", JSON.stringify(serialize(drawing)));
    const bytes = writtenBytes("write.amdr")!;
    const path = rememberFile({ name, arrayBuffer: async () => bytes.slice().buffer });
    const opened = new Drawing("opened", "OPENED");
    const echoes: { text: string; kind?: string }[] = [];
    const session = new CommandSession(opened, quiet);
    const ctx = {
      drawing: opened,
      versions: session.versions,
      history: historyFor(opened),
      echo: (text: string, kind?: string) => echoes.push({ text, kind }),
    } as unknown as OpenTarget;
    expect(await openDrawingAt(ctx, path), "the file did not open").toBe(true);
    return { opened, path, echoes };
  }

  it("⛔⛔ a .amsys opens as a SYSTEM, owns its path, and says what it is", async () => {
    const { opened, path, echoes } = await openAs(systemDrawing(), "frame.amsys");
    expect(opened.system).toEqual(def());
    expect(opened.filePath).toBe(path);
    expect(opened.modified).toBe(false);
    expect(echoes.map((e) => e.text).join("\n")).toContain("Frame is a system definition");
  });

  it("⛔⛔ the same bytes under .amdr open as a system and are NOT owned — SAVE will ask", async () => {
    const { opened, echoes } = await openAs(systemDrawing(), "frame.amdr");
    expect(opened.system).not.toBeNull();
    expect(opened.filePath).toBeNull();
    expect(echoes.some((e) => e.text.includes("not named .amsys"))).toBe(true);
  });

  it("⛔⛔ a DRAWING named .amsys opens as a drawing, is not owned, and is told so as an error", async () => {
    const plain = new Drawing("p", "Plain");
    plain.add(makeLine("l", pt(0, 0), pt(1, 1), "0"));
    const { opened, echoes } = await openAs(plain, "lies.amsys");
    expect(opened.system).toBeNull();
    expect(opened.filePath).toBeNull();
    expect(echoes.find((e) => e.text.includes("holds no system definition"))?.kind).toBe("error");
  });

  it("⚠ the control — a drawing under .amdr is owned and says nothing about systems", async () => {
    const { opened, path, echoes } = await openAs(new Drawing("p", "Plain"), "plain.amdr");
    expect(opened.filePath).toBe(path);
    expect(echoes.some((e) => e.text.includes("system"))).toBe(false);
  });

  it("⚠ opening a drawing into a tab that held a system leaves no record behind", async () => {
    const { opened } = await openAs(new Drawing("p", "Plain"), "plain.amdr");
    const held = systemDrawing();
    held.adoptFrom(opened);
    expect(held.system).toBeNull();
  });
});

describe("⛔ what OPEN says about a system", () => {
  it("⚠ an empty category is said — Draft never writes one, Build refuses one", () => {
    const d = new Drawing("d", "x");
    d.setSystem(def({ category: "  " }));
    const lines = systemOpenLines(d, "/a/b.amsys");
    expect(lines.find((l) => l.text.includes("no category"))?.kind).toBe("error");
  });

  it("⚠ a well-formed system under its own name is ONE line", () => {
    expect(systemOpenLines(systemDrawing(), "/a/b.amsys")).toHaveLength(1);
  });

  it("⚠ a drawing under its own name says nothing", () => {
    expect(systemOpenLines(new Drawing("d", "x"), "/a/b.amdr")).toEqual([]);
  });
});

describe("⛔⛔ SAVE writes a system as .amsys, and refuses the crossed names", () => {
  it.each([
    [true, "/x/frame.amsys", false],
    [true, "/x/frame.amdr", true],
    [true, "/x/frame", true],
    [false, "/x/plan.amsys", true],
    [false, "/x/plan.amdr", false],
    [false, "/x/plan.backup", false],
  ] as const)("system %s → %s refused: %s", (isSystem, path, refused) => {
    const d = isSystem ? systemDrawing() : new Drawing("d", "Plan");
    expect(saveKindProblem(d, path) !== null).toBe(refused);
  });

  it("⚠ the refusals name the way out", () => {
    expect(saveKindProblem(systemDrawing(), "/x/frame.amdr")).toContain(".amsys");
    expect(saveKindProblem(new Drawing("d", "Plan"), "/x/plan.amsys")).toContain("NEWSYSTEM");
  });

  it("⛔ the document's OWN format follows its kind", () => {
    expect(ownFormat(systemDrawing()).extension).toBe("amsys");
    expect(ownFormat(new Drawing("d", "Plan")).extension).toBe("amdr");
  });

  it("⛔⛔ SAVE of an unsaved system writes a .amsys that reopens as the system", async () => {
    resetWritten();
    (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
    const d = systemDrawing();
    const echoes: { text: string; kind?: string }[] = [];
    await saveCommand.run(contextFor(d, [], echoes));
    expect(echoes.filter((e) => e.kind === "error")).toEqual([]);
    expect(d.filePath, "SAVE did not take a path").not.toBeNull();
    expect(isSystemPath(d.filePath!), `SAVE offered ${d.filePath}`).toBe(true);
    const back = deserialize(JSON.parse((await amdrRead(d.filePath!))!), "back").drawing;
    expect(back.system).toEqual(def());
  });

  it("⛔ SAVE to an owned path still refuses if the kind changed under it", async () => {
    const d = new Drawing("d", "Plan");
    d.filePath = "/x/plan.amsys";
    const echoes: { text: string; kind?: string }[] = [];
    await saveCommand.run(contextFor(d, [], echoes));
    expect(echoes.find((e) => e.kind === "error")?.text).toContain("NEWSYSTEM");
  });
});

describe("⛔ a template is not a system, in either direction", () => {
  it("⛔ SAVETEMPLATE refuses a system definition — before the chooser", async () => {
    const echoes: { text: string; kind?: string }[] = [];
    await saveTemplateCommand.run(contextFor(systemDrawing(), [], echoes));
    expect(echoes).toHaveLength(1);
    expect(echoes[0]!.kind).toBe("error");
    expect(echoes[0]!.text).toContain("template");
  });

  it("⛔ starting from a template that carries a record starts a DRAWING", () => {
    const d = systemDrawing();
    detachFromTemplate(d, "Drawing4");
    expect(d.system).toBeNull();
  });

  it("⚠ the control — a template without a record leaves the drawing unmodified", () => {
    const d = new Drawing("d", "x");
    d.markSaved();
    detachFromTemplate(d, "Drawing4");
    expect(d.modified).toBe(false);
  });
});

describe("⛔⛔ NEWSYSTEM", () => {
  const serve = () =>
    serveDocuments(() => {
      const drawing = createDrawing();
      return { drawing, session: new CommandSession(drawing, quiet) };
    });

  it("⛔⛔ makes a system in a NEW tab — named, categorised, version 1, its own id, and clean", async () => {
    const off = serve();
    const echoes: { text: string; kind?: string }[] = [];
    const first = new Drawing("first", "First");
    await newSystemCommand.run(contextFor(first, ["Casement", "glazing"], echoes));
    off();
    expect(documents()).toHaveLength(1);
    const made = documents()[0]!.drawing;
    expect(made).not.toBe(first);
    expect(first.system, "the tab it was typed on became a system").toBeNull();
    expect(made.system?.meta).toEqual({ name: "Casement", category: "glazing", version: 1, author: "", description: "" });
    expect(made.system?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(made.name).toBe("Casement");
    expect(made.modified).toBe(false);
    expect(historyFor(made).canUndo()).toBe(false);
    expect(echoes[echoes.length - 1]?.text).toContain(".amsys");
  });

  it("⚠ two systems get two ids — the id is what a library keys on", async () => {
    const off = serve();
    await newSystemCommand.run(contextFor(new Drawing("a", "A"), ["One", "c"], []));
    await newSystemCommand.run(contextFor(new Drawing("b", "B"), ["Two", "c"], []));
    off();
    const [a, b] = documents().map((d) => d.drawing.system!.id);
    expect(a).not.toBe(b);
  });

  it("⛔ §1 — an empty category is refused AT THE PROMPT, and the next answer is taken", async () => {
    const off = serve();
    const echoes: { text: string; kind?: string }[] = [];
    await newSystemCommand.run(contextFor(new Drawing("a", "A"), ["Frame", "   ", "doors-and-such"], echoes));
    off();
    expect(echoes.some((e) => e.kind === "error" && e.text.includes("category"))).toBe(true);
    expect(documents()[0]!.drawing.system!.meta.category).toBe("doors-and-such");
  });

  it("⚠ cancelling either prompt leaves NO tab behind", async () => {
    const off = serve();
    await newSystemCommand.run(contextFor(new Drawing("a", "A"), [null], []));
    await newSystemCommand.run(contextFor(new Drawing("a", "A"), ["Frame", null], []));
    off();
    expect(documents()).toHaveLength(0);
  });

  it("⚠ headless, it refuses rather than half-opening a document", async () => {
    const echoes: { text: string; kind?: string }[] = [];
    await newSystemCommand.run(contextFor(new Drawing("a", "A"), ["Frame", "c"], echoes));
    expect(echoes[echoes.length - 1]?.kind).toBe("error");
    expect(documents()).toHaveLength(0);
  });
});

describe("⛔⛔ SYSPROPS", () => {
  it("⛔ refuses an ordinary drawing, naming the command that makes a system", async () => {
    const echoes: { text: string; kind?: string }[] = [];
    await systemPropsCommand.run(contextFor(new Drawing("d", "x"), [], echoes));
    expect(echoes).toEqual([{ text: expect.stringContaining("NEWSYSTEM"), kind: "error" }]);
  });

  it("⚠ lists the record — name, id, category, version, author, description and how much it holds", () => {
    const lines = systemPropertyLines(def({ author: "" })).join("\n");
    expect(lines).toContain("sys-1");
    expect(lines).toContain("Category: c1");
    expect(lines).toContain("Version: 1");
    expect(lines).toContain("Author: (none)");
    expect(lines).toContain("0 parameters");
  });

  it("⛔⛔ a change is ONE step on the drawing's own undo stack (§2.1, §10)", async () => {
    const d = systemDrawing();
    await systemPropsCommand.run(contextFor(d, [{ keyword: "Category" }, "framing"], []));
    expect(d.system!.meta.category).toBe("framing");
    expect(d.modified).toBe(true);
    historyFor(d).undo();
    expect(d.system!.meta.category).toBe("c1");
    historyFor(d).redo();
    expect(d.system!.meta.category).toBe("framing");
  });

  it("⛔ the category may not be emptied — §1's one validation, at this door too", async () => {
    const d = systemDrawing();
    const echoes: { text: string; kind?: string }[] = [];
    await systemPropsCommand.run(contextFor(d, [{ keyword: "Category" }, " ", "kept"], echoes));
    expect(d.system!.meta.category).toBe("kept");
    expect(echoes.some((e) => e.kind === "error")).toBe(true);
  });

  it("⚠ the author may be cleared with None", async () => {
    const d = new Drawing("d", "x");
    d.setSystem(def({ author: "Ada" }));
    await systemPropsCommand.run(contextFor(d, [{ keyword: "Author" }, { keyword: "None" }], []));
    expect(d.system!.meta.author).toBe("");
  });

  it("⚠ the version is shown and NOT offered — §7's publish moves it", async () => {
    const asked: StringRequest[] = [];
    await systemPropsCommand.run(contextFor(systemDrawing(), [null], [], asked));
    expect(asked[0]!.keywords).toEqual(["Name", "Category", "Author", "Description"]);
  });

  it("⚠ an unchanged answer is not a step", async () => {
    const d = systemDrawing();
    await systemPropsCommand.run(contextFor(d, [{ keyword: "Name" }, "Frame"], []));
    expect(historyFor(d).canUndo()).toBe(false);
  });
});

describe("⛔ the TAB says which kind — and only the tab", () => {
  it("⛔ a system's tab is marked; a drawing's is not", () => {
    const sys = systemDrawing();
    sys.filePath = "/lib/door.amsys";
    const plain = new Drawing("p", "x");
    plain.filePath = "/lib/door.amdr";
    expect(tabLabel(sys)).toBe("door (system)");
    expect(tabLabel(plain)).toBe("door");
  });

  it("⛔ the mark is NOT in the label every other surface reads — or every export would carry it", () => {
    const sys = systemDrawing();
    sys.filePath = "/lib/door.amsys";
    expect(documentLabel(sys)).toBe("door");
    expect(exportBaseName(sys)).toBe("door");
  });
});

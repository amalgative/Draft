import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
import { MEM_PREFIX, isMemPath, rememberFile, type ChosenFile } from "./browserFiles";
import { amdrRead, hasTauri, pickFileToRead, readFileBytes, readTextFile } from "./commands";
import { convertHost, pickImportFile } from "../io/convert/host";
import { importFormatFor } from "../commands/file/importFormats";
import { importCommand } from "../commands/file/transferCommands";
import { handDropped, carriesFiles } from "../ui/fileDrop";
import { Drawing, createDrawing } from "../engine/scene/drawing";
import { documentLabel, documents, resetDocuments, serveDocuments } from "../state/documents";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import type { CommandContext } from "../commands/types";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * ## The browser READ path — bytes a drafter chose, reaching the importers (W1)
 *
 * ⛔⛔ **Before W1 every binary read in the web build was refused**:
 * `tauriConvertHost()` threw `desktop.only` on construction, so DWG, 3DM,
 * binary DXF, STL, `.ai` and PDF underlays all said *"… needs the desktop app"*
 * — though every one of those readers runs in a tab.
 *
 * ⚠⚠ **vitest IS the browser branch** (`hasTauri()` is false here; the first
 * case pins that, because every other case means nothing if it stops being
 * true). So nothing below mocks the read: a file is REMEMBERED exactly as the
 * picker and the drop remember one, and the real importers are handed the
 * token.
 */

/** A `File` stand-in: a name and the bytes, which is all the path reads. */
const chosen = (name: string, bytes: Uint8Array): ChosenFile => ({
  name,
  arrayBuffer: async () => bytes.slice().buffer,
});

const DWG_FIXTURE = "fixtures/dwg/refapp-resaved-draft-sample-AC1032.dwg";
const THREE_DM_SAMPLES = corpusPath("mcneel-samples/");

/** A merge target that records what it was told. */
function target(name = "Into") {
  const drawing = new Drawing("d", name);
  const said: { text: string; kind: string }[] = [];
  const ctx = {
    drawing,
    history: historyFor(drawing),
    echo: (text: string, kind = "info") => said.push({ text, kind }),
    refuse: (text: string) => said.push({ text, kind: "error" }),
    nextId: () => drawing.nextId(),
  } as unknown as CommandContext;
  return { drawing, said, ctx };
}

const errors = (said: { text: string; kind: string }[]) =>
  said.filter((s) => s.kind === "error").map((s) => s.text);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("⛔ a chosen file stands for a path", () => {
  it("⚠ this suite runs the BROWSER branch — every case below depends on it", () => {
    expect(hasTauri()).toBe(false);
  });

  it("a remembered file reads back byte for byte, under its own name", async () => {
    const bytes = new Uint8Array([0, 1, 2, 254, 255]);
    const path = rememberFile(chosen("plan.dwg", bytes));
    expect(isMemPath(path)).toBe(true);
    expect(path.startsWith(MEM_PREFIX)).toBe(true);
    // ⚠ The last segment is the NAME — every echo does `split("/").pop()`.
    expect(path.split("/").pop()).toBe("plan.dwg");
    expect([...(await readFileBytes(path))]).toEqual([...bytes]);
  });

  it("⚠ a slash in a name cannot split the token", () => {
    const path = rememberFile(chosen("a/b\\c.dxf", new Uint8Array()));
    expect(path.split("/").pop()).toBe("a_b_c.dxf");
  });

  it("text reads as UTF-8 — and bytes that are not UTF-8 are REFUSED, as the desktop refuses them", async () => {
    const good = rememberFile(chosen("n.svg", new TextEncoder().encode("<svg>é</svg>")));
    expect(await readTextFile(good)).toBe("<svg>é</svg>");
    const bad = rememberFile(chosen("n.svg", new Uint8Array([0x3c, 0xff, 0xfe, 0x3e])));
    await expect(readTextFile(bad)).rejects.toThrow();
  });

  /**
   * ⚠⚠ **Refused with what is TRUE** — a browser reads only what was chosen —
   * and NOT with `desktop.only`, which would say a browser cannot read files.
   * An xref path from a drawing made on another machine lands here.
   */
  it("⛔ a path that was never chosen is refused by name, not as 'needs the desktop'", async () => {
    const err = await readFileBytes("/home/someone/site.dwg").catch((e: unknown) => String(e));
    expect(err).toMatch(/site\.dwg/);
    expect(err).toMatch(/choose/i);
    expect(err).not.toMatch(/desktop/);
  });

  /**
   * ⚠ W2 changed this line: a chosen `.amdr`/`.amdt` is READ as the format now
   * (`browserDrawings.ts`). What must not come back is W1's fear — an answer
   * from some other store: two bytes that are not a database fail in the
   * reader, not as "no such file" and not as somebody else's drawing.
   */
  it("⚠ a chosen .amdr is read as the FORMAT — not looked for in any storage slot", async () => {
    const path = rememberFile(chosen("office.amdt", new Uint8Array([0x53, 0x51])));
    await expect(amdrRead(path)).rejects.toThrow(/not a database/);
  });
});

describe("⛔ the ConvertHost only READS", () => {
  /**
   * ⛔⛔ **Ruled 2026-10-19: Draft never runs an outside program to open a file.**
   * This host used to also find, run and stage an external converter, and the
   * browser's twin refused those three effects. Now it is the two reads and
   * nothing else, in either build — so there is no converter effect to refuse.
   */
  it("reads the chosen file, and has nothing but the two reads", async () => {
    const host = convertHost();
    const path = rememberFile(chosen("x.dwg", new Uint8Array([65, 67])));
    expect([...(await host.readBytes(path))]).toEqual([65, 67]);
    expect(Object.keys(host).sort()).toEqual(["readBytes", "readText"]);
  });
});

/**
 * ⛔⛔ **The hook, held removed.** The external converter's effects lived in
 * `io/convert/host.ts` behind `findConverter`, `runConverter` and `makeScratch`,
 * reaching the Rust commands `find_executable`, `run_converter`, `make_scratch`,
 * `read_converter_output` and `cleanup_scratch`. A source that names any of them
 * again is bringing the hook back, and that needs a ruling, not a commit.
 *
 * ⚠ Comments stripped first: the docblocks that explain this name the functions,
 * and a scanner fooled by writing that describes it is this fleet's commonest
 * false positive.
 */
describe("⛔ nothing in the source brings the external converter back", () => {
  const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const HOOK =
    /\b(findConverter|runConverter|makeScratch|tauriConvertHost|find_executable|run_converter|make_scratch|read_converter_output|cleanup_scratch|host_platform)\b/;

  it("⚠ the sweep reads the population, including the host itself", () => {
    const names = Object.keys(SOURCES);
    expect(names.length).toBeGreaterThan(200);
    expect(names.some((n) => n.endsWith("io/convert/host.ts"))).toBe(true);
    // Teeth: the pattern must match the shape it forbids, or the sweep is blind.
    expect(HOOK.test('await invoke("run_converter", { exe, args })')).toBe(true);
  });

  it("⛔ no non-test source names a converter effect or command", () => {
    const callers = Object.entries(SOURCES)
      .filter(([name]) => !name.includes(".test."))
      .filter(([, text]) => HOOK.test(strip(text)))
      .map(([name]) => name);
    expect(callers).toEqual([]);
  });
});

describe("⛔ a DWG imports through the browser path, end to end", () => {
  /**
   * ⛔⛔ **The pin that flipped.** This row echoed *"DWG import needs the
   * desktop app"* and returned. It now reads the chosen file with Draft's own
   * reader — the fixture is the reference application's 2018 resave of a Draft
   * drawing — and geometry lands.
   */
  it("⛔ IMPORT's DWG row places the drawing's geometry and says nothing about the desktop", async () => {
    const bytes = new Uint8Array(readFileSync(DWG_FIXTURE) as ArrayLike<number>);
    const path = rememberFile(chosen("draft-sample.dwg", bytes));
    const { drawing, said, ctx } = target();
    await importFormatFor("dwg")!.importFrom(ctx, path);
    expect(errors(said)).toEqual([]);
    expect(drawing.totalCount, said.map((s) => s.text).join("\n")).toBeGreaterThan(0);
    expect(said.map((s) => s.text).join("\n")).not.toMatch(/desktop/);
  }, 60_000);

  /**
   * ⚠ And through IDENTIFY's router, which was refused wholesale in a browser:
   * it names the file's release from the bytes.
   */
  it("⚠ the same bytes are IDENTIFIED — the router reads the chosen file", async () => {
    const bytes = new Uint8Array(readFileSync(DWG_FIXTURE) as ArrayLike<number>);
    const path = rememberFile(chosen("draft-sample.dwg", bytes));
    const { describeFile } = await import("../commands/file/convertCommands");
    const { said, ctx } = target();
    await describeFile(ctx, path);
    expect(said[0]!.text).toMatch(/draft-sample\.dwg/);
    expect(said[0]!.text).toMatch(/DWG/);
    expect(errors(said)).toEqual([]);
  });
});

describe("⛔ a 3DM imports through the browser path, end to end", () => {
  /**
   * ⛔ The pin that flipped: *"Opening a 3DM model needs the desktop app."* A
   * model written by the 3DM library itself — the same library that reads it — so this
   * proves the PATH, not the mapping (`threeDmImport.test.ts` says why that
   * distinction matters).
   */
  it("⛔ a model written by the 3DM library is read from a chosen file", async () => {
    const { loadThreeDm } = await import("../io/threeDmLoader");
    const R = (await loadThreeDm()) as unknown as {
      File3dm: new () => { objects(): { add(g: unknown, a: unknown): void }; toByteArray(): Uint8Array };
      LineCurve: new (a: number[], b: number[]) => unknown;
      ObjectAttributes: new () => unknown;
    };
    const doc = new R.File3dm();
    doc.objects().add(new R.LineCurve([0, 0, 0], [10, 5, 0]), new R.ObjectAttributes());
    const path = rememberFile(chosen("line.3dm", doc.toByteArray()));
    const { drawing, said, ctx } = target();
    await importFormatFor("3dm")!.importFrom(ctx, path);
    expect(errors(said)).toEqual([]);
    expect(drawing.totalCount).toBe(1);
  }, 60_000);

  /**
   * ⚠ And one of the 3DM authoring application's own sample models, where this
   * machine has it.
   */
  withPrivate([THREE_DM_SAMPLES + "v7_my_curves.3dm"]).it(
    "⚠ openNURBS' own v7_my_curves.3dm imports from a chosen file",
    async () => {
      const bytes = new Uint8Array(readFileSync(THREE_DM_SAMPLES + "v7_my_curves.3dm") as ArrayLike<number>);
      const path = rememberFile(chosen("v7_my_curves.3dm", bytes));
      const { drawing, said, ctx } = target();
      await importFormatFor("3dm")!.importFrom(ctx, path);
      expect(drawing.totalCount, said.map((s) => s.text).join("\n")).toBeGreaterThan(0);
      expect(said.map((s) => s.text).join("\n")).not.toMatch(/desktop/);
    },
    60_000,
  );
});

describe("⛔ a binary DXF, which the browser could not receive at all", () => {
  /**
   * ⚠ The DXF row read TEXT in the browser, so a binary DXF never reached a
   * reader. It now reads bytes in both builds; the binary DXF goes where it goes
   * on the desktop, and is not refused as unreadable text.
   */
  it("⚠ the DXF row reads BYTES — the sentinel is seen, not an encoding error", async () => {
    /**
     * ⚠⚠ **A byte that is not UTF-8 after the sentinel, and a mutation is why.**
     * The first version of this fixture was the sentinel alone — valid UTF-8 —
     * so putting the row back on `readTextFile` left this case GREEN. Real
     * binary DXF is full of such bytes, and the text path refuses them.
     */
    const head = new TextEncoder().encode("AutoCAD Binary DXF\r\n\x1a\0");
    const sentinel = new Uint8Array([...head, 0xff, 0xfe, 0x00, 0x80]);
    const path = rememberFile(chosen("bin.dxf", sentinel));
    const { said, ctx } = target();
    await importFormatFor("dxf")!.importFrom(ctx, path);
    const text = said.map((s) => s.text).join("\n");
    expect(text).not.toMatch(/Could not read/);
    expect(text).not.toMatch(/desktop/);
  });
});

/**
 * ## The pickers — the browser's own, answering a token
 *
 * ⚠ The DOM is stood in for by an `<input>` that "chooses" the files the test
 * hands it, or fires `cancel`.
 */
function fakePicker(answer: ChosenFile[] | "cancel") {
  const made: { accept: string; multiple: boolean }[] = [];
  vi.stubGlobal("document", {
    body: { appendChild: () => {} },
    createElement: () => {
      const listeners = new Map<string, () => void>();
      const input = {
        type: "",
        accept: "",
        multiple: false,
        files: null as ChosenFile[] | null,
        style: {} as Record<string, string>,
        setAttribute: () => {},
        remove: () => {},
        addEventListener: (k: string, f: () => void) => listeners.set(k, f),
        removeEventListener: (k: string) => listeners.delete(k),
        click: () => {
          made.push({ accept: input.accept, multiple: input.multiple });
          if (answer === "cancel") listeners.get("cancel")?.();
          else {
            input.files = answer;
            listeners.get("change")?.();
          }
        },
      };
      return input;
    },
  });
  return made;
}

describe("⛔ the pickers answer a token the importers can read", () => {
  it("pickFileToRead opens the browser's picker, filtered, and answers a readable token", async () => {
    const made = fakePicker([chosen("site.dwg", new Uint8Array([7]))]);
    const path = await pickFileToRead("Import", "Files", ["dxf", "dwg"]);
    expect(made).toEqual([{ accept: ".dxf,.dwg", multiple: false }]);
    expect(path!.split("/").pop()).toBe("site.dwg");
    expect([...(await readFileBytes(path!))]).toEqual([7]);
  });

  it("⚠ a cancelled picker answers null — it does not hang", async () => {
    fakePicker("cancel");
    expect(await pickFileToRead("Import", "Files", ["dxf"])).toBeNull();
  });

  /**
   * ⚠⚠ **W2 replaced W1's line here.** A picker asked for Draft's own format
   * answered the one localStorage slot, and a mixed one left it out of `accept`.
   * The browser reads the format now, so it is chosen like any other file.
   */
  it("⚠ Draft's own formats are CHOSEN like any other — the slot is gone (W2)", async () => {
    const made = fakePicker([chosen("v.amdr", new Uint8Array())]);
    const path = await pickFileToRead("Open version", "Drawing", ["amdr"]);
    expect(path && isMemPath(path), "an .amdr picker answered something other than a token").toBe(true);
    expect(path).not.toBe("dev-preview.amdr");
    await pickFileToRead("Template", "Templates", ["amdt", "dwt"]);
    expect(made).toEqual([
      { accept: ".amdr", multiple: false },
      { accept: ".amdt,.dwt", multiple: false },
    ]);
  });

  it("⚠ DWGIN and IDENTIFY's picker answers a token — it answered null", async () => {
    fakePicker([chosen("m.rvt", new Uint8Array([1]))]);
    const path = await pickImportFile();
    expect(path && isMemPath(path)).toBe(true);
  });
});

describe("⛔ a file DROPPED goes through IMPORT, pre-chosen", () => {
  it("each dropped file is handed to IMPORT in turn, and the chooser is not raised", async () => {
    const line = (x: number) =>
      new TextEncoder().encode(
        ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "8", "0", "10", "0", "20", "0", "11", String(x), "21", "5", "0", "ENDSEC", "0", "EOF", ""].join(
          "\r\n",
        ),
      );
    const { drawing, said, ctx } = target();
    const made = fakePicker("cancel");
    // ⚠ IMPORT mints a tab per file since a 2026-10-03 ruling, so it needs the
    // shell's document factory — served here as `App` serves it.
    resetDocuments();
    const off = serveDocuments(() => {
      const d = createDrawing();
      return {
        drawing: d,
        session: new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }),
      };
    });
    try {
      const runs = await handDropped([{ file: chosen("a.dxf", line(10)) }, { file: chosen("b.dxf", line(20)) }], {
        import: () => importCommand.run(ctx),
        open: async () => expect.fail("a dropped DXF reached OPEN"),
      });
      expect(runs).toBe(2);
      expect(made, "IMPORT raised the chooser for a file already dropped").toEqual([]);
      expect(errors(said)).toEqual([]);
      // ⚠ BOTH landed, one line each, each in a TAB OF ITS OWN named for the
      // file — the second drop was not lost to the first, nor merged into it.
      expect(
        documents().map((d) => [documentLabel(d.drawing), d.drawing.totalCount]),
        said.map((s) => s.text).join("\n"),
      ).toEqual([
        ["a", 1],
        ["b", 1],
      ]);
      expect(drawing.totalCount, "a drop merged into the drawing it was dropped on").toBe(0);
    } finally {
      off();
      resetDocuments();
    }
  });

  it("⚠ a run that never consumes the drop does not leave it armed", async () => {
    await handDropped([{ file: chosen("stale.dxf", new Uint8Array()) }], {
      import: async () => {},
      open: async () => {},
    });
    const made = fakePicker("cancel");
    const { ctx } = target();
    await importCommand.run(ctx);
    // The NEXT IMPORT asks — it is not answered by the stale drop.
    expect(made).toHaveLength(1);
  });

  it("⚠ only a drag carrying FILES is claimed", () => {
    expect(carriesFiles(["Files"])).toBe(true);
    expect(carriesFiles(["text/plain", "Files"])).toBe(true);
    expect(carriesFiles(["text/plain"])).toBe(false);
    expect(carriesFiles(undefined)).toBe(false);
  });
});

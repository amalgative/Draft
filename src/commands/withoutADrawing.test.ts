import { afterEach, describe, expect, it } from "vitest";
import { runsWithoutADrawing } from "./withoutADrawing";
import { registry } from "./registry";
import { CommandSession } from "./session";
import { Drawing, createDrawing } from "../engine/scene/drawing";
import {
  documents,
  resetDocuments,
  serveDocuments,
  shellDocument,
  type DraftDocument,
} from "../state/documents";
import { lineCommand } from "./draw/line";

/**
 * §11.9's gate — the whole UI is visible with no drawing open, so most commands
 * have nothing to act on (decided 2026-09-02).
 *
 * ⚠⚠ **The chrome binds to a SHELL document**, which is what lets every panel
 * render unchanged. The cost is that a command run there would author geometry
 * into a drawing nobody can see, save or list — and the gate is the only thing
 * standing between the start screen and that.
 */
afterEach(() => resetDocuments());

/** A shell, as `App` serves one. */
function serveShell(): () => void {
  return serveDocuments((scaffolding = false): DraftDocument => {
    const drawing = createDrawing(undefined, scaffolding);
    return {
      drawing,
      session: new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      }),
    };
  });
}

describe("which commands run with no drawing", () => {
  it("⚠⚠ REFUSES by default, so a command added later is refused too", () => {
    // A list of what is FORBIDDEN would silently admit every command written
    // after it, and the failure would be invisible — geometry authored into a
    // drawing nobody can see.
    expect(runsWithoutADrawing("draw.line")).toBe(false);
    expect(runsWithoutADrawing("modify.erase")).toBe(false);
    expect(runsWithoutADrawing("graph.nodePick")).toBe(false);
    expect(runsWithoutADrawing("file.save")).toBe(false);
    expect(runsWithoutADrawing("nosuch.command")).toBe(false);
  });

  it("⚠ allows the commands that MAKE a drawing, and leaving", () => {
    expect(runsWithoutADrawing("file.new")).toBe(true);
    expect(runsWithoutADrawing("file.open")).toBe(true);
    expect(runsWithoutADrawing("file.template")).toBe(true);
    expect(runsWithoutADrawing("file.quit")).toBe(true);
  });

  it("⚠ and the families that never touch one", () => {
    expect(runsWithoutADrawing("help.about")).toBe(true);
    expect(runsWithoutADrawing("settings.language")).toBe(true);
    expect(runsWithoutADrawing("settings.grid")).toBe(true);
  });

  it("⚠⚠ EXCEPT the three settings commands that write to the drawing", () => {
    // Found by grepping `commands/settings` for `ctx.drawing` rather than by
    // reading the names. Without the carve-out a drafter could set an elevation
    // at the start screen and watch it apply to nothing — the silent no-op this
    // file exists to refuse.
    expect(runsWithoutADrawing("settings.units")).toBe(false);
    expect(runsWithoutADrawing("settings.elev")).toBe(false);
    expect(runsWithoutADrawing("settings.limits")).toBe(false);
  });

  it("⚠⚠ every id it names is a command that EXISTS", () => {
    // The trap a hand-written allowlist falls into: a renamed command leaves an
    // id here that matches nothing, and the command it was meant to allow is
    // silently refused at the start screen.
    for (const id of ["file.new", "file.open", "file.template", "file.quit"]) {
      expect(registry.get(id), `${id} is allowed with no drawing but does not exist`).toBeDefined();
    }
    for (const id of ["settings.units", "settings.elev", "settings.limits"]) {
      expect(registry.get(id), `${id} is carved out but does not exist`).toBeDefined();
    }
  });
});

/**
 * ⛔⛔ **The census: a command that makes its OWN document runs at the start
 * screen** (DRIVE nd1: NEWSYSTEM was refused there — *"New System Definition
 * needs a drawing. NEW starts one…"* — though it always opens a tab of its own;
 * VOPEN was refused the same way). `file.import` had been added for exactly
 * this reason, and the rule stayed a list nobody was held to.
 *
 * ⚠ Every file under `commands/` that calls `newDocument(` is named below with
 * the commands that reach it, each either MAKING its own document (so allowed)
 * or NEEDING the open one (so refused, with the reason). A new caller fails
 * until somebody classifies it — the list cannot fall behind silently.
 */
const SOURCES: Record<string, string> = import.meta.glob(["./**/*.ts", "./**/*.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Comments blanked, so a NOTE about `newDocument(` is not a call. */
const stripComments = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => m.replace(/./g, " "));

const DOCUMENT_MAKERS: Record<
  string,
  { makes: readonly string[]; needsTheOpenOne?: readonly { id: string; because: string }[] }
> = {
  "file/fileCommands.ts": { makes: ["file.open"] },
  "file/templateCommands.ts": { makes: ["file.new", "file.template"] },
  "file/transferCommands.ts": { makes: ["file.import"] },
  "file/systemCommands.ts": { makes: ["file.newSystem"] },
  "file/openVersionCommand.ts": { makes: ["file.openVersion"] },
  "file/recoverCommand.ts": { makes: ["file.recover"] },
  "block/blockEditCommands.ts": {
    makes: [],
    needsTheOpenOne: [
      { id: "block.edit", because: "it edits a block OF the open drawing, in a tab it opens for that" },
    ],
  },
};

describe("⛔⛔ census: every command that makes its own document runs with none open", () => {
  const callers = Object.entries(SOURCES)
    .filter(([path]) => !path.includes(".test."))
    .filter(([, text]) => /\bnewDocument\(/.test(stripComments(text)))
    .map(([path]) => path.replace(/^\.\//, ""))
    .sort();

  it("⚠ the scan reads something, and finds the callers it must", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    expect(callers).toContain("file/templateCommands.ts");
  });

  it("⚠⚠ every caller of newDocument is classified", () => {
    expect(callers, "a file calls newDocument and is not in DOCUMENT_MAKERS — classify it").toEqual(
      Object.keys(DOCUMENT_MAKERS).sort(),
    );
  });

  it("⛔ each command that makes its own document is allowed at the start screen", () => {
    const refused = Object.values(DOCUMENT_MAKERS)
      .flatMap((e) => e.makes)
      .filter((id) => !runsWithoutADrawing(id));
    expect(refused).toEqual([]);
  });

  it("⚠ each that needs the open drawing is still refused, and every id exists", () => {
    for (const e of Object.values(DOCUMENT_MAKERS)) {
      for (const id of e.makes) expect(registry.get(id), id).toBeDefined();
      for (const { id } of e.needsTheOpenOne ?? []) {
        expect(registry.get(id), id).toBeDefined();
        expect(runsWithoutADrawing(id), id).toBe(false);
      }
    }
  });
});

describe("the gate at the session's one door", () => {
  it("⚠⚠ refuses a drawing command on the SHELL document", async () => {
    const off = serveShell();
    const shell = shellDocument()!;
    const log: string[] = [];
    const session = new CommandSession(shell.drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => log.push(text),
    });

    await session.run(lineCommand);
    off();

    // ⚠ The refusal's OWN words. Matching "LINE" would pass whether or not
    // anything refused, because the session echoes the command's name at the
    // door — the false positive a mutant found in `nodeDisconnect.test.ts`.
    expect(log.join(" ")).toMatch(/needs a drawing/i);
    expect([...shell.drawing.modelSpace().all()], "it drew into the shell anyway").toHaveLength(0);
  });

  it("⚠⚠ and does NOT refuse the same command on a real drawing", async () => {
    // The half that keeps the gate honest. It asks about the DRAWING, not about
    // how many documents are open — the first version asked the second question
    // and refused eight hundred tests, every macro and every headless driver.
    const off = serveShell();
    shellDocument();
    const log: string[] = [];
    const mine = new Drawing("mine", "Mine");
    const session = new CommandSession(mine, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => log.push(text),
    });

    const running = session.run(lineCommand);
    session.cancel();
    await running;
    off();

    expect(documents(), "the store is empty, and that must not matter").toHaveLength(0);
    expect(log.join(" ")).not.toMatch(/needs a drawing/i);
  });
});

describe("the start panel runs through the SHELL session", () => {
  it("⚠⚠ so the gate covers it — a private session would be outside the rule", async () => {
    /**
     * `StartScreen` built its own scratch `Drawing` at first. That looked
     * harmless, because the two commands it offers make the document they need
     * — and it put the panel OUTSIDE this gate, which compares the session's
     * drawing against the shell's. A private drawing matches nothing, so every
     * command would have been allowed to draw into it. Only New and Open are
     * offered today, which is the only reason it was latent.
     *
     * ⚠ Asserted as the PROPERTY the panel depends on — that a session built on
     * the shell document is gated — rather than by rendering React, which this
     * suite has no way to do.
     */
    const off = serveShell();
    const shell = shellDocument()!;
    const log: string[] = [];
    const session = new CommandSession(shell.drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => log.push(text),
    });

    await session.run(lineCommand);
    off();

    expect(log.join(" "), "the start panel's own session is outside the gate").toMatch(
      /needs a drawing/i,
    );
  });
});

describe("the shell document", () => {
  it("⚠⚠ takes no NUMBER from the drawing sequence", () => {
    // Shipped without this, and the first drawing a drafter created was called
    // "Drawing2" — the shell builds through the same factory as a real document,
    // which is what makes every panel work unchanged, and the sequence counted
    // it. Found by driving; nothing else can see a name.
    const off = serveShell();
    const shell = shellDocument()!;
    expect(shell.drawing.name).toBe("");
    off();
  });

  it("⚠ is never a document, so nothing lists, counts or saves it", () => {
    const off = serveShell();
    shellDocument();
    expect(documents()).toHaveLength(0);
    off();
  });
});

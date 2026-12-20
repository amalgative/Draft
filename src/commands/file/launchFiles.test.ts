import { afterEach, describe, expect, it, vi } from "vitest";
import { handLaunched, launchRouteFor, queueLaunched, type LaunchDoor } from "./launchFiles";
import { openCommand } from "./fileCommands";
import { importCommand } from "./transferCommands";
import { templateCommand } from "./templateCommands";
import { rememberFile, type ChosenFile } from "../../ipc/browserFiles";
import { hasTauri } from "../../ipc/commands";
import { Drawing, createDrawing } from "../../engine/scene/drawing";
import { documentLabel, documents, resetDocuments, serveDocuments } from "../../state/documents";
import { CommandSession } from "../session";
import { historyFor } from "../../engine/commands/historyFor";
import { t } from "../../i18n/t";
import type { CommandContext } from "../types";

/**
 * ⛔⛔ **Open With and a double-click opened an EMPTY window** (clean-install
 * test, 2026-10-19). Rust now collects the files Draft is started with and the
 * ones a second launch hands over (`src-tauri/src/launch.rs`, whose own tests
 * cover argv, `file://` URIs and the second-instance queue); this is what each
 * one BECOMES.
 */

describe("⛔ which door a launched file goes through", () => {
  const door = (p: string) => launchRouteFor(p).door;

  it("⛔ Draft's own drawing and system definition OPEN, whatever the case of the name", () => {
    expect(door("/home/me/site.amdr")).toBe("open");
    expect(door("/home/me/SITE.AMDR")).toBe("open");
    expect(door("/home/me/frame.amsys")).toBe("open");
    // ⚠ A Windows path arrives with backslashes and a drive letter, which is not a URI.
    expect(door("C:\\Users\\me\\site.amdr")).toBe("open");
  });

  /**
   * ⚠ A template starts a NEW drawing and adopts no path — the 2026-09-09
   * ruling. OPEN refuses one and names NEW FROM TEMPLATE, so the double-click
   * does what that refusal would have told the drafter to do.
   */
  it("⛔ a template starts a drawing from it", () => {
    expect(door("/srv/office.amdt")).toBe("template");
    expect(door("/srv/office.dwt")).toBe("template");
  });

  /**
   * ⚠ OPEN refuses a DWG and names IMPORT (the ruling of 2026-09-09), and a
   * drop already sends it there; the launch does the same.
   */
  it("⛔ a foreign format IMPORTS, as a drop does", () => {
    for (const p of ["/a/plan.dwg", "/a/plan.DXF", "/a/part.step", "/a/m.3dm", "/a/logo.svg"]) expect(door(p), p).toBe("import");
  });

  it("⚠ a file with NO extension goes to IMPORT, which reads its bytes", () => {
    expect(door("/home/me/drawing")).toBe("import");
  });

  it("⛔ an UNKNOWN extension is refused with a sentence naming the file and the extension", () => {
    const r = launchRouteFor("/home/me/notes.xyz");
    expect(r).toEqual({ door: "refuse", sentence: t("launch.refuse.unknownFormat", { name: "notes.xyz", extension: "xyz" }) });
    expect(r.door === "refuse" && r.sentence).toContain("notes.xyz");
    expect(r.door === "refuse" && r.sentence).not.toContain("/home/me");
  });

  /** ⚠ Rust keeps a URI it cannot make a local path of — `https:`, `smb:`, `file://otherhost/`. */
  it("⚠ a URI that is not a local file is refused, and says so", () => {
    for (const uri of ["https://example.com/a.amdr", "file://otherhost/share/a.amdr", "smb://nas/plans/a.amdr"]) {
      expect(launchRouteFor(uri), uri).toEqual({ door: "refuse", sentence: t("launch.refuse.notLocal", { uri }) });
    }
  });

  it("routes valid amalgative://connect URIs to the pairing door and refuses invalid ones", () => {
    expect(launchRouteFor("amalgative://connect?url=https%3A%2F%2Fsync.example.com&pki=%2Fpki")).toEqual({
      door: "connect",
      serverUrl: "https://sync.example.com",
      pkiPath: "/pki",
    });
    expect(launchRouteFor("amalgative://other?url=https://sync.example.com").door).toBe("refuse");
  });

  it("routes v0.2.13 amalgative://open and amalgative-draft://open URIs to openResource", () => {
    expect(launchRouteFor("amalgative://open?kind=draft_space&id=sp1&label=Main")).toEqual({
      door: "openResource",
      resource: { kind: "draft_space", id: "sp1", label: "Main" },
    });
    expect(launchRouteFor("amalgative-draft://open?kind=planroom&id=pr2&code=XY")).toEqual({
      door: "openResource",
      resource: { kind: "planroom", id: "pr2", code: "XY" },
    });
  });
});

describe("⛔ the files are handed to their commands, in order", () => {
  it("invokes the connect door for amalgative://connect URIs and echoes paired server", async () => {
    const paired: string[] = [];
    const said: string[] = [];
    const handed = await handLaunched(
      ["amalgative://connect?url=http%3A%2F%2F10.0.0.9%3A8080"],
      {
        open: async () => {},
        import: async () => {},
        template: async () => {},
        connect: async (url) => {
          paired.push(url);
        },
      },
      (text, kind) => said.push(`${kind}: ${text}`),
    );
    expect(handed).toBe(1);
    expect(paired).toEqual(["http://10.0.0.9:8080"]);
    expect(said).toEqual([`info: ${t("launch.echo.pairedServer", { url: "http://10.0.0.9:8080" })}`]);
  });

  it("⛔ SEVERAL files, each to its door, in the order given; a refusal costs only itself", async () => {
    const ran: LaunchDoor[] = [];
    const said: string[] = [];
    const handed = await handLaunched(
      ["/a/one.amdr", "/a/two.dwg", "/a/notes.xyz", "/a/three.amdt"],
      {
        open: async () => ran.push("open"),
        import: async () => ran.push("import"),
        template: async () => ran.push("template"),
      },
      (text, kind) => said.push(`${kind}: ${text}`),
    );
    expect(handed).toBe(3);
    expect(ran).toEqual(["open", "import", "template"]);
    expect(said).toEqual([`error: ${t("launch.refuse.unknownFormat", { name: "notes.xyz", extension: "xyz" })}`]);
  });

  /**
   * ⚠⚠ **Two batches must not overlap**: starting a command cancels the one
   * running, so a second launch arriving mid-OPEN would cancel that read.
   */
  it("⛔ a second batch waits for the first to finish", async () => {
    const log: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const doors = (tag: string, wait?: Promise<void>) => ({
      open: async () => {
        log.push(`${tag} start`);
        await wait;
        log.push(`${tag} end`);
      },
      import: async () => {},
      template: async () => {},
    });
    const first = queueLaunched(["/a/1.amdr"], doors("first", gate), () => {});
    const second = queueLaunched(["/a/2.amdr"], doors("second"), () => {});
    await new Promise((r) => setTimeout(r, 10));
    expect(log).toEqual(["first start"]);
    release();
    await Promise.all([first, second]);
    expect(log).toEqual(["first start", "first end", "second start", "second end"]);
  });
});

/** A `File` stand-in: a name and the bytes. */
const chosen = (name: string, bytes: Uint8Array): ChosenFile => ({ name, arrayBuffer: async () => bytes.slice().buffer });

/** The browser's file input, counting every time a command raises its chooser. */
function countChoosers() {
  const made: string[] = [];
  vi.stubGlobal("document", {
    body: { appendChild: () => {} },
    createElement: () => {
      const listeners = new Map<string, () => void>();
      const input = {
        type: "",
        accept: "",
        multiple: false,
        files: null,
        style: {} as Record<string, string>,
        setAttribute: () => {},
        remove: () => {},
        addEventListener: (k: string, f: () => void) => listeners.set(k, f),
        removeEventListener: (k: string) => listeners.delete(k),
        click: () => {
          made.push(input.accept);
          listeners.get("cancel")?.();
        },
      };
      return input;
    },
  });
  return made;
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetDocuments();
});

/**
 * ✅ **The real commands, not stand-ins.** vitest is the browser branch, so a
 * remembered file is a path the real readers can read; each is launched, and
 * each command must take it WITHOUT raising its chooser — the proof that the
 * file reached the door it was routed to.
 */
describe("✅ through the real OPEN, IMPORT and NEW FROM TEMPLATE", () => {
  it("⚠ vacuity: this is the browser branch, where a remembered file is readable", () => {
    expect(hasTauri()).toBe(false);
  });

  it("⛔ a launched DXF opens in a tab named after it, and no chooser is raised", async () => {
    const dxf = new TextEncoder().encode(
      ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "8", "0", "10", "0", "20", "0", "11", "7", "21", "5", "0", "ENDSEC", "0", "EOF", ""].join("\r\n"),
    );
    const choosers = countChoosers();
    resetDocuments();
    const off = serveDocuments(() => {
      const d = createDrawing();
      return { drawing: d, session: new CommandSession(d, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} }) };
    });
    const shell = new Drawing("s", "Shell");
    const said: { text: string; kind: string }[] = [];
    const ctx = {
      drawing: shell,
      history: historyFor(shell),
      echo: (text: string, kind = "info") => said.push({ text, kind }),
      refuse: (text: string) => said.push({ text, kind: "error" }),
      nextId: () => shell.nextId(),
    } as unknown as CommandContext;
    try {
      const plan = rememberFile(chosen("plan.dxf", dxf));
      const drawing = rememberFile(chosen("site.amdr", new Uint8Array([1, 2, 3])));
      const office = rememberFile(chosen("office.amdt", new Uint8Array([1, 2, 3])));
      const handed = await handLaunched(
        [plan, drawing, office],
        { open: () => openCommand.run(ctx), import: () => importCommand.run(ctx), template: () => templateCommand.run(ctx) },
        ctx.echo,
      );
      expect(handed).toBe(3);
      expect(choosers, "a command raised its chooser for a file it was handed").toEqual([]);
      // ⚠ The DXF landed whole, in a tab of its own; the other two are not
      // drawings, and each command said so in its own words and left no tab.
      expect(documents().map((d) => [documentLabel(d.drawing), d.drawing.totalCount])).toEqual([["plan", 1]]);
      expect(said.filter((s) => s.kind === "error").length, said.map((s) => s.text).join("\n")).toBeGreaterThanOrEqual(2);
      expect(shell.totalCount, "a launched file merged into the drawing in front").toBe(0);

      // ⚠ And none of them is left ARMED: the next run of each command asks.
      await openCommand.run(ctx);
      await importCommand.run(ctx);
      await templateCommand.run(ctx);
      expect(choosers).toHaveLength(3);
    } finally {
      off();
    }
  });
});

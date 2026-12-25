import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import type { UnderlayEntity } from "../../engine/scene/entity";
import type { PdfSheet } from "../../io/pdfImport";
import { rememberFile } from "../../ipc/browserFiles";
import { CommandSession } from "../session";
import { registry } from "../registry";
import {
  preselectUnderlayAttach,
  setUnderlaySheetReader,
  underlayAttachCommand,
} from "./underlayCommands";
import { clearPreselectedXrefAction, preselectXrefAction, xrefs } from "./xrefCommands";

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("underlay & xref drag-drop and browse preselection", () => {
  afterEach(() => {
    setUnderlaySheetReader(null);
    preselectUnderlayAttach(null);
    clearPreselectedXrefAction();
  });

  it("uses preselected drop path for underlay attach and draws live insertion footprint preview", async () => {
    const sheet = { page: 1, width: 200, height: 100 } as unknown as PdfSheet;
    setUnderlaySheetReader(async () => ({ ok: true, sheet }));

    const d = new Drawing("d", "D");
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });

    preselectUnderlayAttach({ path: "/drop/site.png" });
    const run = session.run(underlayAttachCommand);
    await settle();

    session.pointerMove({ x: 10, y: 20 });
    const preview = session.ghost.paths(1).lines;
    expect(preview).toEqual([
      [
        { x: 10, y: 20 },
        { x: 210, y: 20 },
        { x: 210, y: 120 },
        { x: 10, y: 120 },
        { x: 10, y: 20 },
      ],
    ]);

    session.submitText("10,20");
    await settle();
    session.submitText("1");
    await settle();
    session.submitText("0");
    await settle();
    await run;

    const u = [...d.modelSpace().ordered()].find((e): e is UnderlayEntity => e.type === "underlay");
    expect(u).toBeDefined();
    expect(u!.source).toEqual({ path: "/drop/site.png", page: 1 });
    expect(u!.at).toEqual({ x: 10, y: 20 });
  });

  it("uses preselected drop path for Xref Attach and prompts directly for insertion point", async () => {
    const dxf = [
      "0", "SECTION", "2", "ENTITIES",
      "0", "LINE", "8", "0",
      "10", "0", "20", "0", "30", "0",
      "11", "5", "21", "0", "31", "0",
      "0", "ENDSEC", "0", "EOF",
    ].join("\n");
    const token = rememberFile({
      name: "detail.dxf",
      async arrayBuffer() {
        return new TextEncoder().encode(dxf).buffer;
      },
    });

    let resolvePrompt: (() => void) | null = null;
    const promptReady = new Promise<void>((r) => {
      resolvePrompt = r;
    });
    const d = new Drawing("host", "Host");
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {
        if (session.pendingKind === "point" && resolvePrompt) {
          const done = resolvePrompt;
          resolvePrompt = null;
          done();
        }
      },
      onEcho: () => {},
    });

    preselectXrefAction("Attach", { path: token });
    const run = session.run(registry.get("xref.manage")!);
    await promptReady;
    session.submitText("50,60");
    await run;

    const list = xrefs(d);
    expect(list).toHaveLength(1);
    expect(list[0]!.source!.path).toBe(token);
  });
});

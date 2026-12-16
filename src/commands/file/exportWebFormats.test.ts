import { afterEach, describe, expect, it, vi } from "vitest";
import "../registry";
import { exportCommand } from "./transferCommands";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import type { CommandContext } from "../types";

const writtenFiles: { path: string; size: number }[] = [];

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    hasTauri: () => false,
    writeFileBytes: vi.fn(async (path: string, bytes: Uint8Array) => {
      writtenFiles.push({ path, size: bytes.byteLength });
    }),
    writeTextFile: vi.fn(async (path: string, text: string) => {
      writtenFiles.push({ path, size: text.length });
    }),
  };
});

function ctx(echoes: string[]): CommandContext {
  const d = new Drawing("d-web-exp", "Part");
  d.add(makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer));
  return { drawing: d, echo: (text: string) => echoes.push(text) } as unknown as CommandContext;
}

const g = globalThis as unknown as {
  showOpenFilePicker?: unknown;
  showSaveFilePicker?: unknown;
};
const origOpen = g.showOpenFilePicker;
const origSave = g.showSaveFilePicker;

afterEach(() => {
  writtenFiles.length = 0;
  if (origOpen === undefined) delete g.showOpenFilePicker;
  else g.showOpenFilePicker = origOpen;
  if (origSave === undefined) delete g.showSaveFilePicker;
  else g.showSaveFilePicker = origSave;
});

describe("Chromium multi-format EXPORT save picker", () => {
  it("passes all EXPORT format rows to showSaveFilePicker and omits the single-format browser note", async () => {
    let seenTypes: Array<{ description?: string; accept: Record<string, string[]> }> = [];
    g.showOpenFilePicker = async () => [];
    g.showSaveFilePicker = async (opts?: { types?: typeof seenTypes }) => {
      seenTypes = opts?.types ?? [];
      return {
        name: "Part.svg",
        getFile: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }),
        createWritable: async () => ({ write: async () => undefined, close: async () => undefined }),
        isSameEntry: async () => false,
      };
    };

    const echoes: string[] = [];
    await exportCommand.run(ctx(echoes));

    const extensions = seenTypes.flatMap((t) => Object.values(t.accept).flat());
    expect(extensions).toContain(".dxf");
    expect(extensions).toContain(".stl");
    expect(extensions).toContain(".svg");
    expect(extensions).toContain(".pdf");
    expect(writtenFiles).toHaveLength(1);
    expect(writtenFiles[0]!.path.endsWith("/Part.svg")).toBe(true);
    expect(echoes.some((e) => e.includes("STLOUT"))).toBe(false);
  });
});

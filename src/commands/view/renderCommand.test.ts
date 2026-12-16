import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import { CommandSession } from "../session";
import { registerRender3DCapture } from "../../engine/render3d/renderCapture";
import { renderCommand } from "./renderCommand";
import { CATALOG } from "../../i18n/catalog";

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickSaveFormats: vi.fn(async () => "/tmp/render-out.png"),
    writeFileBytes: vi.fn(async () => undefined),
  };
});

import { pickSaveFormats, writeFileBytes } from "../../ipc/commands";

const settle = () => new Promise<void>((r) => setTimeout(r, 0));

function makeHarness() {
  const drawing = new Drawing("d1", "Shop.amdr");
  const said: { text: string; kind: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind = "info") => said.push({ text, kind }),
  });
  return { drawing, session, said, history: new History() };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("RENDER command", () => {
  it("refuses cleanly when no 3D viewport is open", async () => {
    const { session, said } = makeHarness();
    await session.run(renderCommand);
    expect(said[said.length - 1]).toEqual({
      text: CATALOG["view.render.echo.need3d"],
      kind: "error",
    });
    expect(writeFileBytes).not.toHaveBeenCalled();
  });

  it("captures and writes a PNG at FullHD (default) and 4K presets", async () => {
    const captureSpy = vi.fn(async (w: number, h: number) => new Uint8Array([137, 80, 78, 71, w & 0xff, h & 0xff]));
    const unregister = registerRender3DCapture("pane-3d", captureSpy);
    try {
      const { session, said } = makeHarness();
      const runDefault = session.run(renderCommand);
      await settle();
      session.submitText("");
      await settle();
      session.submitText("");
      await runDefault;
      expect(captureSpy).toHaveBeenCalledWith(1920, 1080);
      expect(writeFileBytes).toHaveBeenCalledWith("/tmp/render-out.png", expect.any(Uint8Array));
      expect(said[said.length - 1]!.text).toContain("1920×1080");

      const run4k = session.run(renderCommand);
      await settle();
      session.submitText("4K");
      await settle();
      session.submitText("Studio");
      await run4k;
      expect(captureSpy).toHaveBeenCalledWith(3840, 2160, { lightingPreset: "studio" });
    } finally {
      unregister();
    }
  });

  it("exits cleanly when the save dialog is cancelled", async () => {
    vi.mocked(pickSaveFormats).mockResolvedValueOnce(null);
    const captureSpy = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const unregister = registerRender3DCapture("pane-3d", captureSpy);
    try {
      const { session } = makeHarness();
      const run = session.run(renderCommand);
      await settle();
      session.submitText("HD");
      await settle();
      session.submitText("Transparent");
      await run;
      expect(captureSpy).not.toHaveBeenCalled();
      expect(writeFileBytes).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });
});

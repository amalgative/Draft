import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import { CommandSession } from "../session";
import { registerRender3DCapture } from "../../engine/render3d/renderCapture";
import { clearCameraBookmarks, saveCameraBookmark } from "../../engine/render3d/cameraBookmarks";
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
  clearCameraBookmarks();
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

      const run8k = session.run(renderCommand);
      await settle();
      session.submitText("8K");
      await settle();
      session.submitText("");
      await run8k;
      expect(captureSpy).toHaveBeenCalledWith(7680, 4320);

      const run16k = session.run(renderCommand);
      await settle();
      session.submitText("16K");
      await settle();
      session.submitText("");
      await run16k;
      expect(captureSpy).toHaveBeenCalledWith(15360, 8640);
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

  it("supports Clay, Technical, and Batch camera bookmark rendering", async () => {
    const captureSpy = vi.fn(async (w: number, h: number) => new Uint8Array([137, 80, 78, 71, w & 0xff, h & 0xff]));
    const unregister = registerRender3DCapture("pane-3d", captureSpy);
    try {
      const { drawing, session, said } = makeHarness();

      const runClay = session.run(renderCommand);
      await settle();
      session.submitText("HD");
      await settle();
      session.submitText("Clay");
      await runClay;
      expect(captureSpy).toHaveBeenCalledWith(1280, 720, { renderStyle: "clay" });

      const runTech = session.run(renderCommand);
      await settle();
      session.submitText("HD");
      await settle();
      session.submitText("Technical");
      await runTech;
      expect(captureSpy).toHaveBeenCalledWith(1280, 720, { renderStyle: "technical" });

      saveCameraBookmark(drawing.id, {
        name: "North Iso",
        orbit: { azimuth: 0.8, elevation: 0.6, roll: 0, halfHeight: 50, target: { x: 0, y: 0, z: 0 } },
        projection: "perspective",
        fov: 45,
      });
      saveCameraBookmark(drawing.id, {
        name: "Detail Cam",
        orbit: { azimuth: 1.5, elevation: 0.4, roll: 0, halfHeight: 20, target: { x: 10, y: 0, z: 0 } },
        projection: "orthographic",
        fov: 45,
      });

      const runBatch = session.run(renderCommand);
      await settle();
      session.submitText("FullHD");
      await settle();
      session.submitText("Batch");
      await settle();
      session.submitText("Studio");
      await runBatch;
      expect(writeFileBytes).toHaveBeenCalledWith("/tmp/render-out-North Iso.png", expect.any(Uint8Array));
      expect(writeFileBytes).toHaveBeenCalledWith("/tmp/render-out-Detail Cam.png", expect.any(Uint8Array));
      expect(said[said.length - 1]!.text).toContain("2");
    } finally {
      unregister();
    }
  });

  it("renders 8 evenly spaced 45-degree PNG frames in Turntable mode", async () => {
    const captureSpy = vi.fn(async (w: number, h: number) => new Uint8Array([137, 80, 78, 71, w & 0xff, h & 0xff]));
    const unregister = registerRender3DCapture("pane-3d", captureSpy);
    try {
      const { session, said } = makeHarness();
      const runTurn = session.run(renderCommand);
      await settle();
      session.submitText("HD");
      await settle();
      session.submitText("Turntable");
      await settle();
      session.submitText("Clay");
      await runTurn;

      expect(captureSpy).toHaveBeenCalledTimes(8);
      for (const deg of [0, 45, 90, 135, 180, 225, 270, 315]) {
        expect(captureSpy).toHaveBeenCalledWith(1280, 720, { renderStyle: "clay", azimuthDeltaDeg: deg });
        expect(writeFileBytes).toHaveBeenCalledWith(
          `/tmp/render-out-${String(deg).padStart(3, "0")}deg.png`,
          expect.any(Uint8Array),
        );
      }
      expect(said[said.length - 1]!.text).toContain("8");
    } finally {
      unregister();
    }
  });
});

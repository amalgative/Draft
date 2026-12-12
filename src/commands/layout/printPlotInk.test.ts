import { describe, expect, it, vi } from "vitest";

/**
 * The PRINTER half of GREY (decided 2026-10-06): the file is already grey, and
 * the DRIVER is asked for greyscale too — a colour printer otherwise builds a
 * PDF grey out of composite colour ink, and an underlay the file leaves in
 * colour is greyed only there. MONO and COLOUR do not ask.
 *
 * ⚠ The spooler, the staging path and the file write are the platform's, so
 * they are stubbed; what is measured is the request `printPlot` makes.
 */
const spooled: { grayscale: boolean }[] = [];
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => "/tmp/staged.pdf" }));
vi.mock("../../ipc/print", () => ({
  spoolPdf: async (_path: string, _printer: string, options: { grayscale: boolean }) => {
    spooled.push(options);
    return { ok: true, message: "queued" };
  },
}));
vi.mock("../../ipc/commands", async (original) => ({
  ...(await original<typeof import("../../ipc/commands")>()),
  hasTauri: () => true,
  writeFileBytes: async () => {},
  fontFor: async () => null,
}));

const { printPlot } = await import("./printPlot");
const { Drawing } = await import("../../engine/scene/drawing");
const { makeLine } = await import("../../engine/scene/entity");
const { pt } = await import("../../engine/geometry/vec");

function sheet() {
  const d = new Drawing("d", "D");
  const layout = d.addLayout("A", { width: 12, height: 9 }, "layout:a");
  d.setActiveSpace(layout.id);
  d.add({ ...makeLine("l", pt(1, 1), pt(10, 1), "0"), color: "#ff0000" });
  return { d, layout };
}

describe("printing in GREY asks the driver for greyscale", () => {
  it("GREY asks; COLOUR and MONO do not", async () => {
    const { d, layout } = sheet();
    spooled.length = 0;
    for (const ink of ["gray", "color", "mono"] as const) {
      const r = await printPlot(d, layout, "Studio", { ink });
      expect(r.ok, r.message).toBe(true);
    }
    expect(spooled.map((o) => o.grayscale)).toEqual([true, false, false]);
  });
});

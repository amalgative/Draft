import { describe, expect, it, vi } from "vitest";

/**
 * The PRINTER door of a SET (decided 2026-10-06): `printPlot` hands the queue's
 * printable area to `planSet`, so each sheet's fit is made for that printer —
 * and a queue that could not answer is SAID on the result line.
 *
 * ⚠ The spooler, the staging path and the file write are the platform's, so
 * they are stubbed (`printPlotInk.test.ts`'s pattern); what is measured is the
 * file `printPlot` hands the spooler.
 */
const written: Uint8Array[] = [];
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => "/tmp/staged.pdf" }));
vi.mock("../../ipc/print", () => ({
  spoolPdf: async () => ({ ok: true, message: "queued" }),
}));
vi.mock("../../ipc/commands", async (original) => ({
  ...(await original<typeof import("../../ipc/commands")>()),
  hasTauri: () => true,
  writeFileBytes: async (_path: string, bytes: Uint8Array) => void written.push(bytes),
  fontFor: async () => null,
}));

const { printPlot } = await import("./printPlot");
const { Drawing } = await import("../../engine/scene/drawing");
const { makeLine } = await import("../../engine/scene/entity");
const { pt } = await import("../../engine/geometry/vec");
const { PAPER_SIZES } = await import("../../engine/scene/layout");
const { deviceInk, pageStream } = await import("../../engine/export/pdfDeviceInk");
const { useSettingsStore } = await import("../../state/settingsStore");

/** The HL-L2300D's Letter, as its queue answered. */
const HL = [{ name: "Letter", width: 612, height: 792, left: 8, bottom: 8, right: 8, top: 16 }];

function twoSheetsFitToLetter() {
  useSettingsStore.getState().setUnits({ baseUnit: "inches" });
  const d = new Drawing("d", "D");
  d.savePageSetup({
    name: "Fit",
    paperIs: "plot",
    paperName: "ANSI-A",
    scaleMode: { kind: "fit" },
    areaId: "sheet",
    monochrome: false,
  });
  const sheets = ["A1", "A2"].map((n) => {
    const s = d.addLayout(n, PAPER_SIZES["ARCH-D"].size, `layout:${n}`);
    s.pageSetup = "Fit";
    d.setActiveSpace(s.id);
    d.add(makeLine(`e${n}`, pt(0, 0), pt(36, 24), "0"));
    return s;
  });
  return { d, sheets };
}

describe("⛔ printing a SET fits each sheet into the QUEUE's area", () => {
  it("the queue's 16 pt at the sides, measured in the file spooled", async () => {
    const { d, sheets } = twoSheetsFitToLetter();
    written.length = 0;
    const r = await printPlot(d, sheets[0]!, "HL", { sheets, areas: HL });
    expect(r.ok, r.message).toBe(true);
    const xs = deviceInk(await pageStream(written[0]!)).map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(16, 3);
    expect(r.message).not.toContain("Printer margins unknown");
  });

  it("⛔ a queue that could not answer: the quarter inch, and the result line SAYS so", async () => {
    const { d, sheets } = twoSheetsFitToLetter();
    written.length = 0;
    const r = await printPlot(d, sheets[0]!, "HL", { sheets, areas: null });
    expect(r.ok, r.message).toBe(true);
    const xs = deviceInk(await pageStream(written[0]!)).map((p) => p.x);
    expect(Math.min(...xs)).toBeCloseTo(18, 3);
    expect(r.message).toContain("Printer margins unknown for HL, using 0.25 inches.");
  });
});

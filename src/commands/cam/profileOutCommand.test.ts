import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PROFILEOUT and EXPORT's laser row, DRIVEN — through a real `CommandSession`
 * and the real `exportCommand`, with only the two things a test cannot do mocked:
 * the dialog's answer and the disk. `profileExport.test.ts` proves the pipeline;
 * this proves both doors reach it and that what the drafter reads is what it did.
 */
let savedAs: string | null = "/tmp/cut/sheet.dxf";
let dialogs = 0;
const written: { path: string; text: string }[] = [];
/** EXPORT's answer: the path, and WHICH ROW the drafter accepted it under. */
let exportChoice: { path: string | null; row: string | null } = { path: null, row: null };

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  const { noteFormatChosen } = await import("../../ui/common/fileDialogChoice");
  return {
    ...actual,
    pickSaveAs: vi.fn(async () => {
      dialogs++;
      return savedAs;
    }),
    // ⚠ The chooser's own side of the contract, done the way `FileChooser`
    // does it: the row is noted against the caller's own `formats` array.
    pickSaveFormats: vi.fn(async (_name: string, formats: readonly { label: string; extensions: readonly string[] }[]) => {
      dialogs++;
      const row = formats.find((f) => f.label === exportChoice.row);
      if (row) noteFormatChosen(formats, row);
      return exportChoice.path;
    }),
    writeTextFile: vi.fn(async (path: string, text: string) => {
      written.push({ path, text });
    }),
  };
});

import "../registry";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { exportCommand } from "../file/transferCommands";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeEllipse, makeLine, makePolyline, makeText, type Entity } from "../../engine/scene/entity";
import { exactLoopArea } from "../../engine/scene/regionArea";
import { importDxf } from "../../io/dxfImport";
import { t, tPlural } from "../../i18n/t";
import { useSettingsStore } from "../../state/settingsStore";
import type { CommandContext } from "../types";

const settle = () => new Promise((r) => setTimeout(r, 0));
const v = (x: number, y: number, bulge = 0) => ({ x, y, bulge });
const line = (id: string, ax: number, ay: number, bx: number, by: number): Entity =>
  makeLine(id, { x: ax, y: ay }, { x: bx, y: by }, "0");

/** A 600 × 400 sheet: a clockwise plate, an outline open by 0.05 and one by 0.2, a label. */
function sheet(): Drawing {
  const d = new Drawing("d", "Sheet");
  d.add(makePolyline("plate", [v(0, 0), v(0, 100), v(150, 100), v(150, 0)], true, "0"));
  for (const [p, x, gap] of [["a", 200, 0.05], ["b", 400, 0.2]] as const) {
    d.add(line(`${p}1`, x + gap, 0, x + 150, 0));
    d.add(line(`${p}2`, x + 150, 0, x + 150, 100));
    d.add(line(`${p}3`, x + 150, 100, x, 100));
    d.add(line(`${p}4`, x, 100, x, 0));
  }
  d.add(makePolyline("far", [v(580, 380), v(600, 380), v(600, 400), v(580, 400)], true, "0"));
  d.add(makeText("label", { x: 5, y: 5 }, "PLATE A", 4, "0"));
  d.setSelection([...d.all()].map((e) => e.id));
  return d;
}

async function run(d: Drawing, answers: readonly string[], prompts: string[] = [], id = "cam.profileout"): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  const running = session.run(registry.get(id)!);
  for (const a of answers) {
    await settle();
    const deadline = Date.now() + 15_000;
    while (!session.prompt && Date.now() < deadline) await settle();
    prompts.push(session.prompt);
    session.submitText(a);
  }
  await running;
  return log;
}

const records = (text: string, type: string): number =>
  text.split("\r\n").filter((l, i, a) => a[i - 1] === "0" && l === type).length;

beforeEach(() => {
  savedAs = "/tmp/cut/sheet.dxf";
  dialogs = 0;
  written.length = 0;
  exportChoice = { path: null, row: null };
  useSettingsStore.setState((s) => ({
    units: { ...s.units, length: "decimal", precision: 4, baseUnit: "millimeters" },
    drafting: { ...s.drafting, dxfVersion: "R2000", camKerf: 0 },
  }));
});

describe("PROFILEOUT", () => {
  it("is registered under the alias it documents, in the CAM namespace", () => {
    expect(registry.resolve("profileout")?.id).toBe("cam.profileout");
  });

  it("⚠⚠ Enter takes the default: the 0.05 gap is bridged and REPORTED with its size and ends", async () => {
    const log = await run(sheet(), ["", ""]);
    expect(written).toHaveLength(1);
    const bridge = log.filter((l) => l.startsWith("Bridged a gap"));
    expect(bridge, log.join("\n")).toEqual([
      t("profileOut.echo.bridge", { size: "0.0500", from: "(200.0500, 0.0000)", to: "(200.0000, 0.0000)" }),
    ]);
    // The tolerance is stated, as the default, whatever was bridged.
    expect(log.some((l) => l.startsWith("Gaps up to 0.0721 were healed — a ten-thousandth"))).toBe(true);
    // The 0.2 outline is written open, and said to be.
    expect(log).toContain(tPlural("profileOut.echo.open", 1));
  });

  it("⚠⚠ text is left out of the file and the report says so", async () => {
    const log = await run(sheet(), ["", ""]);
    expect(records(written[0].text, "TEXT") + records(written[0].text, "MTEXT")).toBe(0);
    expect(log).toContain(t("profileOut.echo.leftOut.notLinework", { types: "text (1)" }));
  });

  it("a tolerance typed at the prompt heals the 0.2 gap too, and is reported as given", async () => {
    const log = await run(sheet(), ["0.3", ""]);
    expect(log.filter((l) => l.startsWith("Bridged a gap"))).toHaveLength(2);
    expect(log).toContain(t("profileOut.echo.toleranceSet", { size: "0.3000" }));
    expect(log.some((l) => l.startsWith("Open"))).toBe(false);
  });

  it("⚠ the plate drawn clockwise is reported as turned round", async () => {
    const log = await run(sheet(), ["", ""]);
    // Only the plate: the line outlines are drawn anticlockwise, and so is "far".
    expect(log).toContain(tPlural("profileOut.echo.reversed", 1));
  });

  it("⛔ a self-crossing outline is refused BEFORE the dialog, with where", async () => {
    const d = new Drawing("d", "D");
    d.add(makePolyline("bow", [v(0, 0), v(10, 10), v(10, 0), v(0, 10)], true, "0"));
    d.setSelection(["bow"]);
    const log = await run(d, ["", ""]);
    expect(dialogs, "asked where to save a file that will not be written").toBe(0);
    expect(written).toEqual([]);
    expect(log).toContain(t("profileOut.refuse.headline"));
    expect(log).toContain(t("profileOut.refuse.selfCrossing", { at: "(5.0000, 5.0000)" }));
  });

  it("changes nothing in the drawing — the bridges live only in the file", async () => {
    const d = sheet();
    const before = JSON.stringify([...d.all()]);
    await run(d, ["", ""]);
    expect(JSON.stringify([...d.all()])).toBe(before);
  });
});

/**
 * ⛔ **S6, the kerf — driven.** `kerf.test.ts` and `profileExport.test.ts`
 * MEASURE the offset; this proves the drafter's number reaches it, in the unit
 * the prompt named, is remembered for EXPORT's row, and is SAID on every export.
 * Each written file is measured here too: a kerf echoed but not applied would be
 * the wrong size and look right.
 */
describe("PROFILEOUT: the kerf", () => {
  /** A 100 × 50 plate drawn clockwise, with a Ø20 bore. */
  function plate(notch = 0): Drawing {
    const d = new Drawing("d", "Plate");
    const n = notch / 2;
    d.add(
      makePolyline(
        "plate",
        notch
          ? [v(0, 0), v(0, 50), v(50 - n, 50), v(50 - n, 45), v(50 + n, 45), v(50 + n, 50), v(100, 50), v(100, 0)]
          : [v(0, 0), v(0, 50), v(100, 50), v(100, 0)],
        true,
        "0",
      ),
    );
    d.add(makeCircle("bore", { x: 30, y: 25 }, 10, "0"));
    d.setSelection([...d.all()].map((e) => e.id));
    return d;
  }

  /** Each written polyline's signed area, read back through Draft's own reader. */
  const areas = (text: string): number[] => {
    let n = 0;
    return importDxf(text, () => `r${++n}`)
      .entities.filter((e): e is Extract<Entity, { type: "polyline" }> => e.type === "polyline")
      .map((e) => exactLoopArea(e.vertices))
      .sort((a, b) => b - a);
  };

  it("⚠⚠ the prompt names the unit; 0.2 grows the plate to 100.2 × 50.2 and shrinks the bore to 9.9 — measured in the file", async () => {
    const prompts: string[] = [];
    const log = await run(plate(), ["", "0.2"], prompts);
    expect(prompts[1], "the session adds its own colon").toBe(`${t("profileOut.prompt.kerf", { unit: "millimeters", size: "0.0000" })}: `);
    const [part, hole] = areas(written[0].text);
    // Steiner: a rectangle grown by a disc of 0.1 — A + P·d + π·d².
    expect(part).toBeCloseTo(5000 + 300 * 0.1 + Math.PI * 0.01, 9);
    expect(hole).toBeCloseTo(-Math.PI * 9.9 ** 2, 9);
    expect(log).toContain(t("profileOut.echo.kerf", { kerf: "0.2000", half: "0.1000" }));
  });

  it("⚠ the kerf given is remembered: the next PROFILEOUT offers it, and Enter takes it", async () => {
    await run(plate(), ["", "0.2"]);
    expect(useSettingsStore.getState().drafting.camKerf).toBe(0.2);
    const prompts: string[] = [];
    written.length = 0;
    await run(plate(), ["", ""], prompts);
    expect(prompts[1]).toBe(`${t("profileOut.prompt.kerf", { unit: "millimeters", size: "0.2000" })}: `);
    expect(areas(written[0].text)[1]).toBeCloseTo(-Math.PI * 9.9 ** 2, 9);
  });

  it("⛔⛔ the control: kerf 0 writes the drawn size exactly, and SAYS there was no kerf", async () => {
    const log = await run(plate(), ["", ""]);
    const [part, hole] = areas(written[0].text);
    expect(part).toBeCloseTo(5000, 9);
    expect(hole).toBeCloseTo(-Math.PI * 100, 9);
    expect(log).toContain(t("profileOut.echo.kerfNone"));
    expect(log.some((l) => l.startsWith("Kerf "))).toBe(false);
  });

  it("⛔ a notch 0.2 wide at kerf 0.3 is refused BEFORE the dialog, with where, its width and the kerf", async () => {
    const log = await run(plate(0.2), ["", "0.3"]);
    expect(dialogs).toBe(0);
    expect(written).toEqual([]);
    expect(log).toContain(t("profileOut.refuse.headline"));
    expect(log).toContain(
      t("profileOut.refuse.narrowFeature", { at: "(50.0000, 45.0000)", width: "0.2000", kerf: "0.3000" }),
    );
  });

  it("⛔ two parts 0.1 apart at kerf 0.2 would overlap once offset: refused, with where", async () => {
    const d = new Drawing("d", "Pair");
    d.add(makePolyline("a", [v(0, 0), v(10, 0), v(10, 10), v(0, 10)], true, "0"));
    d.add(makePolyline("b", [v(10.1, 0), v(20, 0), v(20, 10), v(10.1, 10)], true, "0"));
    d.setSelection(["a", "b"]);
    const log = await run(d, ["", "0.2"]);
    expect(written).toEqual([]);
    expect(log.some((l) => l.startsWith("Offset by half the kerf of 0.2000"))).toBe(true);
    // The control: the same pair 0.3 apart is written.
    const e = new Drawing("e", "Pair");
    e.add(makePolyline("a", [v(0, 0), v(10, 0), v(10, 10), v(0, 10)], true, "0"));
    e.add(makePolyline("b", [v(10.3, 0), v(20, 0), v(20, 10), v(10.3, 10)], true, "0"));
    e.setSelection(["a", "b"]);
    await run(e, ["", "0.2"]);
    expect(written).toHaveLength(1);
  });

  it("an open score line is cut on its line, and the report says so", async () => {
    const d = plate();
    d.add(line("score", 60, 10, 90, 10));
    d.setSelection([...d.all()].map((x) => x.id));
    const log = await run(d, ["", "0.2"]);
    expect(log).toContain(tPlural("profileOut.echo.kerfOpen", 1));
  });
});

/**
 * ⛔⛔ **THE EXPORT ROW, and the reason the chooser now says which row.** The laser
 * row and the DXF row both write `.dxf`, so the path cannot tell them apart. The
 * control is as important as the case: the same path under the DXF row must still
 * be the ordinary DXF, text and all.
 */
describe("EXPORT's laser-profiles row", () => {
  const ctxFor = (d: Drawing, echoes: string[]): CommandContext =>
    ({
      drawing: d,
      echo: (text: string) => echoes.push(text),
      refuse: (text: string) => echoes.push(text),
      getString: async () => {
        throw new Error("EXPORT must not ask at the command line");
      },
    }) as unknown as CommandContext;

  it("⚠⚠ the row writes the WHOLE drawing's cut file — no text, no prompt", async () => {
    exportChoice = { path: "/tmp/cut/all.dxf", row: t("fileDialog.format.camProfiles") };
    const echoes: string[] = [];
    await exportCommand.run(ctxFor(sheet(), echoes));
    expect(written).toHaveLength(1);
    expect(records(written[0].text, "TEXT") + records(written[0].text, "MTEXT")).toBe(0);
    expect(records(written[0].text, "LWPOLYLINE")).toBe(4);
    expect(echoes).toContain(t("profileOut.echo.leftOut.notLinework", { types: "text (1)" }));
  });

  it("⚠⚠ the row uses the REMEMBERED kerf, measured in the file, and says so — and says so when there is none", async () => {
    exportChoice = { path: "/tmp/cut/all.dxf", row: t("fileDialog.format.camProfiles") };
    const d = new Drawing("d", "Plate");
    d.add(makePolyline("plate", [v(0, 0), v(100, 0), v(100, 50), v(0, 50)], true, "0"));
    useSettingsStore.getState().setDrafting({ camKerf: 0.2 });
    const echoes: string[] = [];
    await exportCommand.run(ctxFor(d, echoes));
    let n = 0;
    const read = importDxf(written[0].text, () => `r${++n}`).entities[0] as Extract<Entity, { type: "polyline" }>;
    expect(exactLoopArea(read.vertices)).toBeCloseTo(5000 + 300 * 0.1 + Math.PI * 0.01, 9);
    expect(echoes).toContain(t("profileOut.echo.kerf", { kerf: "0.2000", half: "0.1000" }));

    useSettingsStore.getState().setDrafting({ camKerf: 0 });
    const none: string[] = [];
    await exportCommand.run(ctxFor(d, none));
    n = 0;
    const plain = importDxf(written[1].text, () => `r${++n}`).entities[0] as Extract<Entity, { type: "polyline" }>;
    expect(exactLoopArea(plain.vertices)).toBeCloseTo(5000, 9);
    expect(none).toContain(t("profileOut.echo.kerfNone"));
  });

  it("⛔ the control: the same .dxf under the DXF row is the ordinary DXF, text included", async () => {
    exportChoice = { path: "/tmp/cut/all.dxf", row: "DXF" };
    await exportCommand.run(ctxFor(sheet(), []));
    expect(written).toHaveLength(1);
    expect(records(written[0].text, "TEXT") + records(written[0].text, "MTEXT")).toBeGreaterThan(0);
  });

  it("⚠ no row recorded — headless, or All files — falls back to the extension: ordinary DXF", async () => {
    exportChoice = { path: "/tmp/cut/all.dxf", row: null };
    await exportCommand.run(ctxFor(sheet(), []));
    expect(records(written[0].text, "LINE")).toBeGreaterThan(0);
  });

  it("⚠ objects on a layer that is off are left out and COUNTED", async () => {
    const d = sheet();
    d.addLayer({ ...d.layer("0")!, id: "old", name: "OLD", on: false });
    d.add({ ...line("hidden", 700, 0, 800, 0), layerId: "old" });
    exportChoice = { path: "/tmp/cut/all.dxf", row: t("fileDialog.format.camProfiles") };
    const echoes: string[] = [];
    await exportCommand.run(ctxFor(d, echoes));
    expect(echoes).toContain(tPlural("profileOut.echo.hidden", 1));
    expect(written[0].text).not.toContain("\r\nOLD\r\n");
  });
});

/* ─────────────────────────────── S4, S5 and the SVG, through both doors */

/** The root `<svg>` tag's attributes, and every path's `d`. */
function svgParts(text: string): { root: Record<string, string>; ds: string[] } {
  const root: Record<string, string> = {};
  for (const m of /<svg\b[^>]*>/.exec(text)![0].matchAll(/([\w:-]+)="([^"]*)"/g)) root[m[1]] = m[2];
  return { root, ds: [...text.matchAll(/<path d="([^"]*)"/g)].map((m) => m[1]) };
}

describe("PROFILESVG", () => {
  const plate = (): Drawing => {
    const d = new Drawing("d", "Plate");
    d.add(makePolyline("plate", [v(0, 0), v(0, 50), v(100, 50), v(100, 0)], true, "0"));
    d.add(makeCircle("bore", { x: 30, y: 25 }, 10, "0"));
    d.setSelection([...d.all()].map((e) => e.id));
    return d;
  };

  it("is registered under the alias it documents, in the CAM namespace", () => {
    expect(registry.resolve("profilesvg")?.id).toBe("cam.profilesvg");
  });

  it("⚠⚠ the same prompts, an .svg file, 100.2mm × 50.2mm at kerf 0.2, and the report says the size", async () => {
    savedAs = "/tmp/cut/plate";
    const log = await run(plate(), ["", "0.2"], [], "cam.profilesvg");
    expect(written).toHaveLength(1);
    expect(written[0].path).toBe("/tmp/cut/plate.svg");
    const { root, ds } = svgParts(written[0].text);
    expect([root.width, root.height]).toEqual(["100.2mm", "50.2mm"]);
    expect(ds).toHaveLength(2);
    // The bore: two arcs of the offset radius, 9.9.
    expect(ds.find((d) => /^M39\.9 /.test(d))).toMatch(/^M39\.9 -25 A9\.9 9\.9 0 0 1 20\.1 -25 A9\.9 9\.9 0 0 1 39\.9 -25 Z$/);
    expect(log).toContain(tPlural("profileOut.echo.writtenSvg", 2, { width: "100.2000", height: "50.2000", unit: "mm" }));
    expect(log).toContain(t("profileOut.echo.kerf", { kerf: "0.2000", half: "0.1000" }));
  });

  it("⛔ refusals come BEFORE the dialog, as PROFILEOUT's do", async () => {
    const d = new Drawing("d", "D");
    d.add(makePolyline("bow", [v(0, 0), v(10, 10), v(10, 0), v(0, 10)], true, "0"));
    d.setSelection(["bow"]);
    await run(d, ["", ""], [], "cam.profilesvg");
    expect(dialogs).toBe(0);
    expect(written).toHaveLength(0);
  });

  it("⚠ a unitless drawing is written as millimeters — and SAYS so", async () => {
    useSettingsStore.setState((s) => ({ units: { ...s.units, baseUnit: "unitless" } }));
    savedAs = "/tmp/cut/plate.svg";
    const log = await run(plate(), ["", ""], [], "cam.profilesvg");
    expect(svgParts(written[0].text).root.width).toBe("100mm");
    expect(log).toContain(t("profileOut.echo.svgUnitAssumed"));
  });
});

describe("PROFILEOUT and PROFILESVG: S4 and S5, reported", () => {
  it("⚠⚠ a duplicate outline and a line drawn twice are cut once — EVERY removal echoed with its length and where", async () => {
    const d = new Drawing("d", "Dup");
    d.add(makePolyline("a", [v(0, 0), v(40, 0), v(40, 20), v(0, 20)], true, "0"));
    d.add(makePolyline("b", [v(0, 0), v(40, 0), v(40, 20), v(0, 20)], true, "0"));
    d.add(line("s1", 0, 30, 10, 30));
    d.add(line("s2", 5, 30, 15, 30));
    d.setSelection([...d.all()].map((e) => e.id));
    const log = await run(d, ["", ""]);
    expect(written).toHaveLength(1);
    expect(records(written[0].text, "LWPOLYLINE")).toBe(2);
    expect(log, log.join("\n")).toContain(t("profileOut.echo.mergeTolerance", { size: "0.000050" }));
    expect(log).toContain(t("profileOut.echo.mergedOutline", { length: "120.0000", at: "(0.0000, 0.0000)" }));
    expect(log).toContain(t("profileOut.echo.merged", { length: "5.0000", at: "(7.5000, 30.0000)" }));
  });

  it("⚠⚠ an ellipse becomes arcs, and the report gives the count and the tolerance", async () => {
    const d = new Drawing("d", "Oval");
    d.add(makePolyline("plate", [v(0, 0), v(100, 0), v(100, 60), v(0, 60)], true, "0"));
    d.add(makeEllipse("oval", { center: { x: 50, y: 30 }, major: { x: 20, y: 0 }, ratio: 0.5 }, "0"));
    d.setSelection([...d.all()].map((e) => e.id));
    savedAs = "/tmp/cut/oval.svg";
    const log = await run(d, ["", ""], [], "cam.profilesvg");
    const fitted = log.find((l) => l.startsWith("1 ellipse or spline was written as"));
    expect(fitted, log.join("\n")).toMatch(/as \d+ tangent arcs, within 0\.0012 of the drawn curve\.$/);
    const arcs = Number(/as (\d+) tangent/.exec(fitted!)![1]);
    // The file holds exactly those arcs, and no straight span on the oval.
    const oval = svgParts(written[0].text).ds.find((x) => !x.includes("L"))!;
    expect(oval.match(/A/g)).toHaveLength(arcs);
    expect(log.some((l) => l.includes("straight segments"))).toBe(false);
  });
});

describe("EXPORT's SVG laser row", () => {
  const ctxFor = (d: Drawing, echoes: string[]): CommandContext =>
    ({
      drawing: d,
      echo: (text: string) => echoes.push(text),
      refuse: (text: string) => echoes.push(text),
      getString: async () => {
        throw new Error("EXPORT must not ask at the command line");
      },
    }) as unknown as CommandContext;

  it("⚠⚠ the row writes the whole drawing's cut as SVG — 600mm × 400mm, the text left out", async () => {
    exportChoice = { path: "/tmp/cut/all.svg", row: t("fileDialog.format.camProfilesSvg") };
    const echoes: string[] = [];
    await exportCommand.run(ctxFor(sheet(), echoes));
    expect(written).toHaveLength(1);
    const { root, ds } = svgParts(written[0].text);
    expect([root.width, root.height]).toEqual(["600mm", "400mm"]);
    expect(ds).toHaveLength(4);
    expect(written[0].text).not.toContain("PLATE A");
    expect(echoes).toContain(t("profileOut.echo.leftOut.notLinework", { types: "text (1)" }));
  });

  it("⚠ `.svg` needs no row: All files with an .svg name is the laser SVG, the only SVG writer", async () => {
    exportChoice = { path: "/tmp/cut/all.svg", row: null };
    await exportCommand.run(ctxFor(sheet(), []));
    expect(written).toHaveLength(1);
    expect(written[0].text.startsWith("<?xml")).toBe(true);
  });
});

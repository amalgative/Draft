import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import type { CommandDef } from "./types";
import { mirrorCommand, rotateCommand } from "./modify/transformCommands";
import { alignCommand } from "./draw3d/alignCommands";
import { threeDRotateCommand } from "./draw3d/threeDRotateCommand";
import { rotate3dCommand } from "./draw3d/rotate3dCommand";
import { DEFAULT_APPEARANCE, makeLine, type Entity, type ViewportEntity } from "../engine/scene/entity";
import { makeViewportFields } from "../engine/scene/layout";
import { pt } from "../engine/geometry/vec";
import { rotatedAboutX, WORLD_UCS, type Ucs } from "../engine/scene/ucs";
import { t } from "../i18n/t";

/**
 * ⛔⛔ **No command turns a layout VIEWPORT off its sheet**
 * (fix/066-move-count-viewports; spec.md §9, §16.1).
 *
 * A viewport is a window on the flat sheet: its rectangle is in paper
 * coordinates, and the sheet has one plane. ROTATE3D refused a turn that would
 * put one on another plane (fix/066-rotate3d-2d) — but ROTATE and MIRROR about a
 * tilted UCS, ALIGN tipping a selection up, and 3DROTATE about the gizmo's X or
 * Y all wrote a `normal` onto it, which nothing on a sheet can draw or plot.
 *
 * Every one now refuses the WHOLE selection with the same sentence — a
 * selection half-turned is worse than one not turned — and a turn WITHIN the
 * sheet still moves a viewport as it always did.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Tilted 0.9 rad about X: the UCS's normal is not the sheet's. */
const TILTED: Ucs = rotatedAboutX(WORLD_UCS, 0.9);

type H = ReturnType<typeof harness>;
function harness(u: Ucs) {
  const drawing = new Drawing("d", "D");
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  const layout = drawing.addLayout("Sheet", { width: 420, height: 297 });
  expect(drawing.setActiveSpace(layout.id)).toBe(true);
  const vp = {
    id: drawing.nextId(),
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(100, 80), 120, 80),
  } as ViewportEntity;
  drawing.add(vp);
  const line = makeLine(drawing.nextId(), pt(1, 2), pt(7, -1), drawing.activeLayer);
  drawing.add(line);
  drawing.setUcs(u);
  return { drawing, session, echoes, vp, line };
}

async function drive(h: H, cmd: CommandDef, lines: readonly string[]) {
  const running = h.session.run(cmd);
  for (const l of lines) {
    await settle();
    h.session.submitText(l);
  }
  await settle();
  await settle();
  h.session.cancel();
  await settle();
  await running;
}

const sheet = (h: H): Entity[] => [...h.drawing.all()].map((e) => structuredClone(e));
const errors = (h: H) => h.echoes.filter((e) => e.kind === "error").map((e) => e.text);

/** Each command, answered so that it would turn the selection OFF the sheet. */
const OFF: { name: string; u: Ucs; cmd: CommandDef; lines: string[] }[] = [
  { name: "ROTATE about a tilted UCS", u: TILTED, cmd: rotateCommand, lines: ["0,0", "30"] },
  { name: "ROTATE ▸ Copy about a tilted UCS", u: TILTED, cmd: rotateCommand, lines: ["0,0", "Copy", "30"] },
  { name: "ROTATE ▸ Reference about a tilted UCS", u: TILTED, cmd: rotateCommand, lines: ["0,0", "Reference", "10,0", "40"] },
  { name: "MIRROR on a tilted UCS, erasing", u: TILTED, cmd: mirrorCommand, lines: ["0,0", "10,3", "Yes"] },
  { name: "MIRROR on a tilted UCS, keeping", u: TILTED, cmd: mirrorCommand, lines: ["0,0", "10,3", "No"] },
  // Three pairs: the origin stays, X stays, Y goes up — a quarter turn about X.
  { name: "ALIGN tipping the selection up", u: WORLD_UCS, cmd: alignCommand, lines: ["0,0,0", "0,0,0", "10,0,0", "10,0,0", "0,10,0", "0,0,10"] },
  { name: "3DROTATE about the gizmo's X", u: WORLD_UCS, cmd: threeDRotateCommand, lines: ["X", "30"] },
  { name: "ROTATE3D about X", u: WORLD_UCS, cmd: rotate3dCommand, lines: ["X", "0,0", "30"] },
];

describe("⛔⛔ a turn off the sheet is refused WHOLE, by every command that can make one", () => {
  for (const c of OFF) {
    it(c.name, async () => {
      const h = harness(c.u);
      h.drawing.setSelection([h.vp.id, h.line.id]);
      const before = sheet(h);
      await drive(h, c.cmd, c.lines);
      // Nothing moved and nothing was added — not the viewport, not the line
      // beside it, and no copy of either.
      expect(sheet(h)).toEqual(before);
      expect(errors(h)).toEqual([expect.stringMatching(/viewport/i)]);
      // And no report of a turn that did not happen.
      const reported = h.echoes.filter((e) => e.kind !== "error" && /^(Aligned|\d+ objects? turned|\d+ cop)/.test(e.text));
      expect(reported).toEqual([]);
    });
  }

  it("every one of them says the SAME sentence", async () => {
    const said: string[] = [];
    for (const c of OFF) {
      const h = harness(c.u);
      h.drawing.setSelection([h.vp.id, h.line.id]);
      await drive(h, c.cmd, c.lines);
      said.push(...errors(h));
    }
    // One refusal from EACH command — a command that refused nothing would
    // otherwise leave a set of one sentence looking like agreement.
    expect(said).toHaveLength(OFF.length);
    expect(new Set(said).size).toBe(1);
    expect(said[0]).toBe(t("viewport.refuse.offSheet"));
  });

  it("a selection WITHOUT a viewport is turned off the sheet as before", async () => {
    // The refusal is about viewports, not about paper space.
    const h = harness(TILTED);
    h.drawing.setSelection([h.line.id]);
    await drive(h, rotateCommand, ["0,0", "30"]);
    expect(errors(h)).toEqual([]);
    expect(h.drawing.get(h.line.id)!.normal).toBeDefined();
  });
});

describe("a turn WITHIN the sheet still moves a viewport", () => {
  const centre = (h: H) => (h.drawing.get(h.vp.id) as ViewportEntity).center;
  const near = (p: { x: number; y: number }, x: number, y: number) => {
    expect(p.x).toBeCloseTo(x, 9);
    expect(p.y).toBeCloseTo(y, 9);
  };

  it("ROTATE 90 about the World UCS", async () => {
    const h = harness(WORLD_UCS);
    h.drawing.setSelection([h.vp.id]);
    await drive(h, rotateCommand, ["0,0", "90"]);
    expect(errors(h)).toEqual([]);
    near(centre(h), -80, 100);
    expect(h.drawing.get(h.vp.id)!.normal).toBeUndefined();
  });

  it("MIRROR in a line on the World UCS, keeping", async () => {
    const h = harness(WORLD_UCS);
    h.drawing.setSelection([h.vp.id]);
    await drive(h, mirrorCommand, ["0,0", "0,10", "No"]);
    expect(errors(h)).toEqual([]);
    const vps = [...h.drawing.all()].filter((e): e is ViewportEntity => e.type === "viewport");
    expect(vps).toHaveLength(2);
    const copy = vps.find((v) => v.id !== h.vp.id)!;
    near(copy.center, -100, 80);
    expect(copy.normal).toBeUndefined();
  });

  it("ALIGN turning in the plan", async () => {
    const h = harness(WORLD_UCS);
    h.drawing.setSelection([h.vp.id]);
    await drive(h, alignCommand, ["0,0,0", "0,0,0", "10,0,0", "0,10,0", "", "No"]);
    expect(errors(h)).toEqual([]);
    near(centre(h), -80, 100);
    expect(h.drawing.get(h.vp.id)!.normal).toBeUndefined();
  });

  it("3DROTATE about the gizmo's Z", async () => {
    // With a line: a viewport has no extent of its own for the gizmo to sit at,
    // and 3DROTATE refuses a selection that has none.
    const h = harness(WORLD_UCS);
    h.drawing.setSelection([h.vp.id, h.line.id]);
    await drive(h, threeDRotateCommand, ["Z", "90"]);
    expect(errors(h)).toEqual([]);
    // About the line's centre, (4, 0.5): (100, 80) goes to (4 − 79.5, 0.5 + 96).
    near(centre(h), -75.5, 96.5);
    expect(h.drawing.get(h.vp.id)!.normal).toBeUndefined();
  });
});

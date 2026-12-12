import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { polylineCommand } from "../draw/polyline";
import { extrudeCommand } from "./extrudeCommand";
import { sweepCommand } from "./sweepCommand";
import { move3dCommand } from "./alignCommands";
import { threeDRotateCommand } from "./threeDRotateCommand";
import { rotate3dCommand } from "./rotate3dCommand";
import { gizmoAnchorOf } from "./subobjectEdit";
import { gizmoOperands } from "../operands";
import type { SolidEntity } from "../../engine/scene/entity";

/**
 * ⛔ **A transform counts what the drafter SELECTED, never the hidden sources
 * that travel with it** (fix/066-move-count-viewports; spec.md §16.11).
 *
 * ALIGN's `getOperands` hands back the selection AND every consumed source of
 * it — an EXTRUDEd solid's profile, a SWEEP's profile — because a solid moved
 * without them is rebuilt from where they still are on the next regenerate.
 * Those sources are hidden and unselectable, so a message that counts them
 * reports objects nobody can see: 3DMOVE said *"Moved 2 objects"* for one
 * solid, and 3DROTATE *"2 objects turned"*. ROTATE3D counted `selectable` ones,
 * which is the same mistake waiting for a source edit to be open — then the
 * profile IS selectable, and was counted though nobody picked it.
 *
 * The same expansion moved 3DROTATE's CENTRE: it took the gizmo's anchor from
 * the selection plus its hidden sources, where the pane's gizmo — which §16.13
 * says it is — takes it from the selection. A SWEEP's profile stays where it
 * was drawn, so the two centres were metres apart.
 *
 * And the pane's gizmo DRAG carried no sources at all: it read the selection
 * and nothing else, so dragging an EXTRUDEd solid left its profile behind.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

type H = ReturnType<typeof harness>;
function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  return { drawing, session, echoes };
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

const solidOf = (h: H): SolidEntity => {
  const s = [...h.drawing.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid");
  if (s.length !== 1) throw new Error(`expected one solid, found ${s.length}`);
  return s[0]!;
};

/** A chiral L extruded 5 — one solid, one hidden profile. */
async function extruded(h: H): Promise<{ solid: SolidEntity; profileId: string }> {
  await drive(h, polylineCommand, ["0,1", "12,1", "12,4", "4,4", "4,10", "0,10", "Close"]);
  const profileId = [...h.drawing.modelSpace().all()][0]!.id;
  h.drawing.setSelection([profileId]);
  await drive(h, extrudeCommand, ["5"]);
  const solid = solidOf(h);
  expect(h.drawing.get(profileId)?.consumedBy, "the profile is consumed").toBe(solid.id);
  h.echoes.length = 0;
  h.drawing.setSelection([solid.id]);
  return { solid, profileId };
}

/** The command's own report — the session also echoes its name, its prompts and the answers. */
const said = (h: H) =>
  h.echoes.filter((e) => e.kind !== "error" && /^(Moved |\d+ objects? turned)/.test(e.text)).map((e) => e.text);
const errors = (h: H) => h.echoes.filter((e) => e.kind === "error").map((e) => e.text);

describe("⛔ the echo counts the selection, not the hidden sources", () => {
  it("3DMOVE: one EXTRUDEd solid is 'Moved 1 object'", async () => {
    const h = harness();
    const { profileId } = await extruded(h);
    const profileBefore = h.drawing.get(profileId)!;
    await drive(h, move3dCommand, ["0,0,0", "3,0,2"]);
    expect(errors(h)).toEqual([]);
    expect(said(h)).toEqual([expect.stringMatching(/^Moved 1 object, up /)]);
    // The profile still travelled — the count is fixed, not the carrying.
    expect(h.drawing.get(profileId)).not.toEqual(profileBefore);
  });

  it("3DROTATE: one EXTRUDEd solid is '1 object turned'", async () => {
    const h = harness();
    const { profileId } = await extruded(h);
    const profileBefore = h.drawing.get(profileId)!;
    await drive(h, threeDRotateCommand, ["Z", "30"]);
    expect(errors(h)).toEqual([]);
    expect(said(h)).toEqual([expect.stringMatching(/^1 object turned about/)]);
    expect(h.drawing.get(profileId)).not.toEqual(profileBefore);
  });

  it("ROTATE3D with the solid's sources OPEN for editing: still '1 object turned'", async () => {
    // Open, the profile is selectable — so "selectable" cannot be how the echo
    // tells a picked object from one that came along.
    const h = harness();
    const { solid, profileId } = await extruded(h);
    expect(h.drawing.openSourceEdit(solid.id)).toEqual([profileId]);
    expect(h.drawing.selectable(h.drawing.get(profileId)!)).toBe(true);
    h.drawing.setSelection([solid.id]);
    await drive(h, rotate3dCommand, ["Z", "0,0", "30"]);
    expect(errors(h)).toEqual([]);
    expect(said(h)).toEqual([expect.stringMatching(/^1 object turned about/)]);
  });

  it("3DMOVE with two solids selected says 2 — the count is not pinned to one", async () => {
    const h = harness();
    const a = await extruded(h);
    await drive(h, polylineCommand, ["30,0", "34,0", "34,3", "30,3", "Close"]);
    const second = [...h.drawing.modelSpace().all()].find((e) => e.type === "polyline" && !e.consumedBy)!;
    h.drawing.setSelection([second.id]);
    await drive(h, extrudeCommand, ["2"]);
    const solids = [...h.drawing.modelSpace().all()].filter((e) => e.type === "solid");
    expect(solids.map((s) => s.id)).toContain(a.solid.id);
    h.echoes.length = 0;
    h.drawing.setSelection(solids.map((s) => s.id));
    await drive(h, move3dCommand, ["0,0,0", "3,0,0"]);
    expect(said(h)).toEqual(["Moved 2 objects."]);
  });
});

describe("⛔ 3DROTATE turns about the pane gizmo's centre, which a hidden source does not move", () => {
  it("a SWEEP whose profile was drawn far from its path", async () => {
    const h = harness();
    // The profile at x ≈ 0; the path from x = 60. The solid lies along the path,
    // the consumed profile stays where it was drawn.
    await drive(h, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"]);
    const profileId = [...h.drawing.modelSpace().all()][0]!.id;
    await drive(h, polylineCommand, ["60,0", "80,0", "90,12"]);
    h.drawing.setSelection([profileId]);
    await drive(h, sweepCommand, ["70,0"]);
    const solid = solidOf(h);
    expect(h.drawing.get(profileId)?.consumedBy).toBe(solid.id);

    // The centre the pane draws the handles at: the SELECTION's.
    const pane = gizmoAnchorOf(h.drawing, [solid], 0.1)!;
    h.echoes.length = 0;
    h.drawing.setSelection([solid.id]);
    await drive(h, threeDRotateCommand, ["Z", "90"]);
    expect(errors(h)).toEqual([]);

    // A quarter turn about world Z through the pane's centre takes the base
    // point (x, y) to (cx − (y − cy), cy + (x − cx)).
    const got = h.drawing.get(solid.id) as SolidEntity;
    const want = {
      x: pane.origin.x - (solid.at.y - pane.origin.y),
      y: pane.origin.y + (solid.at.x - pane.origin.x),
    };
    expect(Math.hypot(got.at.x - want.x, got.at.y - want.y), JSON.stringify({ got: got.at, want })).toBeLessThan(1e-9);
  });
});

describe("⛔ the pane's gizmo drag carries a solid's hidden sources", () => {
  it("the operands of a drag are the selection plus its consumed sources", async () => {
    const h = harness();
    const { solid, profileId } = await extruded(h);
    const ops = gizmoOperands(h.drawing);
    expect(ops.selected.map((e) => e.id)).toEqual([solid.id]);
    expect(ops.entities.map((e) => e.id).sort()).toEqual([solid.id, profileId].sort());
  });

  it("View3D's drag takes its originals from gizmoOperands, not from the bare selection", () => {
    // ⚠ A wiring check, because the pane cannot be driven here (WebGL). It reads
    // the source with comments stripped, so a comment naming the function does
    // not satisfy it.
    const raw = Object.values(
      import.meta.glob("../../ui/View3D.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>,
    );
    expect(raw).toHaveLength(1);
    const src = raw[0]!
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const drag = src.slice(src.indexOf("drag = {"), src.indexOf("host.setPointerCapture", src.indexOf("drag = {")));
    expect(drag).toMatch(/gizmoOperands\(drawing\)\.entities/);
    expect(drag).not.toMatch(/drawing\.selected\.has/);
  });
});

import { describe, expect, it } from "vitest";
import { CommandSession, measured } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { rectangleCommand } from "../draw/polyline";
import { lineCommand } from "../draw/line";
import { selectCommand } from "../modify/selectCommand";
import { extrudeCommand } from "./extrudeCommand";
import { boxCommand } from "./boxCommand";
import { cylinderCommand } from "./cylinderCommand";
import { revolveCommand } from "./revolveCommand";
import { pressPullCommand } from "./pressPullCommand";
import { unionCommand } from "./booleanCommands";
import { interfereCommand } from "./interfereCommand";
import { worldPathsOf } from "../../engine/render3d/wireframe";
import type { Entity, SolidEntity } from "../../engine/scene/entity";
import type { CommandDef } from "../types";

/**
 * §16's HEIGHTS, picked on screen and previewed live — owner, 2026-09-28: a
 * click on something on screen should set the height, with a visual preview
 * adjusting the height in real time, and the other 3D commands should do the
 * same — and EXTRUDE's noun-verb (§4.1).
 *
 * ⚠ The property that matters most is that request's live preview, made
 * checkable: the committed solid is the LAST PREVIEW. Both come through one
 * function (`measured`) and one builder per command, and these tests compare the
 * two through the accessor the 3D pane draws with, so a copy that drifted would
 * be caught as geometry rather than as a number.
 */

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function drive(session: CommandSession, def: CommandDef, lines: string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  return running;
}

const solids = (d: Drawing): SolidEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid");

/** A 100 × 50 rectangle at the origin — base centre (50, 25). */
async function rectangle(session: CommandSession) {
  await drive(session, rectangleCommand, ["0,0", "100,50"]);
}

/** Select everything through SELECT, the way a drafter builds a noun (§3.6). */
async function selectAll(session: CommandSession) {
  await drive(session, selectCommand, ["all", ""]);
}

const paths = (e: Entity) => worldPathsOf(e, 0.01);

describe("measured — the one rule a height prompt answers a pick by", () => {
  const req = { prompt: "", basePoint: { x: 0, y: 0 }, height: { baseZ: 10 } };

  it("a pick that STATES a Z is that height above the base, signed", () => {
    expect(measured(req, { point: { x: 3, y: 4 }, z: 25 })).toBe(15);
    expect(measured(req, { point: { x: 3, y: 4 }, z: 4 })).toBe(-6);
  });

  it("a pick that states none — every plan pick — is the plan distance", () => {
    expect(measured(req, { point: { x: 3, y: 4 } })).toBe(5);
  });

  it("an ordinary distance prompt ignores a stated Z, as it always did", () => {
    const plain = { prompt: "", basePoint: { x: 0, y: 0 } };
    expect(measured(plain, { point: { x: 3, y: 4 }, z: 99 })).toBe(5);
  });
});

describe("EXTRUDE — noun-verb, the pick, the live preview", () => {
  it("a PRESELECTED profile skips the pick and asks for the height at once (§4.1)", async () => {
    const { session, drawing } = harness();
    await rectangle(session);
    await selectAll(session);
    const running = session.run(extrudeCommand);
    await settle();
    expect(session.pendingKind).toBe("distance");
    expect(session.pendingHeight).toEqual({ base: { x: 50, y: 25 }, baseZ: 0 });
    session.submitText("12");
    await running;
    expect(solids(drawing).map((s) => s.primitive)).toMatchObject([{ kind: "extrusion", height: 12 }]);
  });

  it("an INELIGIBLE item in the preselection is refused with a reason, not dropped", async () => {
    const { session, echoes } = harness();
    await rectangle(session);
    await drive(session, lineCommand, ["0,70", "90,70", ""]);
    await selectAll(session);
    const running = session.run(extrudeCommand);
    await settle();
    expect(echoes.some((e) => /Skipped 1 object: open/.test(e))).toBe(true);
    // ...and the eligible one still goes straight to its height.
    expect(session.pendingKind).toBe("distance");
    session.cancel();
    await running;
  });

  it("the 3D pane's pick states a Z, and the commit IS the last preview", async () => {
    const { session, drawing } = harness();
    await rectangle(session);
    await selectAll(session);
    const running = session.run(extrudeCommand);
    await settle();

    // Two cursor positions: the preview FOLLOWS, which is the "real time" half.
    session.pointerMove3d({ point: { x: 50, y: 25 }, z: 5 });
    const first = session.ghost.bodyEntities.map(paths);
    session.pointerMove3d({ point: { x: 50, y: 25 }, z: 17.25 });
    const [preview] = session.ghost.bodyEntities;
    expect(preview).toBeDefined();
    expect(paths(preview)).not.toEqual(first[0]);

    session.pointerPick3d({ point: { x: 50, y: 25 }, z: 17.25 }, null);
    await running;
    const [made] = solids(drawing);
    expect(made.primitive).toMatchObject({ kind: "extrusion", height: 17.25 });
    // Geometry, not a number: the edges the pane draws for the committed solid
    // are the edges it drew for the preview.
    expect(paths(made)).toEqual(paths(preview));
    // And the preview is gone with the prompt.
    expect(session.ghost.isEmpty).toBe(true);
  });

  it("a PLAN pick has no Z, so it is a distance from the base — and still the last preview", async () => {
    const { session, drawing } = harness();
    await rectangle(session);
    await selectAll(session);
    const running = session.run(extrudeCommand);
    await settle();
    session.pointerMove({ x: 50, y: 45 });
    const [preview] = session.ghost.bodyEntities;
    session.pointerPick({ x: 50, y: 45 }, null);
    await running;
    const [made] = solids(drawing);
    expect(made.primitive).toMatchObject({ height: 20 });
    expect(paths(made)).toEqual(paths(preview));
  });

  it("a typed number still answers first", async () => {
    const { session, drawing } = harness();
    await rectangle(session);
    await selectAll(session);
    const running = session.run(extrudeCommand);
    await settle();
    session.pointerMove3d({ point: { x: 50, y: 25 }, z: 40 });
    session.submitText("3");
    await running;
    expect(solids(drawing)[0].primitive).toMatchObject({ height: 3 });
  });

  it("Esc leaves no trace — no solid, no ghost, the profile untouched", async () => {
    const { session, drawing } = harness();
    await rectangle(session);
    const before = JSON.stringify([...drawing.modelSpace().all()]);
    await selectAll(session);
    const running = session.run(extrudeCommand);
    await settle();
    session.pointerMove3d({ point: { x: 50, y: 25 }, z: 9 });
    expect(session.ghost.isEmpty).toBe(false);
    session.cancel();
    await running;
    expect(session.ghost.isEmpty).toBe(true);
    expect(solids(drawing)).toEqual([]);
    expect(JSON.stringify([...drawing.modelSpace().all()])).toBe(before);
  });

  it("the verb-noun flow still picks first when nothing is selected", async () => {
    const { session } = harness();
    await rectangle(session);
    const running = session.run(extrudeCommand);
    await settle();
    expect(session.pendingKind).toBe("selection");
    session.cancel();
    await running;
  });
});

describe("the same shared prompt on the other §16 commands", () => {
  it("BOX previews at the current ELEVATION it will be committed at", async () => {
    const { session, drawing } = harness();
    drawing.currentElevation = 7;
    const running = session.run(boxCommand);
    for (const l of ["0,0", "10,20"]) {
      await settle();
      session.submitText(l);
    }
    await settle();
    expect(session.pendingHeight).toEqual({ base: { x: 5, y: 10 }, baseZ: 7 });
    session.pointerMove3d({ point: { x: 5, y: 10 }, z: 19 });
    const [preview] = session.ghost.bodyEntities;
    session.pointerPick3d({ point: { x: 5, y: 10 }, z: 19 }, null);
    await running;
    const [made] = solids(drawing);
    expect(made.primitive).toMatchObject({ kind: "box", height: 12 });
    expect(made.elevation).toBe(7);
    // Stamped exactly as the commit stamps: an unstamped preview would sit at 0.
    expect(paths(made)).toEqual(paths(preview));
  });

  it("CYLINDER's height is pickable and previewed", async () => {
    const { session, drawing } = harness();
    const running = session.run(cylinderCommand);
    for (const l of ["0,0", "5"]) {
      await settle();
      session.submitText(l);
    }
    await settle();
    session.pointerMove3d({ point: { x: 0, y: 0 }, z: 8 });
    const [preview] = session.ghost.bodyEntities;
    session.pointerPick3d({ point: { x: 0, y: 0 }, z: 8 }, null);
    await running;
    expect(paths(solids(drawing)[0])).toEqual(paths(preview));
  });

  it("PRESSPULL on an outline previews EXTRUDE's solid and commits it", async () => {
    const { session, drawing } = harness();
    await rectangle(session);
    const running = session.run(pressPullCommand);
    await settle();
    session.submitText("0,0"); // on the outline: the corner
    await settle();
    expect(session.pendingHeight).not.toBeNull();
    session.pointerMove3d({ point: { x: 50, y: 25 }, z: 6 });
    const [preview] = session.ghost.bodyEntities;
    session.pointerPick3d({ point: { x: 50, y: 25 }, z: 6 }, null);
    await settle();
    session.cancel();
    await running;
    const [made] = solids(drawing);
    expect(made.primitive).toMatchObject({ kind: "extrusion", height: 6 });
    expect(paths(made)).toEqual(paths(preview));
  });

  it("REVOLVE previews the body while its axis is being placed", async () => {
    const { session, drawing } = harness();
    await rectangle(session);
    await selectAll(session);
    const running = session.run(revolveCommand);
    await settle();
    session.submitText("0,-10");
    await settle();
    session.pointerMove({ x: 80, y: -10 });
    const [preview] = session.ghost.bodyEntities;
    expect(preview?.type).toBe("solid");
    session.pointerPick({ x: 80, y: -10 }, null);
    await running;
    const [made] = solids(drawing);
    expect(paths(made)).toEqual(paths(preview));
  });
});

describe("§4.1's noun-verb on the other commands that now honour it", () => {
  it("UNION takes the preselection instead of asking", async () => {
    const { session, echoes } = harness();
    await drive(session, boxCommand, ["0,0", "10,10", "5"]);
    await selectAll(session);
    const running = session.run(unionCommand);
    await settle();
    // One solid: the refusal arrives at once, with no selection prompt first.
    expect(session.pendingKind).toBeNull();
    await running;
    expect(echoes.some((e) => /two/i.test(e))).toBe(true);
  });

  it("INTERFERE takes the preselection as its FIRST set and still asks for the second", async () => {
    const { session } = harness();
    await drive(session, boxCommand, ["0,0", "10,10", "5"]);
    await selectAll(session);
    const running = session.run(interfereCommand);
    await settle();
    expect(session.pendingKind).toBe("selection");
    expect(session.pendingPrompt?.prompt ?? "").toMatch(/second/i);
    session.cancel();
    await running;
  });
});

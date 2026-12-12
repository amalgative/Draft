import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import type { CommandDef } from "./types";
import { rotateCommand } from "./modify/transformCommands";
import { arrayCommand } from "./modify/arrayCommand";
import { arrayEditCommand } from "./modify/arrayEditCommand";
import { extrudeCommand } from "./draw3d/extrudeCommand";
import { sweepCommand } from "./draw3d/sweepCommand";
import { ucsCommand } from "./view/ucsCommand";
import { ellipseCommand } from "./draw/ellipse";
import { textCommand } from "./draw/textCommands";
import { insertCommand } from "./block/blockCommands";
import { xlineCommand } from "./draw/xlineCommands";
import { splineCommand } from "./draw/spline";
import { hatchEditCommand } from "./annotate/hatchEditCommand";
import { makeHatchFields } from "../engine/scene/hatch";
import { setUnderlaySheetReader, underlayAttachCommand } from "./xref/underlayCommands";
import type { PdfSheet } from "../io/pdfImport";
import {
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  type HatchEntity,
  type SplineEntity,
  type ArrayEntity,
  type BlockRefEntity,
  type EllipseEntity,
  type Entity,
  type LineEntity,
  type SolidEntity,
  type TextEntity,
  type UnderlayEntity,
  type XLineEntity,
} from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { rotatedAboutX, rotatedAboutZ, WORLD_UCS, type Ucs } from "../engine/scene/ucs";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";

/**
 * Every command that reads an ANGLE, on a UCS turned 30° (fix/066-ucs-commands).
 *
 * ⚠⚠ The ruling (2026-10-06): **a typed rotation AMOUNT turns exactly what is
 * typed**, as it does in other CAD programs. Until this branch the session added the UCS's
 * angle to every typed angle, so each of the turns below came out 30° too far —
 * ROTATE 90 turned 120°. A DIRECTION — TEXT's and INSERT's rotation, XLINE's
 * angle — is still a bearing in the UCS (§16.3), and so is the `<0>` it offers.
 *
 * The UCS is a plan one turned 30° about Z with its origin at the world's, so a
 * frame-free answer and a frame-read one differ by exactly 30° and nothing else.
 */

const deg = (d: number) => (d * Math.PI) / 180;
const U30: Ucs = rotatedAboutZ(WORLD_UCS, deg(30));
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(ucs: Ucs = U30) {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  drawing.setUcs(ucs);
  return { drawing, session, echoes };
}

type Step = string | { pick: { x: number; y: number } } | { textEdit: string };

async function drive(session: CommandSession, cmd: CommandDef, steps: readonly Step[]) {
  const running = session.run(cmd);
  for (const s of steps) {
    await settle();
    if (typeof s === "string") session.submitText(s);
    else if ("pick" in s) session.pointerPick(s.pick, null);
    else session.submitTextEdit(s.textEdit);
  }
  await settle();
  await settle();
  session.cancel();
  await settle();
  await running;
}

/** Two angles as directions: equal modulo a full turn. */
const sameAngle = (got: number, want: number) =>
  expect(Math.abs(Math.atan2(Math.sin(got - want), Math.cos(got - want)))).toBeLessThan(1e-9);

const bearingOf = (p: { x: number; y: number }) => Math.atan2(p.y, p.x);

/** A plan line from (10, 0) to (20, 0), the operand every ROTATE case turns about the origin. */
function lineOnX(d: Drawing): LineEntity {
  const l = makeLine(d.nextId(), pt(10, 0), pt(20, 0), d.activeLayer);
  d.add(l);
  return l;
}

const kinds = <T extends Entity>(d: Drawing, type: T["type"]): T[] => [...d.all()].filter((e): e is T => e.type === type);

describe("⛔⛔ a typed TURN is exactly what was typed, on a UCS turned 30°", () => {
  it("ROTATE 90 turns 90, not 120", async () => {
    const { drawing, session } = harness();
    const l = lineOnX(drawing);
    drawing.setSelection([l.id]);
    await drive(session, rotateCommand, ["0,0", "90"]);
    const got = drawing.get(l.id) as LineEntity;
    sameAngle(bearingOf(got.a), deg(90));
    expect(Math.hypot(got.b.x, got.b.y)).toBeCloseTo(20, 9);
  });

  it("ROTATE Copy 90 turns the copy 90", async () => {
    const { drawing, session } = harness();
    const l = lineOnX(drawing);
    drawing.setSelection([l.id]);
    await drive(session, rotateCommand, ["0,0", "C", "90"]);
    const copy = kinds<LineEntity>(drawing, "line").find((e) => e.id !== l.id)!;
    sameAngle(bearingOf(copy.a), deg(90));
  });

  it("a PICKED ROTATE angle is measured from the UCS X axis, as other CAD programs read it", async () => {
    // A pick at world bearing 75° is 45° off the UCS X axis (which lies at 30°).
    const { drawing, session } = harness();
    const l = lineOnX(drawing);
    drawing.setSelection([l.id]);
    await drive(session, rotateCommand, ["0,0", { pick: pt(10 * Math.cos(deg(75)), 10 * Math.sin(deg(75))) }]);
    sameAngle(bearingOf((drawing.get(l.id) as LineEntity).a), deg(45));
  });

  it("ARRAY's polar fill angle of 180 fills 180", async () => {
    const { drawing, session } = harness();
    const l = lineOnX(drawing);
    drawing.setSelection([l.id]);
    await drive(session, arrayCommand, ["Polar", "0,0", "4", "180", "Yes"]);
    const [a] = kinds<ArrayEntity>(drawing, "array");
    expect(a.params.kind).toBe("polar");
    if (a.params.kind === "polar") expect(a.params.fill).toBeCloseTo(Math.PI, 12);
  });

  it("ARRAYEDIT's Fill of 90 fills 90", async () => {
    const { drawing, session } = harness();
    const l = lineOnX(drawing);
    drawing.setSelection([l.id]);
    await drive(session, arrayCommand, ["Polar", "0,0", "4", "180", "Yes"]);
    await drive(session, arrayEditCommand, [{ pick: pt(15, 0) }, "Fill", "90"]);
    const [a] = kinds<ArrayEntity>(drawing, "array");
    if (a.params.kind !== "polar") throw new Error("not polar");
    expect(a.params.fill).toBeCloseTo(Math.PI / 2, 12);
  });

  it("EXTRUDE's Taper of 5 tapers 5°", async () => {
    const { drawing, session } = harness();
    const c = makeCircle(drawing.nextId(), pt(0, 0), 5, drawing.activeLayer);
    drawing.add(c);
    drawing.setSelection([c.id]);
    await drive(session, extrudeCommand, ["Taper", "5", "10"]);
    const [s] = kinds<SolidEntity>(drawing, "solid");
    expect(s.primitive.kind).toBe("extrusion");
    if (s.primitive.kind === "extrusion") expect(s.primitive.taper).toBeCloseTo(deg(5), 12);
  });

  it("SWEEP's Twist of 45 twists 45°", async () => {
    const { drawing, session, echoes } = harness();
    const c = makeCircle(drawing.nextId(), pt(0, 0), 5, drawing.activeLayer);
    drawing.add(c);
    drawing.setSelection([c.id]);
    await drive(session, sweepCommand, ["Twist", "45"]);
    expect(echoes).toContain(t("sweep.echo.twistSet", { degrees: 45 }));
  });

  it("UCS X 90 tilts the frame 90 about its own X", async () => {
    const { drawing, session } = harness();
    await drive(session, ucsCommand, ["X", "90"]);
    const want = rotatedAboutX(U30, Math.PI / 2);
    const got = drawing.ucs.current;
    for (const k of ["x", "y", "z"] as const) expect(got.normal[k]).toBeCloseTo(want.normal[k], 12);
    expect(got.angle).toBeCloseTo(want.angle, 12);
  });

  it("UCS Z 45 turns the frame 45 more, and Enter at its <0> leaves it where it is", async () => {
    const a = harness();
    await drive(a.session, ucsCommand, ["Z", "45"]);
    sameAngle(a.drawing.ucs.current.angle, deg(75));
    const b = harness();
    await drive(b.session, ucsCommand, ["Z", ""]);
    sameAngle(b.drawing.ucs.current.angle, deg(30));
  });
});

describe("⛔ a turn off a stated reference reads a typed number as typed", () => {
  it("ELLIPSE's arc angles are off the MAJOR AXIS, typed or picked alike", async () => {
    // Major axis from (0,0) to (10,10): at 45°. A typed start of 0 is the end of
    // that axis — parameter 0 — and an end of 90 a quarter round it. The
    // session ADDED the reference to a typed angle (and subtracted it from a
    // pick), so the arc started at the parameter of 45° instead.
    const { drawing, session } = harness(WORLD_UCS);
    await drive(session, ellipseCommand, ["Arc", "0,0", "10,10", "3", "0", "90"]);
    const [e] = kinds<EllipseEntity>(drawing, "ellipse");
    sameAngle(e.startParam!, 0);
    sameAngle(e.endParam!, Math.PI / 2);
  });

  it("…on a turned UCS too, and a PICK along the major axis is the same 0", async () => {
    // Typed on the turned UCS: still off the axis, in no frame. Picked: the
    // direction of the pick, off the axis.
    const typed = harness();
    await drive(typed.session, ellipseCommand, ["Arc", "0,0", "10,10", "3", "0", "90"]);
    const [a] = kinds<EllipseEntity>(typed.drawing, "ellipse");
    sameAngle(a.startParam!, 0);
    sameAngle(a.endParam!, Math.PI / 2);
    const picked = harness(WORLD_UCS);
    await drive(picked.session, ellipseCommand, ["Arc", "0,0", "10,10", "3", { pick: pt(9, 9) }, "90"]);
    const [b] = kinds<EllipseEntity>(picked.drawing, "ellipse");
    sameAngle(b.startParam!, 0);
  });

  it("ROTATE Reference applies the DIFFERENCE between the new angle and the reference", async () => {
    // §6.3: "the difference is applied". A reference at 45° and a new angle of
    // 90 is a turn of 45. The typed new angle had the reference ADDED: 135.
    const { drawing, session } = harness(WORLD_UCS);
    const l = lineOnX(drawing);
    drawing.setSelection([l.id]);
    await drive(session, rotateCommand, ["0,0", "R", "10,10", "90"]);
    sameAngle(bearingOf((drawing.get(l.id) as LineEntity).a), deg(45));
  });

  it("…and on the turned UCS, both the reference and the new angle are read in it", async () => {
    // The reference `10,0` lies along the UCS X; a new angle of 90 is the UCS's
    // +Y. So the turn is 90, and the line ends at world bearing 90.
    const { drawing, session } = harness();
    const l = lineOnX(drawing);
    drawing.setSelection([l.id]);
    await drive(session, rotateCommand, ["0,0", "R", "10,0", "90"]);
    sameAngle(bearingOf((drawing.get(l.id) as LineEntity).a), deg(90));
  });
});

describe("a DIRECTION is a bearing in the UCS, and so is the <0> it offers", () => {
  beforeEach(() => useSettingsStore.getState().setDrafting({ textSingleLine: true }));

  async function textWith(rotation: string): Promise<TextEntity> {
    const { drawing, session } = harness();
    await drive(session, textCommand, ["5,5", "2.5", rotation, { textEdit: "A" }]);
    const [e] = kinds<TextEntity>(drawing, "text");
    return e;
  }

  it("TEXT typed 90 reads along the UCS's +Y", async () => {
    sameAngle((await textWith("90")).rotation, deg(120));
  });

  it("⛔ TEXT's <0> is the UCS's X, the same as a typed 0", async () => {
    sameAngle((await textWith("0")).rotation, deg(30));
    // Enter took the default, which was an in-plane 0: world East.
    sameAngle((await textWith("")).rotation, deg(30));
  });

  it("⛔ INSERT places an unturned block along the UCS's X, the same as Rotate 0", async () => {
    for (const steps of [["DOOR", "20,20"], ["DOOR", "Rotate", "0", "20,20"]]) {
      const { drawing, session } = harness();
      drawing.setBlock({
        id: "DOOR",
        name: "DOOR",
        basePoint: pt(0, 0),
        entities: [makeLine("door-leaf", pt(0, 0), pt(10, 0), drawing.activeLayer)],
      });
      await drive(session, insertCommand, steps);
      const [r] = kinds<BlockRefEntity>(drawing, "blockref");
      expect(r, steps.join(" ")).toBeDefined();
      sameAngle(r.rotation, deg(30));
    }
  });

  it("⛔ UNDERLAY's <0> is the UCS's X, the same as a typed 0", async () => {
    setUnderlaySheetReader(async () => ({ ok: true, sheet: { page: 1, width: 100, height: 50 } as PdfSheet }));
    try {
      for (const rotation of ["", "0"]) {
        const { drawing, session } = harness();
        await drive(session, underlayAttachCommand, ["plan.pdf", "1", "0,0", "1", rotation]);
        const [u] = kinds<UnderlayEntity>(drawing, "underlay");
        expect(u, `rotation "${rotation}"`).toBeDefined();
        sameAngle(u.rotation, deg(30));
      }
    } finally {
      setUnderlaySheetReader(null);
    }
  });

  it("⛔ a rectangular ARRAY runs along the UCS's X, and ARRAYEDIT's Angle 0 is that X", async () => {
    // An angle of 0 laid the grid along world East on a turned UCS.
    const { drawing, session } = harness();
    const l = lineOnX(drawing);
    drawing.setSelection([l.id]);
    await drive(session, arrayCommand, ["Rectangular", "2", "2", "1", "15", "15"]);
    const params = () => {
      const [a] = kinds<ArrayEntity>(drawing, "array");
      if (a.params.kind !== "rectangular") throw new Error("not rectangular");
      return a.params;
    };
    sameAngle(params().angle, deg(30));
    await drive(session, arrayEditCommand, [{ pick: pt(15, 0) }, "Angle", "90"]);
    sameAngle(params().angle, deg(120));
  });

  it("HATCHEDIT's Angle 0 is the UCS's X", async () => {
    const { drawing, session } = harness();
    drawing.add({
      id: drawing.nextId(),
      layerId: drawing.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeHatchFields([], [[pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)]], { patternName: "ANSI31" }),
    } as HatchEntity);
    await drive(session, hatchEditCommand, [{ pick: pt(5, 5) }, "Angle", "0", ""]);
    sameAngle(kinds<HatchEntity>(drawing, "hatch")[0].patternAngle, deg(30));
  });

  it("SPLINE's tangent directions are bearings in the UCS", async () => {
    const { drawing, session } = harness();
    await drive(session, splineCommand, ["0,0", "10,0", "20,5", "Tangents", "0", "90"]);
    const [s] = kinds<SplineEntity>(drawing, "spline");
    sameAngle(s.startTangent!, deg(30));
    sameAngle(s.endTangent!, deg(120));
  });

  it("XLINE Ang 0 runs along the UCS's X", async () => {
    const { drawing, session } = harness();
    await drive(session, xlineCommand, ["Ang", "0", "0,0"]);
    const [x] = kinds<XLineEntity>(drawing, "xline");
    sameAngle(bearingOf(x.dir), deg(30));
  });
});

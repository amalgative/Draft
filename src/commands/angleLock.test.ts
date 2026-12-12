import { describe, expect, it } from "vitest";
import { parseInput, resolvePoint } from "./coords";
import { constrain } from "../engine/snap/constrain";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_SNAPS } from "../engine/snap/snap";

/**
 * §1.1's ANGLE OVERRIDE — a bare `<45`.
 *
 * ⚠⚠ **`coords.ts` carried the comment "Bare `<45` is an angle lock, not a
 * coordinate — not handled here" and NOTHING handled it anywhere.** "Not handled
 * here" reads as *handled somewhere else*; grepping the whole of `src/` for a
 * leading `<` found only that line, so typing `<45` at a point prompt fell
 * through to being treated as a command name. The sentence was the entire
 * feature. Built 2026-08-19.
 *
 * The distinction it turns on: `@10<45` ANSWERS a prompt, `<45` changes what the
 * next answer means.
 */

const deg = (d: number) => (d * Math.PI) / 180;
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 9);

describe("parsing the override", () => {
  it("reads a bare angle as a lock rather than as nothing", () => {
    const p = parseInput("<45");
    expect(p.kind).toBe("anglelock");
    if (p.kind === "anglelock") near(p.angleRad, deg(45));
  });

  it("takes the full §8.1 angle syntax, like the polar form's angle side", () => {
    for (const [text, rad] of [
      ["<90", deg(90)],
      ["<-30", deg(-30)],
      ["<45d30'", deg(45.5)],
    ] as const) {
      const p = parseInput(text);
      expect(p.kind, text).toBe("anglelock");
      if (p.kind === "anglelock") near(p.angleRad, rad);
    }
  });

  it("is not a point, so resolvePoint refuses it", () => {
    // The session holds it instead. A resolvePoint that answered would put a
    // point somewhere the drafter never named.
    expect(resolvePoint(parseInput("<45"), { x: 0, y: 0 }, { x: 1, y: 1 })).toBeNull();
  });

  it("⚠ still refuses a malformed one rather than guessing", () => {
    expect(parseInput("<").kind).toBe("none");
    expect(parseInput("<abc").kind).toBe("none");
  });

  it("does not disturb the polar form it sits beside", () => {
    const p = parseInput("@10<45");
    expect(p.kind).toBe("polar");
  });
});

describe("a typed distance runs along the lock", () => {
  it("resolves `10` at 45° from the base", () => {
    // This is what the session does with a lock armed: it hands resolvePoint a
    // direction one unit along the bearing instead of the cursor.
    const base = { x: 0, y: 0 };
    const dir = { x: Math.cos(deg(45)), y: Math.sin(deg(45)) };
    const r = resolvePoint(parseInput("10"), base, dir);
    expect(r).not.toBeNull();
    near(r!.point.x, 10 * Math.cos(deg(45)));
    near(r!.point.y, 10 * Math.sin(deg(45)));
  });

  it("⚠ a NEGATIVE distance goes back down the same line, not nowhere", () => {
    const base = { x: 0, y: 0 };
    const dir = { x: 1, y: 0 };
    const r = resolvePoint(parseInput("-4"), base, dir);
    near(r!.point.x, -4);
    near(r!.point.y, 0);
  });
});

describe("the crosshair is locked too, not just typed input", () => {
  const settings = {
    gridSnap: false,
    snapSpacing: 0,
    ortho: false,
    polar: false,
    polarIncrement: 15,
    polarThreshold: 3,
    osnap: false,
    snaps: DEFAULT_SNAPS,
  };

  it("projects the cursor onto the locked ray", () => {
    const d = new Drawing("d", "d");
    const r = constrain(d, { x: 10, y: 0 }, 0, { ...settings, angleLock: deg(45) }, { x: 0, y: 0 });
    // (10,0) projected onto the 45° ray through the origin is (5,5).
    near(r.point.x, 5);
    near(r.point.y, 5);
    near(r.trackingAngle!, deg(45));
  });

  /**
   * ⚠⚠ **THE REASON THE OVERRIDE SITS ABOVE THE STANDING MODES.** A drafter
   * types `<45` precisely when the polar increment they have set does NOT
   * include 45 — an override that lost to POLAR would do nothing in exactly the
   * case it exists for.
   */
  it("outranks POLAR, whose increment would otherwise snap it elsewhere", () => {
    const d = new Drawing("d", "d");
    const withPolar = { ...settings, polar: true, polarIncrement: 90 };
    // ⚠ The cursor must be INSIDE `polarThreshold` (3°) for polar to engage at
    // all — the first version of this control used a 5.7° cursor, polar did
    // nothing, and the test then proved only that the lock beats an inactive
    // mode. (10, 0.2) is 1.1° off the axis.
    const free = constrain(d, { x: 10, y: 0.2 }, 0, withPolar, { x: 0, y: 0 });
    near(free.point.y, 0);
    const locked = constrain(d, { x: 10, y: 0.2 }, 0, { ...withPolar, angleLock: deg(45) }, { x: 0, y: 0 });
    near(locked.point.x, locked.point.y);
    near(locked.trackingAngle!, deg(45));
  });

  it("outranks ORTHO for the same reason", () => {
    const d = new Drawing("d", "d");
    const withOrtho = { ...settings, ortho: true };
    const locked = constrain(d, { x: 10, y: 1 }, 0, { ...withOrtho, angleLock: deg(45) }, { x: 0, y: 0 });
    near(locked.point.x, locked.point.y);
  });

  it("⚠ a cursor BEHIND the base gives a point on the far side, not a clamp", () => {
    const d = new Drawing("d", "d");
    const r = constrain(d, { x: -10, y: -10 }, 0, { ...settings, angleLock: deg(45) }, { x: 0, y: 0 });
    near(r.point.x, -10);
    near(r.point.y, -10);
  });

  it("changes nothing when no override is armed", () => {
    const d = new Drawing("d", "d");
    const a = constrain(d, { x: 10, y: 1 }, 0, settings, { x: 0, y: 0 });
    const b = constrain(d, { x: 10, y: 1 }, 0, { ...settings, angleLock: null }, { x: 0, y: 0 });
    expect(a.point).toEqual(b.point);
    near(a.point.x, 10);
    near(a.point.y, 1);
  });
});

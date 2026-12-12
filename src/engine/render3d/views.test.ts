import { describe, expect, it } from "vitest";
import {
  DEFAULT_VIEW,
  ISO_ELEVATION,
  PRESET_LABELS,
  PRESET_VIEWS,
  parsePresetView,
  viewDirection,
  type PresetView,
} from "./views";

/**
 * Preset views (spec.md §16.4).
 *
 * Asserted on the DIRECTION the camera sits in, not on the azimuth in radians:
 * "the front view looks from the south" is a claim about the world, whereas an
 * angle is a claim about an encoding. A sign error in azimuth mirrors every
 * view, and against a symmetric model it is invisible.
 */
const dirOf = (v: PresetView) => viewDirection(PRESET_VIEWS[v]);
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe("orthographic presets look from the right side of the model", () => {
  it("TOP looks down from above", () => {
    // Not exactly 1: TOP sits a deliberate 0.1° off the pole so up-on-screen
    // stays defined (see the pole tests below). Asserting equality here would
    // be asserting that the clamp is absent.
    const d = dirOf("top");
    expect(d.z).toBeGreaterThan(0.999);
    expect(Math.hypot(d.x, d.y)).toBeLessThan(0.01);
  });

  it("BOTTOM looks up from below", () => {
    const d = dirOf("bottom");
    expect(d.z).toBeLessThan(-0.999);
    expect(Math.hypot(d.x, d.y)).toBeLessThan(0.01);
  });

  it("FRONT puts the camera SOUTH, looking north", () => {
    // A front elevation shows the south face. Camera at −Y.
    const d = dirOf("front");
    near(d.y, -1);
    near(d.x, 0);
    near(d.z, 0);
  });

  it("BACK puts the camera north", () => {
    near(dirOf("back").y, 1);
  });

  it("LEFT puts the camera west", () => {
    near(dirOf("left").x, -1);
  });

  it("RIGHT puts the camera east", () => {
    near(dirOf("right").x, 1);
  });

  it("FRONT and BACK are opposite, as are LEFT and RIGHT", () => {
    near(dirOf("front").y, -dirOf("back").y);
    near(dirOf("left").x, -dirOf("right").x);
  });
});

describe("the four isometrics sit in their named quadrants", () => {
  const quadrants: [PresetView, number, number][] = [
    ["sw", -1, -1],
    ["se", +1, -1],
    ["ne", +1, +1],
    ["nw", -1, +1],
  ];

  it.each(quadrants)("%s has the camera at the named corner", (v, sx, sy) => {
    const d = dirOf(v);
    expect(Math.sign(Math.round(d.x * 1e6))).toBe(sx);
    expect(Math.sign(Math.round(d.y * 1e6))).toBe(sy);
    expect(d.z).toBeGreaterThan(0); // always from above
  });

  it("uses TRUE isometric elevation, not 30 degrees", () => {
    // atan(1/√2) ≈ 35.264° is what makes the three axes project 120° apart at
    // equal lengths — the property the projection exists for.
    expect((ISO_ELEVATION * 180) / Math.PI).toBeCloseTo(35.264, 3);
    for (const [v] of quadrants) near(PRESET_VIEWS[v].elevation, ISO_ELEVATION);
  });

  it("projects the three world axes to equal screen lengths", () => {
    // The defining property, checked directly rather than trusted from the
    // angle: under this view direction the unit axes foreshorten equally.
    const d = dirOf("sw");
    const n = Math.hypot(d.x, d.y, d.z);
    const u = { x: d.x / n, y: d.y / n, z: d.z / n };
    // Length of each unit axis projected onto the plane perpendicular to the view.
    const proj = (ax: number, ay: number, az: number) => {
      const dot = ax * u.x + ay * u.y + az * u.z;
      return Math.hypot(ax - dot * u.x, ay - dot * u.y, az - dot * u.z);
    };
    const lx = proj(1, 0, 0);
    const ly = proj(0, 1, 0);
    const lz = proj(0, 0, 1);
    near(lx, ly);
    near(ly, lz);
  });
});

describe("poles", () => {
  it("puts TOP and BOTTOM exactly on the axis", () => {
    // This table says what each view IS, and a top view looks straight down.
    // The camera cannot sit exactly there — at ±90° its roll is undefined — but
    // that is the camera's problem and it clamps a hair off the pole when it
    // places itself. Carrying the fudge here as well made FLATSHOT's plan 0.1°
    // oblique, which draws every pair of edges that should coincide as two.
    expect(PRESET_VIEWS.top.elevation).toBeCloseTo(Math.PI / 2, 12);
    expect(PRESET_VIEWS.bottom.elevation).toBeCloseTo(-Math.PI / 2, 12);
  });

  it("keeps TOP's north pointing up the screen, as the 2D pane does", () => {
    // Camera just south of straight-up, so world +Y projects to screen up. A
    // top view that disagreed with the 2D pane would be unusable.
    expect(PRESET_VIEWS.top.azimuth).toBeCloseTo(-Math.PI / 2, 9);
  });
});

describe("parsePresetView", () => {
  it("accepts the short name", () => {
    expect(parsePresetView("sw")).toBe("sw");
  });

  it("is case-insensitive and trims", () => {
    expect(parsePresetView("  Top ")).toBe("top");
  });

  it("accepts the full label", () => {
    expect(parsePresetView("SW Isometric")).toBe("sw");
  });

  it("returns null for anything else", () => {
    expect(parsePresetView("sideways")).toBeNull();
    expect(parsePresetView("")).toBeNull();
  });

  it("does not fall through to a prototype key", () => {
    // `q in PRESET_VIEWS` would say true for "constructor" without care.
    expect(parsePresetView("constructor")).toBeNull();
    expect(parsePresetView("toString")).toBeNull();
  });
});

describe("the preset table", () => {
  it("labels every view it offers", () => {
    for (const k of Object.keys(PRESET_VIEWS) as PresetView[]) {
      expect(PRESET_LABELS[k]).toBeTruthy();
    }
    expect(Object.keys(PRESET_LABELS).sort()).toEqual(Object.keys(PRESET_VIEWS).sort());
  });

  it("defaults to SW isometric, as other CAD programs do", () => {
    expect(DEFAULT_VIEW).toBe("sw");
  });
});

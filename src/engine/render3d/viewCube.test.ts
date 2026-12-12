import { describe, expect, it } from "vitest";
import { PRESET_VIEWS, type PresetView } from "./views";
import { currentCamera, currentView, setCurrentView } from "./currentView";
import {
  EDGE_BAND,
  cubeRegion,
  directionOf,
  isCurrentView,
  isRegion,
  isRolled,
  presetOf,
  regionLabel,
  rollView,
  type CubeRegion,
} from "./viewCube";
import { CELL_FRACTION, FACES, cellPoint, type Face } from "../../ui/ViewCube";

/**
 * The ViewCube's arithmetic (spec.md §16.5), with no renderer in the room.
 *
 * The one test that matters most is the AGREEMENT: the cube's directions and
 * §16.4's preset table are derived independently, and a disagreement would mean
 * clicking the cube's Top and typing `VIEW Top` gave different cameras.
 */
const r = (x: number, y: number, z: number): CubeRegion => ({ x, y, z }) as CubeRegion;

describe("classifying a point on the cube", () => {
  it("gives a FACE in the middle of a face", () => {
    expect(cubeRegion({ x: 0, y: 0, z: 1 })).toEqual(r(0, 0, 1));
    expect(cubeRegion({ x: -1, y: 0.1, z: -0.2 })).toEqual(r(-1, 0, 0));
  });

  it("gives an EDGE where two bands meet, and a CORNER where three do", () => {
    // No special cases: a corner is exactly the intersection of three bands, so
    // the same per-axis rule produces all twenty-six regions.
    expect(cubeRegion({ x: 0, y: 0.95, z: 1 })).toEqual(r(0, 1, 1));
    expect(cubeRegion({ x: -0.9, y: -0.85, z: 1 })).toEqual(r(-1, -1, 1));
  });

  it("puts the band boundary where EDGE_BAND says", () => {
    // Just inside the band is an edge; just outside it is the face. The
    // boundary is worth pinning because it is the whole of the classification.
    const inside = 1 - EDGE_BAND + 1e-6;
    const outside = 1 - EDGE_BAND - 1e-6;
    expect(cubeRegion({ x: 0, y: inside, z: 1 })).toEqual(r(0, 1, 1));
    expect(cubeRegion({ x: 0, y: outside, z: 1 })).toEqual(r(0, 0, 1));
    // EXACTLY on the boundary belongs to the EDGE. Which side gets it is
    // arbitrary — a raycast will never land there — but pinning it is what stops
    // the comparison silently flipping between `>` and `>=` in some later edit,
    // and a mutation pass survived until this line existed.
    expect(cubeRegion({ x: 0, y: 1 - EDGE_BAND, z: 1 })).toEqual(r(0, 1, 1));
  });

  it("reports NO region for a point on no side, rather than a direction", () => {
    // Cannot happen for a point on the cube — one component is always ±1 — but a
    // raycast that missed and went unchecked would otherwise snap the view to a
    // direction nobody asked for.
    expect(isRegion(cubeRegion({ x: 0, y: 0, z: 0 }))).toBe(false);
    expect(directionOf(r(0, 0, 0))).toBeNull();
  });
});

describe("the direction a region looks from", () => {
  it("AGREES with §16.4's preset table on every one of the ten", () => {
    // Derived independently: the presets are written down, and the cube computes
    // spherical angles from a region vector. If these ever disagree, clicking
    // Top and typing `VIEW Top` give different cameras.
    const regions: Record<PresetView, CubeRegion> = {
      top: r(0, 0, 1),
      bottom: r(0, 0, -1),
      front: r(0, -1, 0),
      back: r(0, 1, 0),
      left: r(-1, 0, 0),
      right: r(1, 0, 0),
      sw: r(-1, -1, 1),
      se: r(1, -1, 1),
      ne: r(1, 1, 1),
      nw: r(-1, 1, 1),
    };
    for (const [name, region] of Object.entries(regions) as [PresetView, CubeRegion][]) {
      const d = directionOf(region)!;
      expect(d.azimuth, `${name} azimuth`).toBeCloseTo(PRESET_VIEWS[name].azimuth, 9);
      expect(d.elevation, `${name} elevation`).toBeCloseTo(PRESET_VIEWS[name].elevation, 9);
      expect(presetOf(region), name).toBe(name);
    }
  });

  it("gives the POLES the preset's azimuth rather than an arbitrary one", () => {
    // Straight down the bearing is undefined — every azimuth is the same camera
    // position — but it still decides which way north points on screen, and
    // §16.4's Top has made that choice so the 3D pane's top view agrees with the
    // 2D one.
    expect(directionOf(r(0, 0, 1))!.azimuth).toBe(PRESET_VIEWS.top.azimuth);
    expect(directionOf(r(0, 0, -1))!.azimuth).toBe(PRESET_VIEWS.bottom.azimuth);
  });

  it("gives the sixteen unnamed regions real directions", () => {
    // The twelve edges and four lower corners are not §16.4 presets, and naming
    // them would put sixteen entries in that table no drafter would ever type.
    const topFront = directionOf(r(0, -1, 1))!;
    expect(topFront.elevation).toBeCloseTo(Math.PI / 4, 9);
    expect(presetOf(r(0, -1, 1))).toBeNull();

    const lower = directionOf(r(-1, -1, -1))!;
    expect(lower.elevation).toBeCloseTo(-PRESET_VIEWS.sw.elevation, 9);
    expect(lower.azimuth).toBeCloseTo(PRESET_VIEWS.sw.azimuth, 9);
  });
});

describe("what a region is called", () => {
  it("uses the PRESET's own name where there is one — the name you can type", () => {
    expect(regionLabel(r(0, 0, 1))).toBe("Top");
    expect(regionLabel(r(-1, -1, 1))).toBe("SW Isometric");
  });

  it("names the faces it lies between, VERTICAL FIRST", () => {
    // "Top-Front", not "Front-Top" — as every compass and every drawing
    // convention puts it.
    expect(regionLabel(r(0, -1, 1))).toBe("Top-Front");
    expect(regionLabel(r(1, 0, -1))).toBe("Bottom-Right");
    expect(regionLabel(r(-1, 1, -1))).toBe("Bottom-Back-Left");
  });
});

describe("clicking the view you are already on", () => {
  it("recognises the current view, comparing azimuth as a TURN", () => {
    // 179° and −179° are two degrees apart, not three hundred and fifty-eight.
    expect(isCurrentView(r(0, 0, 1), PRESET_VIEWS.top)).toBe(true);
    expect(isCurrentView(r(0, 0, 1), PRESET_VIEWS.front)).toBe(false);
    const nearlyLeft = { azimuth: -Math.PI + 1e-5, elevation: 0 };
    expect(isCurrentView(r(-1, 0, 0), nearlyLeft)).toBe(true);
  });

  it("turns the AZIMUTH at a pole, where roll and bearing are the same motion", () => {
    // Not a special case so much as an identity: looking straight down, turning
    // the up-vector and turning the bearing are one motion, and doing both would
    // turn the view 180°. The azimuth is the one a drafter can also reach by
    // name, so it is the one used.
    const rolled = rollView(PRESET_VIEWS.top);
    expect(rolled.azimuth).toBeCloseTo(PRESET_VIEWS.top.azimuth + Math.PI / 2, 9);
    expect(rolled.roll ?? 0).toBe(0);
  });

  it("turns the ROLL everywhere else, now that the camera has one", () => {
    // The first build refused here, with a true reason that had stopped being
    // true: the camera had no up-vector to turn. §16.5's free orbit gave it one.
    const rolled = rollView(PRESET_VIEWS.sw);
    expect(rolled.roll).toBeCloseTo(Math.PI / 2, 9);
    expect(rolled.azimuth).toBe(PRESET_VIEWS.sw.azimuth);
    // And it ACCUMULATES: four clicks come back to level.
    let v = PRESET_VIEWS.front;
    for (let i = 0; i < 4; i++) v = rollView(v);
    expect(v.roll).toBeCloseTo(Math.PI * 2, 9);
  });

  it("knows when the view is off world-up, which is what needs saying", () => {
    expect(isRolled(PRESET_VIEWS.sw)).toBe(false);
    expect(isRolled(rollView(PRESET_VIEWS.sw))).toBe(true);
    // An EXPLICIT zero is level, and that is the case that matters rather than
    // the absent one: `ORBIT Level` leaves a roll of 0 behind, so a check that
    // only asked whether the field was present would report a levelled view as
    // rolled and refuse to level it again. A mutation pass survived until this
    // line existed.
    expect(isRolled({ ...PRESET_VIEWS.sw, roll: 0 })).toBe(false);
    // And a rounding crumb is level too — the easing lands near zero, not on it.
    expect(isRolled({ ...PRESET_VIEWS.sw, roll: 1e-12 })).toBe(false);
  });
});

describe("the face table the widget lays out from", () => {
  it("gives each face an orthonormal right-handed (u, v, n)", () => {
    // The layout and the classification both read these three vectors, which is
    // what makes them unable to disagree — so the vectors themselves are the
    // thing worth checking. A non-orthogonal pair would skew the grid; a
    // left-handed one would mirror the labels.
    for (const f of FACES) {
      const dot = (a: readonly number[], b: readonly number[]) =>
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      expect(dot(f.u, f.v), `${f.label} u·v`).toBeCloseTo(0, 12);
      expect(dot(f.u, f.n), `${f.label} u·n`).toBeCloseTo(0, 12);
      expect(dot(f.v, f.n), `${f.label} v·n`).toBeCloseTo(0, 12);
      expect(Math.hypot(...f.u), `${f.label} |u|`).toBeCloseTo(1, 12);
      // u × v = n, which is the handedness: v points DOWN on screen and CSS's
      // own +Y is down, so this is what makes a label read the right way up.
      const cross: [number, number, number] = [
        f.u[1] * f.v[2] - f.u[2] * f.v[1],
        f.u[2] * f.v[0] - f.u[0] * f.v[2],
        f.u[0] * f.v[1] - f.u[1] * f.v[0],
      ];
      // `+ 0` normalises negative zero, which `toEqual` distinguishes and no
      // reader of this test cares about.
      expect(cross.map((c) => -c + 0), `${f.label} u×v`).toEqual([...f.n]);
    }
  });

  it("covers all six faces exactly once", () => {
    const normals = FACES.map((f) => f.n.join(","));
    expect(new Set(normals).size).toBe(6);
    for (const f of FACES) expect(presetOf(cubeRegion({ x: f.n[0], y: f.n[1], z: f.n[2] }))).not.toBeNull();
  });

  it("places a cell by BOTH of the face's axes, not just its across one", () => {
    // No shipped face has a `v` with a non-zero x, so dropping that term from
    // the sum survives every real face — a mutation pass said so. This is a
    // face turned 45° about its own normal: it does not ship, and it is the
    // only fixture that can tell a dot product from half of one.
    const k = Math.SQRT1_2;
    // ⚠ `labelKey` is required by the type but never rendered here — this fixture
    // does not ship, so any real key does.
    const tilted: Face = {
      label: "TILTED",
      labelKey: "view.face.top",
      n: [0, 0, 1],
      u: [k, k, 0],
      v: [k, -k, 0],
    };
    const p = cellPoint(tilted, 1, 1);
    expect(p.x).toBeCloseTo(2 * k * CELL_FRACTION, 9);
    expect(p.y).toBeCloseTo(0, 9);
    expect(p.z).toBeCloseTo(1, 9);
  });

  it("puts each cell in the region its POSITION says, on every face", () => {
    // The bug this replaced: the grid was laid out by one rule and classified by
    // another, so on some faces the visual top-left cell named a corner it did
    // not sit on. Deriving both from (u, v, n) makes that unrepresentable — and
    // this walks all 54 cells to say so.
    for (const f of FACES) {
      for (const v of [-1, 0, 1]) {
        for (const u of [-1, 0, 1]) {
          const region = cubeRegion(cellPoint(f, u, v));
          // The face's own axis is always claimed, whatever the cell.
          const onNormal =
            (f.n[0] !== 0 && region.x === f.n[0]) ||
            (f.n[1] !== 0 && region.y === f.n[1]) ||
            (f.n[2] !== 0 && region.z === f.n[2]);
          expect(onNormal, `${f.label} (${u},${v}) keeps its own face`).toBe(true);
          // A centre cell is the face alone; a corner cell names three axes.
          const named = [region.x, region.y, region.z].filter((c) => c !== 0).length;
          expect(named, `${f.label} (${u},${v})`).toBe(1 + Math.abs(u) + Math.abs(v));
        }
      }
    }
  });
});

describe("what a command reads back from a pane", () => {
  it("carries the ROLL through the publish, which it did not at first", () => {
    // `setCurrentView` copies field by field rather than spreading, so nothing a
    // pane happens to carry leaks into what a command reads — and that is why
    // the roll had to be added there by hand. It was published by the pane and
    // dropped on the way through, so `ORBIT Level` reported an already-level
    // view of a camera standing on its side. Driving it is what found that; this
    // is what stops it coming back.
    setCurrentView(
      { azimuth: 1, elevation: 0.5, roll: Math.PI / 2, halfHeight: 10, target: { x: 0, y: 0, z: 0 } },
      "pane-under-test",
    );
    expect(currentCamera().roll).toBeCloseTo(Math.PI / 2, 12);
    expect(isRolled(currentCamera())).toBe(true);

    setCurrentView(
      { azimuth: 1, elevation: 0.5, roll: 0, halfHeight: 10, target: { x: 0, y: 0, z: 0 } },
      "pane-under-test",
    );
    expect(isRolled(currentCamera())).toBe(false);

    // And NOT into `currentView()`, which is a different question with a
    // different answer: it is read by §16.14's FLATSHOT, and a projection goes
    // on the sheet UPRIGHT — nobody wants a rolled elevation because the camera
    // happened to be tipped when they ran it.
    setCurrentView(
      { azimuth: 1, elevation: 0.5, roll: Math.PI / 2, halfHeight: 10, target: { x: 0, y: 0, z: 0 } },
      "pane-under-test",
    );
    expect(currentView().roll).toBeUndefined();
    setCurrentView(null, "pane-under-test");
  });
});
